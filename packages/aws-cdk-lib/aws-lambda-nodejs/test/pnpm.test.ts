import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as YAML from 'yaml';
import { getPnpmFrozenInstallCommand, preparePnpmBundlingFiles } from '../lib/pnpm';

const tempDirs: string[] = [];
const parseYaml = (s: string): Record<string, any> => YAML.parse(s) as Record<string, any>;

function mkTmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFiles(baseDir: string, files: Record<string, unknown>): void {
  for (const [rel, content] of Object.entries(files)) {
    const fullPath = path.join(baseDir, rel);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
  }
}

function prep(root: string, lockRel: string, pkgRel: string, dependencies: Record<string, string>, out?: string, cid?: string) {
  const [lockFilePath, pkgPath, outputDir] = [path.join(root, lockRel), path.join(root, pkgRel), out ?? path.join(root, 'out')];
  return preparePnpmBundlingFiles({ lockFilePath, pkgPath, dependencies, projectRoot: root, outputDir, containerInputDir: cid });
}

describe('pnpm lockfile pruning and workspace settings', () => {
  afterEach(() => { while (tempDirs.length > 0) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true }); });

  test('returns undefined when lockfile is missing or empty dummy fixture', () => {
    const root = mkTmp('cdk-pnpm-empty-');
    writeFiles(root, { 'package.json': { dependencies: { chalk: '4.1.2' } } });
    expect(prep(root, 'pnpm-lock.yaml', 'package.json', { chalk: '4.1.2' })).toBeUndefined();
    writeFiles(root, { 'pnpm-lock.yaml': '# placeholder lockfile\n' });
    expect(prep(root, 'pnpm-lock.yaml', 'package.json', { chalk: '4.1.2' })).toBeUndefined();
  });

  test('prunes v9 monorepo lockfile to only reachable nodeModules subset and re-roots importer', () => {
    const root = mkTmp('cdk-pnpm-v9-');
    writeFiles(root, {
      'apps/fn/package.json': { name: 'fn', dependencies: { chalk: '^4.1.2', unusedDirect: '^1.0.0' } },
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'\nsettings: { autoInstallPeers: true, excludeLinksFromLockfile: false }\nimporters:",
        "  apps/fn: { dependencies: { chalk: { specifier: '^4.1.2', version: '4.1.2' }, unusedDirect: { specifier: '^1.0.0', version: '1.0.0' } } }",
        "  apps/other: { dependencies: { 'supports-color': { specifier: '^7.2.0', version: '7.2.0' }, lodash: { specifier: '^4.17.21', version: '4.17.21' } } }",
        "packages:\n  'chalk@4.1.2': {}\n  'supports-color@7.1.0': {}\n  'supports-color@7.2.0': {}",
        "  'has-flag@4.0.0': {}\n  'lodash@4.17.21': {}\n  'unusedDirect@1.0.0': {}",
        "snapshots:\n  'chalk@4.1.2': { dependencies: { 'supports-color': '7.1.0' } }",
        "  'supports-color@7.1.0': { dependencies: { 'has-flag': '4.0.0' } }\n  'supports-color@7.2.0': {}",
        "  'has-flag@4.0.0': {}\n  'lodash@4.17.21': {}\n  'unusedDirect@1.0.0': {}",
      ].join('\n'),
    });
    const prepared = prep(root, 'pnpm-lock.yaml', 'apps/fn/package.json', { chalk: '^4.1.2' })!;
    expect(prepared).toMatchObject({ workspaceYaml: '', hasSecondaryImporters: false, lockfileMajorVersion: 9, freezeLockfile: true });
    expect(prepared.packageJson).toEqual({ dependencies: { chalk: '^4.1.2' } });
    const pruned = parseYaml(prepared.lockFileYaml);
    expect(pruned.settings).toEqual({ autoInstallPeers: true, excludeLinksFromLockfile: false });
    expect(pruned.importers).toEqual({ '.': { dependencies: { chalk: { specifier: '^4.1.2', version: '4.1.2' } } } });
    expect(Object.keys(pruned.packages).sort()).toEqual(['chalk@4.1.2', 'has-flag@4.0.0', 'supports-color@7.1.0']);
    expect(Object.keys(pruned.snapshots).sort()).toEqual(['chalk@4.1.2', 'has-flag@4.0.0', 'supports-color@7.1.0']);
    expect(pruned.packages['supports-color@7.2.0']).toBeUndefined();
    expect(pruned.packages['lodash@4.17.21']).toBeUndefined();
  });

  test('preserves workspace settings in pnpm-workspace.yaml while stripping monorepo layout keys', () => {
    const root = mkTmp('cdk-pnpm-ws-');
    writeFiles(root, {
      'packages/api/package.json': { dependencies: { ms: 'catalog:' } },
      'pnpm-workspace.yaml': [
        "packages: ['packages/*', 'apps/*']",
        'sharedWorkspaceLockfile: true', 'linkWorkspacePackages: false', 'nodeLinker: isolated', 'modulesDir: .custom-modules',
        'minimumReleaseAge: 4320', "minimumReleaseAgeExclude: ['@my-org/*']", 'allowBuilds: { esbuild: true }', "onlyBuiltDependencies: ['sharp']",
        "catalog: { ms: '2.1.3' }", "catalogs: { legacy: { lodash: '4.17.21' } }", "overrides: { 'supports-color': '7.1.0' }",
        "patchedDependencies: { 'ms@2.1.3': patches/ms.patch }",
      ].join('\n'),
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'", "overrides: { 'supports-color': '7.1.0' }", "catalogs: { default: { ms: { specifier: '2.1.3', version: '2.1.3' } } }",
        "patchedDependencies: { 'ms@2.1.3': { hash: abc123, path: patches/ms.patch } }",
        "importers: { 'packages/api': { dependencies: { ms: { specifier: 'catalog:', version: '2.1.3' } } } }",
        "packages: { 'ms@2.1.3': { resolution: { integrity: sha512-ms } } }", "snapshots: { 'ms@2.1.3': {} }",
      ].join('\n'),
    });
    const preparedDocker = prep(root, 'pnpm-lock.yaml', 'packages/api/package.json', { ms: 'catalog:' }, '/asset-output', '/asset-input')!;
    expect(parseYaml(preparedDocker.workspaceYaml)).toEqual({
      minimumReleaseAge: 4320,
      minimumReleaseAgeExclude: ['@my-org/*'],
      allowBuilds: { esbuild: true },
      onlyBuiltDependencies: ['sharp'],
      catalog: { ms: '2.1.3' },
      catalogs: { legacy: { lodash: '4.17.21' } },
      overrides: { 'supports-color': '7.1.0' },
      patchedDependencies: { 'ms@2.1.3': '../asset-input/patches/ms.patch' },
    });
    expect(parseYaml(preparedDocker.lockFileYaml).patchedDependencies).toEqual({ 'ms@2.1.3': { hash: 'abc123', path: '../asset-input/patches/ms.patch' } });
    writeFiles(root, { 'pnpm-workspace.yaml': "packages: ['packages/*']\n" });
    expect(prep(root, 'pnpm-lock.yaml', 'packages/api/package.json', { ms: 'catalog:' })!.workspaceYaml).toBe('');
  });

  test('preserves pnpm config block from root package.json', () => {
    const root = mkTmp('cdk-pnpm-rootpkg-');
    writeFiles(root, {
      'package.json': { name: 'monorepo', pnpm: { overrides: { ms: '2.1.3' }, onlyBuiltDependencies: ['esbuild'], patchedDependencies: { 'ms@2.1.3': 'patches/ms.patch' }, nodeLinker: 'hoisted' } },
      'apps/fn/package.json': { dependencies: { ms: '^2.1.3' } },
      'pnpm-lock.yaml': "lockfileVersion: '9.0'\nimporters: { 'apps/fn': { dependencies: { ms: { specifier: '^2.1.3', version: '2.1.3' } } } }\npackages: { 'ms@2.1.3': { resolution: { integrity: sha512-ms } } }\nsnapshots: { 'ms@2.1.3': {} }\n",
    });
    const prepared = prep(root, 'pnpm-lock.yaml', 'apps/fn/package.json', { ms: '^2.1.3' }, '/asset-output', '/asset-input')!;
    expect(prepared.packageJson.pnpm).toEqual({ overrides: { ms: '2.1.3' }, onlyBuiltDependencies: ['esbuild'], patchedDependencies: { 'ms@2.1.3': '../asset-input/patches/ms.patch' } });
  });

  test('handles peer dependency snapshot keys, optionalDependencies, npm aliases, devDependencies, and transitive fallback', () => {
    const root = mkTmp('cdk-pnpm-complex-');
    writeFiles(root, {
      'apps/fn/package.json': { dependencies: { 'debug': '4.4.3', 'my-ms': 'npm:ms@2.1.3' }, devDependencies: { helper: '1.0.0' } },
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'",
        'importers:',
        "  'apps/fn': { dependencies: { debug: { specifier: '4.4.3', version: '4.4.3(@types/node@20.0.0(undici@5.0.0))(supports-color@7.1.0)' }, 'my-ms': { specifier: 'npm:ms@2.1.3', version: 'ms@2.1.3' } }, devDependencies: { helper: { specifier: '1.0.0', version: '1.0.0' } } }",
        "  'apps/other': { dependencies: { 'has-flag': { specifier: '3.0.0', version: '3.0.0' } } }",
        "packages: { 'debug@4.4.3': { resolution: {} }, 'ms@2.1.3': { resolution: {} }, 'supports-color@7.1.0': { resolution: {} }, 'has-flag@4.0.0': { resolution: {} }, 'has-flag@3.0.0': { resolution: {} }, 'helper@1.0.0': { resolution: {} } }",
        'snapshots:',
        "  'debug@4.4.3(@types/node@20.0.0(undici@5.0.0))(supports-color@7.1.0)': { dependencies: { ms: '2.1.3' }, optionalDependencies: { 'supports-color': '7.1.0' } }",
        "  'ms@2.1.3': {}", "  'supports-color@7.1.0': { dependencies: { 'has-flag': '4.0.0' } }", "  'has-flag@4.0.0': {}", "  'has-flag@3.0.0': {}", "  'helper@1.0.0': {}",
      ].join('\n'),
    });
    const pruned = parseYaml(prep(root, 'pnpm-lock.yaml', 'apps/fn/package.json', { 'debug': '4.4.3', 'my-ms': 'npm:ms@2.1.3', 'helper': '1.0.0', 'has-flag': '4.0.0' })!.lockFileYaml);
    expect(Object.keys(pruned.importers['.'].dependencies).sort()).toEqual(['debug', 'has-flag', 'helper', 'my-ms']);
    expect(Object.keys(pruned.packages).sort()).toEqual(['debug@4.4.3', 'has-flag@4.0.0', 'helper@1.0.0', 'ms@2.1.3', 'supports-color@7.1.0']);
    expect(Object.keys(pruned.snapshots).sort()).toEqual(['debug@4.4.3(@types/node@20.0.0(undici@5.0.0))(supports-color@7.1.0)', 'has-flag@4.0.0', 'helper@1.0.0', 'ms@2.1.3', 'supports-color@7.1.0']);
  });

  test('supports lockfileVersion 6.0 and 5.4 (both monorepo and single-package)', () => {
    const root = mkTmp('cdk-pnpm-v5v6-');
    writeFiles(root, {
      'v6/apps/fn/package.json': { dependencies: { chalk: '^4.1.2' } },
      'v6/pnpm-lock.yaml': [
        "lockfileVersion: '6.0'",
        "importers: { 'apps/fn': { dependencies: { chalk: { specifier: '^4.1.2', version: '4.1.2' } } }, 'apps/other': { dependencies: { unused: { specifier: '1.0.0', version: '1.0.0' } } } }",
        "packages: { '/chalk@4.1.2': { resolution: {}, dependencies: { 'supports-color': '7.1.0' } }, '/supports-color@7.1.0': { resolution: {} }, '/unused@1.0.0': { resolution: {} } }",
      ].join('\n'),
      'v5/package.json': { dependencies: { chalk: '^4.1.2', extra: '1.0.0' } },
      'v5/pnpm-lock.yaml': [
        'lockfileVersion: 5.4', "specifiers: { chalk: '^4.1.2', extra: '1.0.0' }", "dependencies: { chalk: '4.1.2', extra: '1.0.0' }",
        "packages: { '/chalk/4.1.2': { resolution: {}, dependencies: { 'supports-color': '7.1.0' } }, '/supports-color/7.1.0': { resolution: {} }, '/extra/1.0.0': { resolution: {} } }",
      ].join('\n'),
    });
    const v6 = parseYaml(prep(path.join(root, 'v6'), 'pnpm-lock.yaml', 'apps/fn/package.json', { chalk: '^4.1.2' })!.lockFileYaml);
    expect(Object.keys(v6.importers)).toEqual(['.']);
    expect(Object.keys(v6.packages).sort()).toEqual(['/chalk@4.1.2', '/supports-color@7.1.0']);
    const v5 = parseYaml(prep(path.join(root, 'v5'), 'pnpm-lock.yaml', 'package.json', { chalk: '^4.1.2' })!.lockFileYaml);
    expect(v5).toMatchObject({ specifiers: { chalk: '^4.1.2' }, dependencies: { chalk: '4.1.2' } });
    expect(v5.importers).toBeUndefined();
    expect(Object.keys(v5.packages).sort()).toEqual(['/chalk/4.1.2', '/supports-color/7.1.0']);
  });

  test('rebases file:, link:, and workspace:* dependencies for local and Docker bundling', () => {
    const root = mkTmp('cdk-pnpm-rebase-');
    const repoRoot = path.join(root, 'repo');
    writeFiles(repoRoot, {
      'apps/fn/package.json': { dependencies: { 'file-pkg': 'file:../../vendor/file-pkg', 'link-pkg': 'link:../../vendor/link-pkg', 'ws-lib': 'workspace:*' } },
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'",
        'importers:',
        "  'apps/fn': { dependencies: { 'file-pkg': { specifier: 'file:../../vendor/file-pkg', version: 'file:vendor/file-pkg' }, 'link-pkg': { specifier: 'link:../../vendor/link-pkg', version: 'link:../../vendor/link-pkg' }, 'ws-lib': { specifier: 'workspace:*', version: 'link:../../libs/ws-lib' } } }",
        "  'libs/ws-lib': { dependencies: { 'supports-color': { specifier: '7.1.0', version: '7.1.0' } }, devDependencies: { ms: { specifier: '2.1.3', version: '2.1.3' } } }",
        "packages: { 'file-pkg@file:vendor/file-pkg': { resolution: { directory: vendor/file-pkg, type: directory } }, 'supports-color@7.1.0': { resolution: {} }, 'ms@2.1.3': { resolution: {} } }",
        "snapshots: { 'file-pkg@file:vendor/file-pkg': {}, 'supports-color@7.1.0': {}, 'ms@2.1.3': {} }",
      ].join('\n'),
    });
    const local = prep(repoRoot, 'pnpm-lock.yaml', 'apps/fn/package.json', { 'file-pkg': 'file:../../vendor/file-pkg', 'link-pkg': 'link:../../vendor/link-pkg', 'ws-lib': 'workspace:*' }, path.join(root, 'out'))!;
    expect(local.hasSecondaryImporters).toBe(true);
    expect(local.packageJson).toEqual({ dependencies: { 'file-pkg': 'file:../repo/vendor/file-pkg', 'link-pkg': 'link:../repo/vendor/link-pkg', 'ws-lib': 'workspace:*' } });
    expect(parseYaml(local.workspaceYaml).packages).toEqual(['../repo/libs/ws-lib']);
    const localLock = parseYaml(local.lockFileYaml);
    expect(localLock.importers['../repo/libs/ws-lib']).toBeDefined();
    expect(localLock.packages['file-pkg@file:../repo/vendor/file-pkg']).toEqual({ resolution: { directory: '../repo/vendor/file-pkg', type: 'directory' } });
    expect(localLock.packages['ms@2.1.3']).toBeUndefined();

    const docker = prep(repoRoot, 'pnpm-lock.yaml', 'apps/fn/package.json', { 'ws-lib': 'workspace:*' }, '/asset-output', '/asset-input')!;
    expect(parseYaml(docker.workspaceYaml).packages).toEqual(['../asset-input/libs/ws-lib']);
    expect(parseYaml(docker.lockFileYaml).importers['.'].dependencies['ws-lib']).toEqual({ specifier: 'workspace:*', version: 'link:../asset-input/libs/ws-lib' });
  });

  test('falls back to root importer for hoisted or ancestor deps and throws on missing dep', () => {
    const root = mkTmp('cdk-pnpm-fallback-');
    writeFiles(root, {
      'apps/fn/package.json': { name: 'fn', dependencies: { chalk: '^4.1.2' } },
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'",
        "importers: { '.': { dependencies: { hoistedTool: { specifier: '^2.0.0', version: '2.0.0' } } }, 'apps/fn': { dependencies: { chalk: { specifier: '^4.1.2', version: '4.1.2' } } } }",
        "packages: { 'chalk@4.1.2': { resolution: {} }, 'hoistedTool@2.0.0': { resolution: {} } }", "snapshots: { 'chalk@4.1.2': {}, 'hoistedTool@2.0.0': {} }",
      ].join('\n'),
      'anc/package.json': { dependencies: { axios: '^1.21.1' } },
      'anc/sub/pnpm-lock.yaml': "lockfileVersion: '9.0'\nimporters: { '.': { dependencies: { axios: { specifier: '^1.16.0', version: '1.18.1' } } } }\npackages: { 'axios@1.18.1': { resolution: {} } }\nsnapshots: { 'axios@1.18.1': {} }\n",
    });
    const hoisted = parseYaml(prep(root, 'pnpm-lock.yaml', 'apps/fn/package.json', { chalk: '^4.1.2', hoistedTool: '^2.0.0' })!.lockFileYaml);
    expect(hoisted.importers['.'].dependencies.hoistedTool).toEqual({ specifier: '^2.0.0', version: '2.0.0' });
    expect(() => prep(root, 'pnpm-lock.yaml', 'apps/fn/package.json', { 'never-installed': '^1.0.0' })).toThrow(/Cannot find dependency 'never-installed'/);
    const ancestor = prep(path.join(root, 'anc'), 'sub/pnpm-lock.yaml', 'package.json', { axios: '^1.21.1' })!;
    expect(ancestor.freezeLockfile).toBe(false);
    expect(Object.keys(parseYaml(ancestor.lockFileYaml).packages)).toEqual(['axios@1.18.1']);
  });

  test('getPnpmFrozenInstallCommand switches to --frozen-lockfile and appends --prod only for secondary importers', () => {
    expect(getPnpmFrozenInstallCommand(['pnpm', 'install', '--no-prefer-frozen-lockfile'])).toEqual(['pnpm', 'install', '--frozen-lockfile']);
    expect(getPnpmFrozenInstallCommand(['pnpm', 'install', '--no-prefer-frozen-lockfile'], true)).toEqual(['pnpm', 'install', '--frozen-lockfile', '--prod']);
  });

  const pnpmEnv = { ...process.env, COREPACK_ENABLE_STRICT: '0' };
  const testIfPnpm = spawnSync('pnpm', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32', env: pnpmEnv }).status === 0 ? test : test.skip;
  testIfPnpm('real pnpm executes frozen install using pruned lockfile and preserved workspace settings offline', () => {
    const tmp = mkTmp('cdk-pnpm-real-');
    const [repoDir, outDir] = [path.join(tmp, 'monorepo'), path.join(tmp, 'out')];
    writeFiles(repoDir, {
      'vendor/shared-1/package.json': { name: 'shared-dep', version: '1.0.0' },
      'vendor/shared-2/package.json': { name: 'shared-dep', version: '2.0.0' },
      'vendor/dep-a/package.json': { name: 'dep-a', version: '1.0.0', dependencies: { 'shared-dep': 'file:../shared-1' } },
      'apps/fn/package.json': { name: 'fn', version: '1.0.0', dependencies: { 'dep-a': 'file:../../vendor/dep-a' } },
      'apps/other/package.json': { name: 'other', version: '1.0.0', dependencies: { 'shared-dep': 'file:../../vendor/shared-2' } },
      'pnpm-workspace.yaml': "packages: ['apps/*']\nminimumReleaseAge: 4320\nonlyBuiltDependencies: ['esbuild']\n",
    });
    const runPnpm = (args: string[], cwd: string) => spawnSync('pnpm', args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', env: pnpmEnv });
    expect(runPnpm(['install', '--config.node-linker=hoisted'], repoDir).status).toBe(0);
    const prepared = prep(repoDir, 'pnpm-lock.yaml', 'apps/fn/package.json', { 'dep-a': 'file:../../vendor/dep-a' }, outDir)!;
    writeFiles(outDir, { 'pnpm-workspace.yaml': prepared.workspaceYaml, 'package.json': prepared.packageJson, 'pnpm-lock.yaml': prepared.lockFileYaml });
    const cmd = getPnpmFrozenInstallCommand(['pnpm', 'install', '--config.node-linker=hoisted', '--config.package-import-method=clone-or-copy', '--no-prefer-frozen-lockfile'], prepared.hasSecondaryImporters);
    expect(runPnpm(cmd.slice(1), outDir).status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(outDir, 'node_modules/shared-dep/package.json'), 'utf8')).version).toBe('1.0.0');
    expect(runPnpm(['config', 'get', 'minimumReleaseAge'], outDir).stdout.trim()).toBe('4320');
  });
});
