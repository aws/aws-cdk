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

interface RebaseContext {
  readonly projectRoot: string;
  readonly outputDir: string;
  readonly containerInputDir?: string;
}

interface ImporterDepEntry {
  readonly specifier: string;
  readonly version: string;
  readonly section: DepSection;
}

type DepSection = 'dependencies' | 'optionalDependencies' | 'devDependencies';
const DEP_SECTIONS: readonly DepSection[] = ['dependencies', 'optionalDependencies', 'devDependencies'];
const GRAPH_SECTIONS = ['dependencies', 'optionalDependencies'] as const;

// Workspace/linking keys that would break or confuse isolated asset installs.
const WORKSPACE_LAYOUT_KEYS = new Set([
  'packages', 'sharedWorkspaceLockfile', 'linkWorkspacePackages', 'preferWorkspacePackages',
  'saveWorkspaceProtocol', 'nodeLinker', 'symlink', 'modulesDir', 'lockfileDir',
]);

const PRESERVED_LOCKFILE_KEYS = new Set([
  'lockfileVersion', 'settings', 'catalogs', 'overrides', 'packageExtensionsChecksum',
  'ignoredOptionalDependencies', 'neverBuiltDependencies', 'onlyBuiltDependencies',
  'patchedDependencies', 'pnpmfileChecksum', 'time',
]);

/** Returns an install command enforcing `--frozen-lockfile` (and `--prod` for secondary importers). */
export function getPnpmFrozenInstallCommand(
  baseInstallCommand: readonly string[],
  hasSecondaryImporters = false,
): string[] {
  const cmd = baseInstallCommand.map(arg => arg === '--no-prefer-frozen-lockfile' ? '--frozen-lockfile' : arg);
  if (!cmd.includes('--frozen-lockfile')) cmd.push('--frozen-lockfile');
  if (hasSecondaryImporters && !cmd.includes('--prod')) cmd.push('--prod');
  return cmd;
}

/**
 * Prepares isolated `pnpm-workspace.yaml`, `package.json`, and pruned `pnpm-lock.yaml`
 * containing only the dependency closure required for `options.dependencies`.
 * Returns `undefined` when the lockfile is absent, empty, or a dummy fixture.
 */
export function preparePnpmBundlingFiles(options: PreparePnpmBundlingOptions): PreparedPnpmBundlingFiles | undefined {
  if (!fs.existsSync(options.lockFilePath)) return undefined;
  const rawLockText = fs.readFileSync(options.lockFilePath, 'utf8');
  if (!rawLockText.trim()) return undefined;

  const parsedLock = YAML.parse(rawLockText);
  if (!isRecord(parsedLock)) return undefined;
  if (
    parsedLock.lockfileVersion === undefined &&
    !isRecord(parsedLock.importers) &&
    !isRecord(parsedLock.packages) &&
    !isRecord(parsedLock.dependencies)
  ) {
    return undefined;
  }

  const lockFileDir = path.dirname(path.resolve(options.lockFilePath));
  const pkgDir = path.dirname(path.resolve(options.pkgPath));
  const rebaseCtx: RebaseContext = {
    projectRoot: path.resolve(options.projectRoot),
    outputDir: options.outputDir,
    containerInputDir: options.containerInputDir,
  };

  const pruned = prunePnpmLockfile(parsedLock, options.lockFilePath, lockFileDir, pkgDir, options.dependencies, rebaseCtx);
  const workspaceYamlPath = findWorkspaceYamlPath(lockFileDir, rebaseCtx.projectRoot);
  const workspaceYaml = buildAssetPnpmWorkspaceYaml(workspaceYamlPath, pruned.workspacePackages, rebaseCtx);
  const rootPnpmConfig = readRootPnpmConfig(lockFileDir, options.pkgPath, rebaseCtx);

  const rebasedDeps: Record<string, string> = {};
  for (const [name, spec] of Object.entries(options.dependencies)) {
    rebasedDeps[name] = rebaseDependencyRef(spec, pkgDir, rebaseCtx);
  }

  return {
    workspaceYaml,
    packageJson: { dependencies: rebasedDeps, ...(rootPnpmConfig ? { pnpm: rootPnpmConfig } : {}) },
    lockFileYaml: YAML.stringify(pruned.lockfile),
    hasSecondaryImporters: pruned.hasSecondaryImporters,
    lockfileMajorVersion: pruned.lockfileMajorVersion,
    freezeLockfile: !pruned.usedAncestorFallback,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneRecord<T extends Record<string, unknown>>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

function toPosixRel(fromDir: string, toDir: string): string {
  const rel = path.relative(fromDir, toDir).replace(/\\/g, '/');
  return rel === '' ? '.' : rel;
}

function parseMajorVersion(lockfileVersion: unknown): number {
  const major = Number.parseInt(String(lockfileVersion ?? '9.0').trim().split('.')[0], 10);
  return Number.isNaN(major) ? 9 : major;
}

function findWorkspaceYamlPath(lockFileDir: string, projectRoot: string): string | undefined {
  let current = path.resolve(lockFileDir);
  const resolvedRoot = path.resolve(projectRoot);
  const startedOutsideRoot = path.relative(resolvedRoot, lockFileDir).startsWith('..');
  while (true) {
    const candidate = path.join(current, 'pnpm-workspace.yaml');
    if (fs.existsSync(candidate)) return candidate;
    if (current === resolvedRoot) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    if (!startedOutsideRoot && path.relative(resolvedRoot, parent).startsWith('..')) break;
    current = parent;
  }
  return undefined;
}

function rebaseRelativePath(rawRelPath: string, fromHostDir: string, ctx: RebaseContext): string {
  if (path.posix.isAbsolute(rawRelPath) || path.win32.isAbsolute(rawRelPath)) return rawRelPath;
  const hostTarget = path.resolve(fromHostDir, rawRelPath);
  if (ctx.containerInputDir) {
    const relFromRoot = path.relative(ctx.projectRoot, hostTarget);
    if (relFromRoot !== '..' && !relFromRoot.startsWith(`..${path.sep}`) && !path.isAbsolute(relFromRoot)) {
      const containerTarget = path.posix.join(ctx.containerInputDir.replace(/\\/g, '/'), relFromRoot.replace(/\\/g, '/'));
      const rel = path.posix.relative(ctx.outputDir.replace(/\\/g, '/'), containerTarget);
      return rel === '' ? '.' : rel;
    }
  }
  return toPosixRel(path.resolve(ctx.outputDir), hostTarget);
}

function rebaseDependencyRef(ref: string, fromHostDir: string, ctx: RebaseContext): string {
  for (const prefix of ['file:', 'link:']) {
    if (ref.startsWith(prefix)) return `${prefix}${rebaseRelativePath(ref.slice(prefix.length), fromHostDir, ctx)}`;
  }
  return ref;
}

function filterPnpmSettings(raw: Record<string, unknown>, fromHostDir: string, ctx: RebaseContext): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (WORKSPACE_LAYOUT_KEYS.has(key) || value === undefined) continue;
    if (key === 'patchedDependencies' && isRecord(value)) {
      const rebased: Record<string, unknown> = {};
      for (const [pkgKey, patchRel] of Object.entries(value)) {
        rebased[pkgKey] = typeof patchRel === 'string' ? rebaseRelativePath(patchRel, fromHostDir, ctx) : patchRel;
      }
      result[key] = rebased;
    } else {
      result[key] = isRecord(value) ? cloneRecord(value) : value;
    }
  }
  return result;
}

function buildAssetPnpmWorkspaceYaml(
  workspaceYamlPath: string | undefined,
  extraWorkspacePackages: string[],
  ctx: RebaseContext,
): string {
  let result: Record<string, unknown> = {};
  if (workspaceYamlPath && fs.existsSync(workspaceYamlPath)) {
    const raw = fs.readFileSync(workspaceYamlPath, 'utf8');
    const parsed = raw.trim() ? YAML.parse(raw) : undefined;
    if (isRecord(parsed)) {
      result = filterPnpmSettings(parsed, path.dirname(path.resolve(workspaceYamlPath)), ctx);
    }
  }
  if (extraWorkspacePackages.length > 0) result.packages = Array.from(new Set(extraWorkspacePackages));
  return Object.keys(result).length === 0 ? '' : YAML.stringify(result);
}

function readRootPnpmConfig(lockFileDir: string, pkgPath: string, ctx: RebaseContext): Record<string, unknown> | undefined {
  for (const candidate of [path.join(lockFileDir, 'package.json'), path.resolve(pkgPath)]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (!isRecord(parsed) || !isRecord(parsed.pnpm)) continue;
      const filtered = filterPnpmSettings(parsed.pnpm, path.dirname(candidate), ctx);
      if (Object.keys(filtered).length > 0) return filtered;
    } catch {
      // Unreadable or malformed package.json files are ignored here; bundling validates pkgPath.
    }
  }
  return undefined;
}

/** Strips trailing balanced `(...)` peer/patch suffixes (e.g. `debug@4.4.3(supports-color@7.1.0)`). */
function stripPeerSuffix(key: string): string {
  let end = key.length;
  while (end > 0 && key[end - 1] === ')') {
    let depth = 0;
    let i = end - 1;
    while (i >= 0) {
      if (key[i] === ')') depth++;
      else if (key[i] === '(' && --depth === 0) break;
      i--;
    }
    if (depth !== 0 || i <= 0) break;
    end = i;
  }
  return key.slice(0, end);
}

function parsePackageKeyParts(key: string, majorVersion: number): { name: string; version: string; baseVersion: string } | undefined {
  const trimmed = key.startsWith('/') ? key.slice(1) : key;
  const searchStart = trimmed.startsWith('@') ? trimmed.indexOf('/') + 1 : 0;
  if (trimmed.startsWith('@') && searchStart === 0) return undefined;
  const delimIdx = trimmed.indexOf(majorVersion <= 5 ? '/' : '@', searchStart);
  if (delimIdx <= 0) return undefined;
  const name = trimmed.slice(0, delimIdx);
  const version = trimmed.slice(delimIdx + 1);
  if (majorVersion <= 5) {
    const underscoreIdx = version.indexOf('_');
    return { name, version, baseVersion: underscoreIdx > 0 ? version.slice(0, underscoreIdx) : version };
  }
  return { name, version, baseVersion: stripPeerSuffix(version) };
}

function getImporterEntries(rawImporter: Record<string, unknown>, majorVersion: number): Map<string, ImporterDepEntry> {
  const entries = new Map<string, ImporterDepEntry>();
  const specMap = majorVersion <= 5 && isRecord(rawImporter.specifiers) ? rawImporter.specifiers : undefined;
  for (const section of DEP_SECTIONS) {
    const rawSection = rawImporter[section];
    if (!isRecord(rawSection)) continue;
    for (const [depName, depVal] of Object.entries(rawSection)) {
      if (entries.has(depName)) continue;
      if (majorVersion <= 5 && typeof depVal === 'string') {
        const spec = specMap && typeof specMap[depName] === 'string' ? specMap[depName] : depVal;
        entries.set(depName, { specifier: spec, version: depVal, section });
      } else if (isRecord(depVal) && typeof depVal.version === 'string') {
        entries.set(depName, { specifier: typeof depVal.specifier === 'string' ? depVal.specifier : depVal.version, version: depVal.version, section });
      }
    }
  }
  return entries;
}

function findSourceImporter(parsedLock: Record<string, unknown>, lockFileDir: string, pkgDir: string, lockFilePath: string) {
  const rel = toPosixRel(lockFileDir, pkgDir);
  const isAncestor = rel === '..' || rel.startsWith('../') || path.isAbsolute(rel);
  if (isRecord(parsedLock.importers)) {
    for (const key of [rel, `${rel}/`]) {
      const hit = parsedLock.importers[key];
      if (isRecord(hit)) return { importerKey: key, hasImportersMap: true, rawImporter: hit, usedAncestorFallback: false };
    }
    if (isAncestor && isRecord(parsedLock.importers['.'])) {
      return { importerKey: '.', hasImportersMap: true, rawImporter: parsedLock.importers['.'], usedAncestorFallback: true };
    }
    throw new UnscopedValidationError(
      lit`PnpmImporterNotFoundInLockfile`,
      `Cannot find importer '${rel}' for package '${pkgDir}' in pnpm lockfile '${lockFilePath}'. Ensure 'depsLockFilePath' points to the lockfile managing this package.`,
    );
  }
  const rawImporter: Record<string, unknown> = {};
  for (const k of ['specifiers', ...DEP_SECTIONS] as const) {
    if (isRecord(parsedLock[k])) rawImporter[k] = parsedLock[k];
  }
  return { importerKey: '.', hasImportersMap: false, rawImporter, usedAncestorFallback: isAncestor };
}

function resolveGraphKey(
  depName: string,
  depVersion: string,
  majorVersion: number,
  snapshots: Record<string, unknown>,
  packages: Record<string, unknown>,
): string | undefined {
  if (depVersion.startsWith('link:')) return undefined;
  if (majorVersion >= 9) {
    const candidates = [depVersion, `${depName}@${depVersion}`];
    return candidates.find(c => isRecord(snapshots[c])) ?? candidates.find(c => isRecord(packages[c]));
  }
  const sep = majorVersion >= 6 ? '@' : '/';
  const candidates = depVersion.startsWith('/') ? [depVersion] : [`/${depName}${sep}${depVersion}`, depVersion, `/${depVersion}`];
  return candidates.find(c => isRecord(packages[c]));
}

interface LockGraphContext {
  readonly lockFileDir: string;
  readonly importersMap?: Record<string, unknown>;
  readonly majorVersion: number;
  readonly snapshots: Record<string, unknown>;
  readonly packages: Record<string, unknown>;
}

function walkDependencyGraph(
  ctx: LockGraphContext,
  initialQueue: Array<{ entries: Map<string, ImporterDepEntry>; dir: string }>,
  followLinkedDevDeps: boolean,
  initialKeys: string[] = [],
  onLinkedImporter?: (entry: ImporterDepEntry, fromDir: string, targetDir: string, targetImpKey: string, targetImp?: Record<string, unknown>) => void,
): string[] {
  const visitedKeys = new Set<string>(initialKeys);
  const orderedKeys = [...visitedKeys];
  const keyQueue = [...orderedKeys];
  const visitedImporters = new Set<string>();
  const impQueue = [...initialQueue];

  const enqueueKey = (key: string | undefined) => {
    if (key && !visitedKeys.has(key)) {
      visitedKeys.add(key);
      orderedKeys.push(key);
      keyQueue.push(key);
    }
  };

  while (impQueue.length > 0 || keyQueue.length > 0) {
    while (impQueue.length > 0) {
      const { entries, dir } = impQueue.shift()!;
      for (const [depName, entry] of entries) {
        if (entry.version.startsWith('link:')) {
          const targetDir = path.resolve(dir, entry.version.slice('link:'.length));
          const targetKey = toPosixRel(ctx.lockFileDir, targetDir);
          const rawTarget = ctx.importersMap && isRecord(ctx.importersMap[targetKey])
            ? ctx.importersMap[targetKey] as Record<string, unknown>
            : undefined;
          onLinkedImporter?.(entry, dir, targetDir, targetKey, rawTarget);
          if (rawTarget && !visitedImporters.has(targetKey)) {
            visitedImporters.add(targetKey);
            const childEntries = getImporterEntries(rawTarget, ctx.majorVersion);
            if (!followLinkedDevDeps) {
              for (const [k, v] of childEntries) if (v.section === 'devDependencies') childEntries.delete(k);
            }
            impQueue.push({ entries: childEntries, dir: targetDir });
          }
        } else {
          enqueueKey(resolveGraphKey(depName, entry.version, ctx.majorVersion, ctx.snapshots, ctx.packages));
        }
      }
    }
    while (keyQueue.length > 0) {
      const nodeKey = keyQueue.shift()!;
      const nodeRec = ctx.majorVersion >= 9 && isRecord(ctx.snapshots[nodeKey]) ? ctx.snapshots[nodeKey] : ctx.packages[nodeKey];
      if (!isRecord(nodeRec)) continue;
      for (const sec of GRAPH_SECTIONS) {
        const deps = nodeRec[sec];
        if (!isRecord(deps)) continue;
        for (const [childName, childVer] of Object.entries(deps)) {
          if (typeof childVer === 'string') {
            enqueueKey(resolveGraphKey(childName, childVer, ctx.majorVersion, ctx.snapshots, ctx.packages));
          }
        }
      }
    }
  }
  return orderedKeys;
}

function findMatchingFallbackKey(keys: string[], modName: string, requestedSpec: string, majorVersion: number) {
  const matches = keys.filter(k => parsePackageKeyParts(k, majorVersion)?.name === modName);
  if (matches.length === 0) return undefined;
  const chosen = matches.find(k => {
    const p = parsePackageKeyParts(k, majorVersion);
    return p?.baseVersion === requestedSpec || p?.version === requestedSpec;
  }) ?? matches[0];
  return { specifier: requestedSpec, version: parsePackageKeyParts(chosen, majorVersion)!.version, key: chosen };
}

function rebaseFilePrefix(refValue: string, lockFileDir: string, ctx: RebaseContext): string {
  if (!refValue.startsWith('file:')) return refValue;
  const rest = refValue.slice('file:'.length);
  const parenIdx = rest.indexOf('(');
  return parenIdx > 0
    ? `file:${rebaseRelativePath(rest.slice(0, parenIdx), lockFileDir, ctx)}${rest.slice(parenIdx)}`
    : `file:${rebaseRelativePath(rest, lockFileDir, ctx)}`;
}

function rebaseFilePackageKey(pkgKey: string, lockFileDir: string, ctx: RebaseContext): string {
  const fileIdx = pkgKey.indexOf('@file:');
  if (fileIdx >= 0) return `${pkgKey.slice(0, fileIdx + 1)}${rebaseFilePrefix(pkgKey.slice(fileIdx + 1), lockFileDir, ctx)}`;
  return pkgKey.startsWith('file:') ? rebaseFilePrefix(pkgKey, lockFileDir, ctx) : pkgKey;
}

function cloneAndRebaseEntry(raw: Record<string, unknown>, lockFileDir: string, ctx: RebaseContext, includeResolution: boolean) {
  const cloned = cloneRecord(raw);
  if (includeResolution && isRecord(cloned.resolution)) {
    if (typeof cloned.resolution.directory === 'string') cloned.resolution.directory = rebaseRelativePath(cloned.resolution.directory, lockFileDir, ctx);
    if (typeof cloned.resolution.tarball === 'string' && cloned.resolution.tarball.startsWith('file:')) {
      cloned.resolution.tarball = rebaseFilePrefix(cloned.resolution.tarball, lockFileDir, ctx);
    }
  }
  for (const sec of GRAPH_SECTIONS) {
    const deps = cloned[sec];
    if (!isRecord(deps)) continue;
    for (const [k, v] of Object.entries(deps)) {
      if (typeof v === 'string' && v.startsWith('file:')) deps[k] = rebaseFilePrefix(v, lockFileDir, ctx);
    }
  }
  return cloned;
}

function rebaseLockVersion(ver: string, fromImporterDir: string, lockFileDir: string, ctx: RebaseContext): string {
  if (ver.startsWith('link:')) return rebaseDependencyRef(ver, fromImporterDir, ctx);
  return ver.startsWith('file:') ? rebaseFilePrefix(ver, lockFileDir, ctx) : ver;
}

function rebaseImporterRecord(
  rawImporter: Record<string, unknown>,
  fromImporterDir: string,
  lockFileDir: string,
  majorVersion: number,
  ctx: RebaseContext,
): Record<string, unknown> {
  const cloned = cloneRecord(rawImporter);

  if (majorVersion <= 5 && isRecord(cloned.specifiers)) {
    for (const [k, v] of Object.entries(cloned.specifiers)) {
      if (typeof v === 'string') cloned.specifiers[k] = rebaseDependencyRef(v, fromImporterDir, ctx);
    }
  }
  for (const sec of DEP_SECTIONS) {
    const secObj = cloned[sec];
    if (!isRecord(secObj)) continue;
    for (const [depName, val] of Object.entries(secObj)) {
      if (majorVersion <= 5 && typeof val === 'string') {
        secObj[depName] = rebaseLockVersion(val, fromImporterDir, lockFileDir, ctx);
      } else if (isRecord(val)) {
        if (typeof val.specifier === 'string') val.specifier = rebaseDependencyRef(val.specifier, fromImporterDir, ctx);
        if (typeof val.version === 'string') val.version = rebaseLockVersion(val.version, fromImporterDir, lockFileDir, ctx);
      }
    }
  }
  return cloned;
}

function prunePnpmLockfile(
  parsedLock: Record<string, unknown>,
  lockFilePath: string,
  lockFileDir: string,
  pkgDir: string,
  dependencies: Record<string, string>,
  rebaseCtx: RebaseContext,
) {
  const majorVersion = parseMajorVersion(parsedLock.lockfileVersion);
  const snapshots = isRecord(parsedLock.snapshots) ? parsedLock.snapshots : {};
  const packages = isRecord(parsedLock.packages) ? parsedLock.packages : {};
  const importersMap = isRecord(parsedLock.importers) ? parsedLock.importers : undefined;
  const sourceInfo = findSourceImporter(parsedLock, lockFileDir, pkgDir, lockFilePath);
  const entryBaseDir = sourceInfo.usedAncestorFallback ? lockFileDir : pkgDir;
  const sourceEntries = getImporterEntries(sourceInfo.rawImporter, majorVersion);

  const missingFromDirect: string[] = [];
  const directFound = new Map<string, { entry: ImporterDepEntry; fromDir: string }>();
  for (const modName of Object.keys(dependencies)) {
    const found = sourceEntries.get(modName);
    if (found) directFound.set(modName, { entry: found, fromDir: entryBaseDir });
    else missingFromDirect.push(modName);
  }

  const graphCtx: LockGraphContext = { lockFileDir, importersMap, majorVersion, snapshots, packages };

  const fallbackTransitive = new Map<string, { specifier: string; version: string; key: string }>();
  if (missingFromDirect.length > 0) {
    const localReachable = walkDependencyGraph(graphCtx, [{ entries: sourceEntries, dir: entryBaseDir }], true);
    let rootEntries: Map<string, ImporterDepEntry> | undefined;
    let rootReachable: string[] | undefined;

    for (const modName of missingFromDirect) {
      const spec = dependencies[modName];
      const localMatch = findMatchingFallbackKey(localReachable, modName, spec, majorVersion);
      if (localMatch) {
        fallbackTransitive.set(modName, localMatch);
        continue;
      }
      if (sourceInfo.importerKey !== '.' && importersMap && isRecord(importersMap['.'])) {
        rootEntries ??= getImporterEntries(importersMap['.'], majorVersion);
        const rootDirect = rootEntries.get(modName);
        if (rootDirect) {
          directFound.set(modName, { entry: rootDirect, fromDir: lockFileDir });
          continue;
        }
        rootReachable ??= walkDependencyGraph(graphCtx, [{ entries: rootEntries, dir: lockFileDir }], true);
        const rootMatch = findMatchingFallbackKey(rootReachable, modName, spec, majorVersion);
        if (rootMatch) {
          fallbackTransitive.set(modName, rootMatch);
          continue;
        }
      }
      throw new UnscopedValidationError(
        lit`PnpmDependencyNotFoundInLockfile`,
        `Cannot find dependency '${modName}' for package '${sourceInfo.importerKey}' in pnpm lockfile '${lockFilePath}'. Run 'pnpm install' to update your lockfile.`,
      );
    }
  }

  const rootEntries: Array<[string, { specifier: string; version: string }]> = [];
  const mainInitialQueue: Array<{ entries: Map<string, ImporterDepEntry>; dir: string }> = [];
  const mainInitialKeys: string[] = [];

  for (const modName of Object.keys(dependencies)) {
    const info = directFound.get(modName);
    if (info) {
      const { entry, fromDir } = info;
      const rebasedVer = rebaseLockVersion(entry.version, fromDir, lockFileDir, rebaseCtx);
      rootEntries.push([modName, { specifier: rebaseDependencyRef(entry.specifier, fromDir, rebaseCtx), version: rebasedVer }]);
      if (entry.version.startsWith('link:')) {
        mainInitialQueue.push({ entries: new Map([[modName, entry]]), dir: fromDir });
      } else {
        const key = resolveGraphKey(modName, entry.version, majorVersion, snapshots, packages);
        if (key) mainInitialKeys.push(key);
      }
    } else {
      const fb = fallbackTransitive.get(modName)!;
      rootEntries.push([modName, { specifier: fb.specifier, version: rebaseLockVersion(fb.version, lockFileDir, lockFileDir, rebaseCtx) }]);
      mainInitialKeys.push(fb.key);
    }
  }

  const workspacePackages: string[] = [];
  const keptSecondaryImporters = new Map<string, Record<string, unknown>>();
  const keptGraphKeys = walkDependencyGraph(graphCtx, mainInitialQueue, false, mainInitialKeys, (entry, fromDir, targetDir, targetKey, targetImp) => {
    const rebasedImpPath = rebaseRelativePath(entry.version.slice('link:'.length), fromDir, rebaseCtx);
    if (entry.specifier.startsWith('workspace:')) workspacePackages.push(rebasedImpPath);
    if (targetImp && targetDir !== pkgDir && !keptSecondaryImporters.has(targetKey)) {
      keptSecondaryImporters.set(rebasedImpPath, rebaseImporterRecord(targetImp, targetDir, lockFileDir, majorVersion, rebaseCtx));
    }
  });

  const resolvePkgKey = (k: string) => isRecord(packages[k]) ? k : (isRecord(packages[stripPeerSuffix(k)]) ? stripPeerSuffix(k) : undefined);
  const prunedLockfile: Record<string, unknown> = {};
  for (const key of PRESERVED_LOCKFILE_KEYS) {
    const val = parsedLock[key];
    if (val === undefined) continue;
    if (key === 'patchedDependencies' && isRecord(val)) {
      const patches: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val)) {
        if (isRecord(v) && typeof v.path === 'string') patches[k] = { ...cloneRecord(v), path: rebaseRelativePath(v.path, lockFileDir, rebaseCtx) };
        else patches[k] = typeof v === 'string' ? rebaseRelativePath(v, lockFileDir, rebaseCtx) : v;
      }
      prunedLockfile[key] = patches;
    } else if (key === 'time' && isRecord(val)) {
      const timeOut: Record<string, unknown> = {};
      for (const keptKey of keptGraphKeys) {
        const pk = majorVersion >= 9 ? (resolvePkgKey(keptKey) ?? keptKey) : keptKey;
        const tsVal = val[pk] ?? val[keptKey];
        if (tsVal !== undefined) timeOut[rebaseFilePackageKey(pk, lockFileDir, rebaseCtx)] = tsVal;
      }
      if (Object.keys(timeOut).length > 0) prunedLockfile[key] = timeOut;
    } else {
      prunedLockfile[key] = isRecord(val) ? cloneRecord(val) : val;
    }
  }

  const rootDepsObj: Record<string, unknown> = {};
  const rootSpecsObj: Record<string, string> = {};
  for (const [depName, entry] of rootEntries) {
    rootSpecsObj[depName] = entry.specifier;
    rootDepsObj[depName] = majorVersion <= 5 ? entry.version : entry;
  }

  if (sourceInfo.hasImportersMap || keptSecondaryImporters.size > 0) {
    const rootImp: Record<string, unknown> = {
      ...(majorVersion <= 5 && Object.keys(rootSpecsObj).length > 0 ? { specifiers: rootSpecsObj } : {}),
      ...(Object.keys(rootDepsObj).length > 0 ? { dependencies: rootDepsObj } : {}),
    };
    prunedLockfile.importers = { '.': rootImp, ...Object.fromEntries(keptSecondaryImporters) };
  } else {
    if (majorVersion <= 5 && Object.keys(rootSpecsObj).length > 0) prunedLockfile.specifiers = rootSpecsObj;
    if (Object.keys(rootDepsObj).length > 0) prunedLockfile.dependencies = rootDepsObj;
  }

  const prunedPackages: Record<string, unknown> = {};
  const prunedSnapshots: Record<string, unknown> = {};
  for (const keptKey of keptGraphKeys) {
    const pkgKey = majorVersion >= 9 ? resolvePkgKey(keptKey) : (isRecord(packages[keptKey]) ? keptKey : undefined);
    if (pkgKey && isRecord(packages[pkgKey])) {
      const rebasedPkgKey = rebaseFilePackageKey(pkgKey, lockFileDir, rebaseCtx);
      prunedPackages[rebasedPkgKey] ??= cloneAndRebaseEntry(packages[pkgKey] as Record<string, unknown>, lockFileDir, rebaseCtx, true);
    }
    if (majorVersion >= 9 && isRecord(snapshots[keptKey])) {
      prunedSnapshots[rebaseFilePackageKey(keptKey, lockFileDir, rebaseCtx)] = cloneAndRebaseEntry(
        snapshots[keptKey] as Record<string, unknown>, lockFileDir, rebaseCtx, false,
      );
    }
  }
  if (Object.keys(prunedPackages).length > 0 || Object.keys(packages).length > 0) prunedLockfile.packages = prunedPackages;
  if (majorVersion >= 9 && (Object.keys(prunedSnapshots).length > 0 || Object.keys(snapshots).length > 0)) {
    prunedLockfile.snapshots = prunedSnapshots;
  }

  return {
    lockfile: prunedLockfile,
    workspacePackages,
    hasSecondaryImporters: keptSecondaryImporters.size > 0,
    lockfileMajorVersion: majorVersion,
    usedAncestorFallback: sourceInfo.usedAncestorFallback,
  };
}
