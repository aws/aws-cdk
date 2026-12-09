import * as fs from 'fs';
import * as path from 'path';
import * as YAML from 'yaml';
import { UnscopedValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

export interface PreparePnpmBundlingOptions {
  readonly lockFilePath: string;
  readonly pkgPath: string;
  readonly dependencies: Record<string, string>;
  readonly projectRoot: string;
  readonly outputDir: string;
  readonly containerInputDir?: string;
}

export interface PreparedPnpmBundlingFiles {
  readonly workspaceYaml: string;
  readonly packageJson: Record<string, unknown>;
  readonly lockFileYaml: string;
  readonly hasSecondaryImporters: boolean;
  readonly lockfileMajorVersion: number;
  readonly freezeLockfile: boolean;
}

type RebaseContext = Pick<PreparePnpmBundlingOptions, 'projectRoot' | 'outputDir' | 'containerInputDir'>;
type DepSection = 'dependencies' | 'optionalDependencies' | 'devDependencies';
interface ImporterDep { readonly specifier: string; readonly version: string; readonly section: DepSection }

const DEP_SECTIONS: readonly DepSection[] = ['dependencies', 'optionalDependencies', 'devDependencies'];
const GRAPH_SECTIONS = ['dependencies', 'optionalDependencies'] as const;
const WORKSPACE_LAYOUT_KEYS = new Set([
  'packages', 'sharedWorkspaceLockfile', 'linkWorkspacePackages', 'preferWorkspacePackages',
  'saveWorkspaceProtocol', 'nodeLinker', 'symlink', 'modulesDir', 'lockfileDir',
]);
const PRESERVED_LOCKFILE_KEYS = new Set([
  'lockfileVersion', 'settings', 'catalogs', 'overrides', 'packageExtensionsChecksum',
  'ignoredOptionalDependencies', 'neverBuiltDependencies', 'onlyBuiltDependencies',
  'patchedDependencies', 'pnpmfileChecksum',
]);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const toPosixRel = (fromDir: string, toDir: string) => path.relative(fromDir, toDir).replace(/\\/g, '/') || '.';

/** Returns an install command enforcing `--frozen-lockfile` (and `--prod` for secondary importers). */
export function getPnpmFrozenInstallCommand(baseCmd: readonly string[], hasSecondaryImporters = false): string[] {
  const cmd = baseCmd.map(a => a === '--no-prefer-frozen-lockfile' ? '--frozen-lockfile' : a);
  if (!cmd.includes('--frozen-lockfile')) cmd.push('--frozen-lockfile');
  if (hasSecondaryImporters && !cmd.includes('--prod')) cmd.push('--prod');
  return cmd;
}

/**
 * Prepares isolated `pnpm-workspace.yaml`, `package.json`, and pruned `pnpm-lock.yaml`
 * containing only the closure required for `options.dependencies`.
 * Returns `undefined` when the lockfile is absent, empty, or a dummy placeholder fixture.
 */
export function preparePnpmBundlingFiles(options: PreparePnpmBundlingOptions): PreparedPnpmBundlingFiles | undefined {
  if (!fs.existsSync(options.lockFilePath)) return undefined;
  const rawLock = fs.readFileSync(options.lockFilePath, 'utf8');
  if (!rawLock.trim()) return undefined;
  const parsed = YAML.parse(rawLock);
  if (!isRecord(parsed) || (
    parsed.lockfileVersion === undefined && !isRecord(parsed.importers) && !isRecord(parsed.packages) && !isRecord(parsed.dependencies)
  )) {
    return undefined;
  }

  const lockFileDir = path.dirname(path.resolve(options.lockFilePath));
  const pkgDir = path.dirname(path.resolve(options.pkgPath));
  const ctx: RebaseContext = {
    projectRoot: path.resolve(options.projectRoot),
    outputDir: options.outputDir,
    containerInputDir: options.containerInputDir,
  };
  const pruned = prunePnpmLockfile(parsed, options.lockFilePath, lockFileDir, pkgDir, options.dependencies, ctx);

  const wsFile = findWorkspaceYamlPath(lockFileDir, ctx.projectRoot);
  const wsRaw = wsFile && fs.existsSync(wsFile) ? YAML.parse(fs.readFileSync(wsFile, 'utf8') || 'null') : undefined;
  const wsConfig = isRecord(wsRaw) ? filterPnpmSettings(wsRaw, path.dirname(path.resolve(wsFile!)), ctx) : {};
  if (pruned.workspacePackages.length > 0) wsConfig.packages = Array.from(new Set(pruned.workspacePackages));

  const rootPnpm = readRootPnpmConfig(lockFileDir, options.pkgPath, ctx);
  const rebasedDeps = Object.fromEntries(Object.entries(options.dependencies).map(([k, v]) => [k, rebaseDepRef(v, pkgDir, ctx)]));

  return {
    workspaceYaml: Object.keys(wsConfig).length > 0 ? YAML.stringify(wsConfig) : '',
    packageJson: { dependencies: rebasedDeps, ...(rootPnpm ? { pnpm: rootPnpm } : {}) },
    lockFileYaml: YAML.stringify(pruned.lockfile),
    hasSecondaryImporters: pruned.hasSecondaryImporters,
    lockfileMajorVersion: pruned.majorVersion,
    freezeLockfile: !pruned.usedAncestorFallback,
  };
}

function findWorkspaceYamlPath(lockFileDir: string, projectRoot: string): string | undefined {
  let current = path.resolve(lockFileDir);
  const root = path.resolve(projectRoot);
  const outside = path.relative(root, current).startsWith('..');
  while (true) {
    const candidate = path.join(current, 'pnpm-workspace.yaml');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (current === root || parent === current || (!outside && path.relative(root, parent).startsWith('..'))) return undefined;
    current = parent;
  }
}

function rebaseRelativePath(rawRel: string, fromDir: string, ctx: RebaseContext): string {
  if (path.posix.isAbsolute(rawRel) || path.win32.isAbsolute(rawRel)) return rawRel;
  const hostTarget = path.resolve(fromDir, rawRel);
  if (ctx.containerInputDir) {
    const relRoot = path.relative(ctx.projectRoot, hostTarget);
    if (relRoot !== '..' && !relRoot.startsWith(`..${path.sep}`) && !path.isAbsolute(relRoot)) {
      const target = path.posix.join(ctx.containerInputDir.replace(/\\/g, '/'), relRoot.replace(/\\/g, '/'));
      return path.posix.relative(ctx.outputDir.replace(/\\/g, '/'), target) || '.';
    }
  }
  return toPosixRel(path.resolve(ctx.outputDir), hostTarget);
}

function rebaseDepRef(ref: string, fromDir: string, ctx: RebaseContext, preservePeer = false): string {
  for (const prefix of ['file:', 'link:']) {
    if (!ref.startsWith(prefix)) continue;
    const rest = ref.slice(prefix.length);
    const paren = preservePeer ? rest.indexOf('(') : -1;
    const rel = paren > 0 ? `${rebaseRelativePath(rest.slice(0, paren), fromDir, ctx)}${rest.slice(paren)}` : rebaseRelativePath(rest, fromDir, ctx);
    return `${prefix}${rel}`;
  }
  return ref;
}

function rebasePatchedDeps(raw: Record<string, unknown>, fromDir: string, ctx: RebaseContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isRecord(v) && typeof v.path === 'string') out[k] = { ...clone(v), path: rebaseRelativePath(v.path, fromDir, ctx) };
    else out[k] = typeof v === 'string' ? rebaseRelativePath(v, fromDir, ctx) : v;
  }
  return out;
}

function filterPnpmSettings(raw: Record<string, unknown>, fromDir: string, ctx: RebaseContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (WORKSPACE_LAYOUT_KEYS.has(k) || v === undefined) continue;
    out[k] = k === 'patchedDependencies' && isRecord(v) ? rebasePatchedDeps(v, fromDir, ctx) : (isRecord(v) ? clone(v) : v);
  }
  return out;
}

function readRootPnpmConfig(lockFileDir: string, pkgPath: string, ctx: RebaseContext): Record<string, unknown> | undefined {
  for (const candidate of [path.join(lockFileDir, 'package.json'), path.resolve(pkgPath)]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (isRecord(parsed) && isRecord(parsed.pnpm)) {
        const filtered = filterPnpmSettings(parsed.pnpm, path.dirname(candidate), ctx);
        if (Object.keys(filtered).length > 0) return filtered;
      }
    } catch {
      // Malformed package.json files are validated later by bundling.
    }
  }
  return undefined;
}

function stripPeerSuffix(key: string): string {
  let end = key.length;
  while (end > 0 && key[end - 1] === ')') {
    let depth = 0, i = end - 1;
    while (i >= 0 && !((key[i] === ')' && ++depth === 0) || (key[i] === '(' && --depth === 0))) i--;
    if (depth !== 0 || i <= 0) break;
    end = i;
  }
  return key.slice(0, end);
}

function parsePackageKeyParts(key: string, major: number) {
  const s = key.startsWith('/') ? key.slice(1) : key;
  const start = s.startsWith('@') ? s.indexOf('/') + 1 : 0;
  if (s.startsWith('@') && start === 0) return undefined;
  const idx = s.indexOf(major <= 5 ? '/' : '@', start);
  if (idx <= 0) return undefined;
  const [name, version] = [s.slice(0, idx), s.slice(idx + 1)];
  const baseVersion = major <= 5 ? (version.indexOf('_') > 0 ? version.slice(0, version.indexOf('_')) : version) : stripPeerSuffix(version);
  return { name, version, baseVersion };
}

function getImporterEntries(raw: Record<string, unknown>, major: number): Map<string, ImporterDep> {
  const out = new Map<string, ImporterDep>();
  const specs = major <= 5 && isRecord(raw.specifiers) ? raw.specifiers : undefined;
  for (const section of DEP_SECTIONS) {
    const sec = raw[section];
    if (!isRecord(sec)) continue;
    for (const [name, val] of Object.entries(sec)) {
      if (out.has(name)) continue;
      if (major <= 5 && typeof val === 'string') {
        out.set(name, { specifier: specs && typeof specs[name] === 'string' ? specs[name] : val, version: val, section });
      } else if (isRecord(val) && typeof val.version === 'string') {
        out.set(name, { specifier: typeof val.specifier === 'string' ? val.specifier : val.version, version: val.version, section });
      }
    }
  }
  return out;
}

function findSourceImporter(parsedLock: Record<string, unknown>, lockDir: string, pkgDir: string, lockPath: string) {
  const rel = toPosixRel(lockDir, pkgDir);
  const isAncestor = rel === '..' || rel.startsWith('../') || path.isAbsolute(rel);
  if (isRecord(parsedLock.importers)) {
    for (const key of [rel, `${rel}/`]) {
      const hit = parsedLock.importers[key];
      if (isRecord(hit)) {
        return { importerKey: key, hasImportersMap: true, rawImporter: hit, usedAncestorFallback: false };
      }
    }
    if (isAncestor && isRecord(parsedLock.importers['.'])) {
      return { importerKey: '.', hasImportersMap: true, rawImporter: parsedLock.importers['.'], usedAncestorFallback: true };
    }
    throw new UnscopedValidationError(
      lit`PnpmImporterNotFoundInLockfile`,
      `Cannot find importer '${rel}' for package '${pkgDir}' in pnpm lockfile '${lockPath}'. Ensure 'depsLockFilePath' points to the lockfile managing this package.`,
    );
  }
  const rawImporter: Record<string, unknown> = {};
  for (const k of ['specifiers', ...DEP_SECTIONS] as const) if (isRecord(parsedLock[k])) rawImporter[k] = parsedLock[k];
  return { importerKey: '.', hasImportersMap: false, rawImporter, usedAncestorFallback: isAncestor };
}

function resolveGraphKey(name: string, ver: string, major: number, snaps: Record<string, unknown>, pkgs: Record<string, unknown>) {
  if (ver.startsWith('link:')) return undefined;
  if (major >= 9) {
    const candidates = [ver, `${name}@${ver}`];
    return candidates.find(c => isRecord(snaps[c])) ?? candidates.find(c => isRecord(pkgs[c]));
  }
  const sep = major >= 6 ? '@' : '/';
  const candidates = ver.startsWith('/') ? [ver] : [`/${name}${sep}${ver}`, ver, `/${ver}`];
  return candidates.find(c => isRecord(pkgs[c]));
}

function walkGraph(
  lockDir: string,
  importersMap: Record<string, unknown> | undefined,
  major: number,
  snaps: Record<string, unknown>,
  pkgs: Record<string, unknown>,
  initialQueue: Array<{ entries: Map<string, ImporterDep>; dir: string }>,
  followLinkedDevDeps: boolean,
  initialKeys: string[] = [],
  onLink?: (entry: ImporterDep, fromDir: string, targetDir: string, targetKey: string, targetImp?: Record<string, unknown>) => void,
): string[] {
  const visitedKeys = new Set(initialKeys), orderedKeys = [...initialKeys], keyQueue = [...initialKeys];
  const visitedImps = new Set<string>(), impQueue = [...initialQueue];
  const enqueue = (k?: string) => { if (k && !visitedKeys.has(k)) { visitedKeys.add(k); orderedKeys.push(k); keyQueue.push(k); } };

  while (impQueue.length > 0 || keyQueue.length > 0) {
    while (impQueue.length > 0) {
      const { entries, dir } = impQueue.shift()!;
      for (const [dep, entry] of entries) {
        if (entry.version.startsWith('link:')) {
          const targetDir = path.resolve(dir, entry.version.slice('link:'.length));
          const targetKey = toPosixRel(lockDir, targetDir);
          const rawTarget = importersMap && isRecord(importersMap[targetKey]) ? importersMap[targetKey] as Record<string, unknown> : undefined;
          onLink?.(entry, dir, targetDir, targetKey, rawTarget);
          if (rawTarget && !visitedImps.has(targetKey)) {
            visitedImps.add(targetKey);
            const child = getImporterEntries(rawTarget, major);
            if (!followLinkedDevDeps) for (const [k, v] of child) if (v.section === 'devDependencies') child.delete(k);
            impQueue.push({ entries: child, dir: targetDir });
          }
        } else {
          enqueue(resolveGraphKey(dep, entry.version, major, snaps, pkgs));
        }
      }
    }
    while (keyQueue.length > 0) {
      const key = keyQueue.shift()!;
      const rec = major >= 9 && isRecord(snaps[key]) ? snaps[key] : pkgs[key];
      if (!isRecord(rec)) continue;
      for (const sec of GRAPH_SECTIONS) {
        if (!isRecord(rec[sec])) continue;
        for (const [cName, cVer] of Object.entries(rec[sec] as Record<string, unknown>)) {
          if (typeof cVer === 'string') enqueue(resolveGraphKey(cName, cVer, major, snaps, pkgs));
        }
      }
    }
  }
  return orderedKeys;
}

function rebaseEntry(raw: Record<string, unknown>, lockDir: string, ctx: RebaseContext, includeRes: boolean) {
  const out = clone(raw);
  if (includeRes && isRecord(out.resolution)) {
    if (typeof out.resolution.directory === 'string') out.resolution.directory = rebaseRelativePath(out.resolution.directory, lockDir, ctx);
    if (typeof out.resolution.tarball === 'string' && out.resolution.tarball.startsWith('file:')) {
      out.resolution.tarball = rebaseDepRef(out.resolution.tarball, lockDir, ctx, true);
    }
  }
  for (const sec of GRAPH_SECTIONS) {
    if (!isRecord(out[sec])) continue;
    for (const [k, v] of Object.entries(out[sec] as Record<string, unknown>)) {
      if (typeof v === 'string' && v.startsWith('file:')) (out[sec] as Record<string, unknown>)[k] = rebaseDepRef(v, lockDir, ctx, true);
    }
  }
  return out;
}

const rebaseVer = (v: string, impDir: string, lockDir: string, ctx: RebaseContext) =>
  v.startsWith('link:') ? rebaseDepRef(v, impDir, ctx) : (v.startsWith('file:') ? rebaseDepRef(v, lockDir, ctx, true) : v);

function rebaseImporter(raw: Record<string, unknown>, impDir: string, lockDir: string, major: number, ctx: RebaseContext) {
  const out = clone(raw);
  if (major <= 5 && isRecord(out.specifiers)) {
    for (const [k, v] of Object.entries(out.specifiers)) if (typeof v === 'string') out.specifiers[k] = rebaseDepRef(v, impDir, ctx);
  }
  for (const sec of DEP_SECTIONS) {
    if (!isRecord(out[sec])) continue;
    for (const val of Object.values(out[sec] as Record<string, unknown>)) {
      if (isRecord(val)) {
        if (typeof val.specifier === 'string') val.specifier = rebaseDepRef(val.specifier, impDir, ctx);
        if (typeof val.version === 'string') val.version = rebaseVer(val.version, impDir, lockDir, ctx);
      }
    }
    if (major <= 5) {
      for (const [k, v] of Object.entries(out[sec] as Record<string, unknown>)) {
        if (typeof v === 'string') (out[sec] as Record<string, unknown>)[k] = rebaseVer(v, impDir, lockDir, ctx);
      }
    }
  }
  return out;
}

function prunePnpmLockfile(
  parsedLock: Record<string, unknown>,
  lockPath: string,
  lockDir: string,
  pkgDir: string,
  dependencies: Record<string, string>,
  ctx: RebaseContext,
) {
  const major = Number.parseInt(String(parsedLock.lockfileVersion ?? '9.0').trim().split('.')[0], 10) || 9;
  const snapshots = isRecord(parsedLock.snapshots) ? parsedLock.snapshots : {};
  const packages = isRecord(parsedLock.packages) ? parsedLock.packages : {};
  const importersMap = isRecord(parsedLock.importers) ? parsedLock.importers : undefined;
  const source = findSourceImporter(parsedLock, lockDir, pkgDir, lockPath);
  const entryDir = source.usedAncestorFallback ? lockDir : pkgDir;
  const sourceEntries = getImporterEntries(source.rawImporter, major);

  const direct = new Map<string, { entry: ImporterDep; fromDir: string }>();
  const transitive = new Map<string, { specifier: string; version: string; key: string }>();
  let localKeys: string[] | undefined, rootKeys: string[] | undefined, rootImpEntries: Map<string, ImporterDep> | undefined;

  const findInKeys = (keys: string[], modName: string, spec: string) => {
    const hits = keys.filter(k => parsePackageKeyParts(k, major)?.name === modName);
    if (hits.length === 0) return undefined;
    const picked = hits.find(k => [parsePackageKeyParts(k, major)?.baseVersion, parsePackageKeyParts(k, major)?.version].includes(spec)) ?? hits[0];
    return { specifier: spec, version: parsePackageKeyParts(picked, major)!.version, key: picked };
  };

  for (const [modName, spec] of Object.entries(dependencies)) {
    const found = sourceEntries.get(modName);
    if (found) { direct.set(modName, { entry: found, fromDir: entryDir }); continue; }
    localKeys ??= walkGraph(lockDir, importersMap, major, snapshots, packages, [{ entries: sourceEntries, dir: entryDir }], true);
    const localHit = findInKeys(localKeys, modName, spec);
    if (localHit) { transitive.set(modName, localHit); continue; }
    if (source.importerKey !== '.' && importersMap && isRecord(importersMap['.'])) {
      rootImpEntries ??= getImporterEntries(importersMap['.'], major);
      const rootHit = rootImpEntries.get(modName);
      if (rootHit) { direct.set(modName, { entry: rootHit, fromDir: lockDir }); continue; }
      rootKeys ??= walkGraph(lockDir, importersMap, major, snapshots, packages, [{ entries: rootImpEntries, dir: lockDir }], true);
      const rootTransHit = findInKeys(rootKeys, modName, spec);
      if (rootTransHit) { transitive.set(modName, rootTransHit); continue; }
    }
    throw new UnscopedValidationError(
      lit`PnpmDependencyNotFoundInLockfile`,
      `Cannot find dependency '${modName}' for package '${source.importerKey}' in pnpm lockfile '${lockPath}'. Run 'pnpm install' to update your lockfile.`,
    );
  }

  const rootDeps: Record<string, unknown> = {}, rootSpecs: Record<string, string> = {};
  const initQueue: Array<{ entries: Map<string, ImporterDep>; dir: string }> = [], initKeys: string[] = [];
  for (const modName of Object.keys(dependencies)) {
    const d = direct.get(modName);
    if (d) {
      const specifier = rebaseDepRef(d.entry.specifier, d.fromDir, ctx);
      const version = rebaseVer(d.entry.version, d.fromDir, lockDir, ctx);
      rootSpecs[modName] = specifier;
      rootDeps[modName] = major <= 5 ? version : { specifier, version };
      if (d.entry.version.startsWith('link:')) {
        initQueue.push({ entries: new Map([[modName, d.entry]]), dir: d.fromDir });
      } else {
        const k = resolveGraphKey(modName, d.entry.version, major, snapshots, packages);
        if (k) initKeys.push(k);
      }
    } else {
      const fb = transitive.get(modName)!;
      const rebased = rebaseVer(fb.version, lockDir, lockDir, ctx);
      rootSpecs[modName] = fb.specifier;
      rootDeps[modName] = major <= 5 ? rebased : { specifier: fb.specifier, version: rebased };
      initKeys.push(fb.key);
    }
  }

  const workspacePackages: string[] = [], secondaryImporters = new Map<string, Record<string, unknown>>();
  const keptKeys = walkGraph(
    lockDir, importersMap, major, snapshots, packages, initQueue, false, initKeys,
    (entry, fromDir, targetDir, targetKey, targetImp) => {
      const rebased = rebaseRelativePath(entry.version.slice('link:'.length), fromDir, ctx);
      if (entry.specifier.startsWith('workspace:')) workspacePackages.push(rebased);
      if (targetImp && targetDir !== pkgDir && !secondaryImporters.has(targetKey)) {
        secondaryImporters.set(rebased, rebaseImporter(targetImp, targetDir, lockDir, major, ctx));
      }
    });

  const lockfile: Record<string, unknown> = {};
  for (const k of PRESERVED_LOCKFILE_KEYS) {
    const v = parsedLock[k];
    if (v !== undefined) lockfile[k] = k === 'patchedDependencies' && isRecord(v) ? rebasePatchedDeps(v, lockDir, ctx) : (isRecord(v) ? clone(v) : v);
  }
  if (source.hasImportersMap || secondaryImporters.size > 0) {
    lockfile.importers = {
      '.': { ...(major <= 5 && Object.keys(rootSpecs).length ? { specifiers: rootSpecs } : {}), ...(Object.keys(rootDeps).length ? { dependencies: rootDeps } : {}) },
      ...Object.fromEntries(secondaryImporters),
    };
  } else {
    if (major <= 5 && Object.keys(rootSpecs).length) lockfile.specifiers = rootSpecs;
    if (Object.keys(rootDeps).length) lockfile.dependencies = rootDeps;
  }

  const rebasePkgKey = (k: string) => {
    const idx = k.indexOf('@file:');
    return idx >= 0 ? `${k.slice(0, idx + 1)}${rebaseDepRef(k.slice(idx + 1), lockDir, ctx, true)}` : (k.startsWith('file:') ? rebaseDepRef(k, lockDir, ctx, true) : k);
  };
  const resolvePkgKey = (k: string) => isRecord(packages[k]) ? k : (isRecord(packages[stripPeerSuffix(k)]) ? stripPeerSuffix(k) : undefined);
  const prunedPackages: Record<string, unknown> = {}, prunedSnapshots: Record<string, unknown> = {};
  for (const k of keptKeys) {
    const pk = major >= 9 ? resolvePkgKey(k) : (isRecord(packages[k]) ? k : undefined);
    if (pk && isRecord(packages[pk])) {
      prunedPackages[rebasePkgKey(pk)] ??= rebaseEntry(packages[pk] as Record<string, unknown>, lockDir, ctx, true);
    }
    if (major >= 9 && isRecord(snapshots[k])) {
      prunedSnapshots[rebasePkgKey(k)] = rebaseEntry(snapshots[k] as Record<string, unknown>, lockDir, ctx, false);
    }
  }
  if (Object.keys(prunedPackages).length > 0 || Object.keys(packages).length > 0) lockfile.packages = prunedPackages;
  if (major >= 9 && (Object.keys(prunedSnapshots).length > 0 || Object.keys(snapshots).length > 0)) lockfile.snapshots = prunedSnapshots;

  return {
    lockfile,
    workspacePackages,
    hasSecondaryImporters: secondaryImporters.size > 0,
    majorVersion: major,
    usedAncestorFallback: source.usedAncestorFallback,
  };
}
