import type { SpawnSyncOptions } from 'child_process';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { Runtime } from '../../aws-lambda';
import { UnscopedValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

export interface CallSite {
  getThis(): any;
  getTypeName(): string;
  getFunctionName(): string;
  getMethodName(): string;
  getFileName(): string;
  getLineNumber(): number;
  getColumnNumber(): number;
  getFunction(): Function;
  getEvalOrigin(): string;
  isNative(): boolean;
  isToplevel(): boolean;
  isEval(): boolean;
  isConstructor(): boolean;
}

/**
 * Get callsites from the V8 stack trace API
 *
 * https://github.com/sindresorhus/callsites
 */
export function callsites(): CallSite[] {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const _prepareStackTrace = Error.prepareStackTrace;
  Error.prepareStackTrace = (_, stack) => stack;
  const stack = new Error().stack?.slice(1);
  Error.prepareStackTrace = _prepareStackTrace;
  return stack as unknown as CallSite[];
}

/**
 * Find a file by walking up parent directories
 */
export function findUp(name: string, directory: string = process.cwd()): string | undefined {
  return findUpMultiple([name], directory)[0];
}

/**
 * Find the lowest of multiple files by walking up parent directories. If
 * multiple files exist at the same level, they will all be returned.
 */
export function findUpMultiple(names: string[], directory: string = process.cwd()): string[] {
  const absoluteDirectory = path.resolve(directory);

  const files = [];
  for (const name of names) {
    const file = path.join(directory, name);
    if (fs.existsSync(file)) {
      files.push(file);
    }
  }

  if (files.length > 0) {
    return files;
  }

  const { root } = path.parse(absoluteDirectory);
  if (absoluteDirectory === root) {
    return [];
  }

  return findUpMultiple(names, path.dirname(absoluteDirectory));
}

/**
 * Spawn sync with error handling
 */
export function exec(cmd: string, args: string[], options?: SpawnSyncOptions) {
  const proc = spawnSync(cmd, args, options);

  if (proc.error) {
    throw proc.error;
  }

  if (proc.status !== 0) {
    if (proc.stdout || proc.stderr) {
      throw new UnscopedValidationError(lit`ProcessExitedWithNonZeroStatus`, `[Status ${proc.status}] stdout: ${proc.stdout?.toString().trim()}\n\n\nstderr: ${proc.stderr?.toString().trim()}`);
    }
    throw new UnscopedValidationError(lit`CommandExitedWithNonZeroStatus`, `${cmd} ${args.join(' ')} ${options?.cwd ? `run in directory ${options.cwd}` : ''} exited with status ${proc.status}`);
  }

  return proc;
}

/**
 * Module details including version and resolved binary path
 */
export interface ModuleDetails {
  readonly version: string;
  readonly binPath?: string;
}

/**
 * Returns module details (version and resolved binary path) by requiring its package.json file
 */
export function tryGetModuleDetailsFromRequire(mod: string): ModuleDetails | undefined {
  try {
    const pkgPath = require.resolve(`${mod}/package.json`);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkgJson = require(pkgPath);
    const version = pkgJson.version;
    if (!version) {
      return undefined;
    }

    let binPath: string | undefined;
    const bin = pkgJson.bin;
    const pkgDir = path.dirname(pkgPath);
    if (typeof bin === 'string') {
      const candidate = path.resolve(pkgDir, bin);
      if (fs.existsSync(candidate)) {
        binPath = candidate;
      }
    } else if (typeof bin === 'object' && bin !== null) {
      const binKey = mod === 'typescript' ? 'tsc' : mod;
      const binRel = bin[binKey] ?? Object.values(bin)[0];
      if (typeof binRel === 'string') {
        const candidate = path.resolve(pkgDir, binRel);
        if (fs.existsSync(candidate)) {
          binPath = candidate;
        }
      }
    }

    return { version, binPath };
  } catch (err) {
    return undefined;
  }
}

/**
 * Returns true when the file at `filePath` is a native executable (ELF, Mach-O
 * or PE), rather than a JavaScript or shell script. esbuild's install script
 * replaces the JS shim in `bin/esbuild` with a native executable on macOS and
 * Linux for npm/pnpm installs, so such a path must not be spawned through node.
 */
export function isNativeBinary(filePath: string): boolean {
  let fileDescriptor: number | undefined;
  try {
    fileDescriptor = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(20);
    const bytesRead = fs.readSync(fileDescriptor, header, 0, header.length, 0);
    if (bytesRead < 4) {
      return false;
    }

    const isElf = header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46;
    const isMachO = (header[0] === 0xfe && header[1] === 0xed && header[2] === 0xfa && (header[3] === 0xce || header[3] === 0xcf))
      || (header[0] === 0xcf && header[1] === 0xfa && header[2] === 0xed && header[3] === 0xfe);
    const isPe = header[0] === 0x4d && header[1] === 0x5a;

    return isElf || isMachO || isPe;
  } catch {
    return false;
  } finally {
    if (fileDescriptor !== undefined) {
      fs.closeSync(fileDescriptor);
    }
  }
}

/**
 * Whether the given TypeScript version needs `--ignoreConfig` to compile
 * files passed on the command line while a `tsconfig.json` is present.
 *
 * TypeScript 6 introduced error TS5112 for this situation, while older
 * versions reject `--ignoreConfig` as an unknown option.
 *
 * Accepts both a plain version (`6.0.3`) and the output of `tsc --version` (`Version 6.0.3`).
 */
export function tscRequiresIgnoreConfig(version: string): boolean {
  const match = version.match(/(\d+)\.\d+/);
  return match !== null && parseInt(match[1], 10) >= 6;
}

/**
 * Returns a module version by requiring its package.json file
 */
export function tryGetModuleVersionFromRequire(mod: string): string | undefined {
  return tryGetModuleDetailsFromRequire(mod)?.version;
}

/**
 * Gets module version from package.json content
 */
export function tryGetModuleVersionFromPkg(mod: string, pkgJson: { [key: string]: any }, pkgPath: string): string | undefined {
  const dependencies = {
    ...pkgJson.dependencies ?? {},
    ...pkgJson.devDependencies ?? {},
    ...pkgJson.peerDependencies ?? {},
  };

  if (!dependencies[mod]) {
    return undefined;
  }

  // If it's a "file:" version, make it absolute
  const fileMatch = dependencies[mod].match(/file:(.+)/);
  if (fileMatch && !path.isAbsolute(fileMatch[1])) {
    const absoluteFilePath = path.join(path.dirname(pkgPath), fileMatch[1]);
    return `file:${absoluteFilePath}`;
  }

  return dependencies[mod];
}

/**
 * Extract versions for a list of modules.
 *
 * First lookup the version in the package.json and then fallback to requiring
 * the module's package.json. The fallback is needed for transitive dependencies.
 */
export function extractDependencies(pkgPath: string, modules: string[]): { [key: string]: string } {
  const dependencies: { [key: string]: string } = {};

  // Use require for cache
  const pkgJson = require(pkgPath); // eslint-disable-line @typescript-eslint/no-require-imports

  for (const mod of modules) {
    const version = tryGetModuleVersionFromPkg(mod, pkgJson, pkgPath)
      ?? tryGetModuleVersionFromRequire(mod);
    if (!version) {
      throw new UnscopedValidationError(lit`CannotExtractModuleVersion`, `Cannot extract version for module '${mod}'. Check that it's referenced in your package.json or installed.`);
    }
    dependencies[mod] = version;
  }

  return dependencies;
}

export function getTsconfigCompilerOptions(tsconfigPath: string): string {
  const compilerOptions = extractTsConfig(tsconfigPath);
  const excludedCompilerOptions = [
    'composite',
    'charset',
    'noEmit',
    'tsBuildInfoFile',
  ];

  const options: Record<string, any> = {
    ...compilerOptions,
    // Overrides
    incremental: false,
    // Intentionally Setting rootDir and outDir, so that the compiled js file always end up next to .ts file.
    rootDir: './',
    outDir: './',
  };

  let compilerOptionsString = '';
  Object.keys(options).sort().forEach((key: string) => {
    if (excludedCompilerOptions.includes(key)) {
      return;
    }

    const value = options[key];
    const option = '--' + key;
    const type = typeof value;

    if (type === 'boolean') {
      if (value) {
        compilerOptionsString += option + ' ';
      } else {
        compilerOptionsString += option + ' false ';
      }
    } else if (type === 'string') {
      compilerOptionsString += option + ' ' + value + ' ';
    } else if (type === 'object') {
      if (Array.isArray(value)) {
        compilerOptionsString += option + ' ' + value.join(',') + ' ';
      }
    } else {
      throw new UnscopedValidationError(lit`UnsupportedCompilerOption`, `Missing support for compilerOption: [${key}]: { ${type}, ${value}} \n`);
    }
  });

  return compilerOptionsString.trim();
}

/**
 * Returns tsconfig compiler options as an array of CLI arguments for direct spawn.
 */
export function getTsconfigCompilerOptionsArray(tsconfigPath: string): string[] {
  const compilerOptions = extractTsConfig(tsconfigPath);
  const excludedCompilerOptions = [
    'composite',
    'charset',
    'noEmit',
    'tsBuildInfoFile',
  ];

  const options: Record<string, any> = {
    ...compilerOptions,
    incremental: false,
    rootDir: './',
    outDir: './',
  };

  const args: string[] = [];
  Object.keys(options).sort().forEach((key: string) => {
    if (excludedCompilerOptions.includes(key)) {
      return;
    }

    const value = options[key];
    const option = '--' + key;
    const type = typeof value;

    if (type === 'boolean') {
      args.push(option);
      if (!value) {
        args.push('false');
      }
    } else if (type === 'string') {
      args.push(option, value);
    } else if (type === 'object') {
      if (Array.isArray(value)) {
        args.push(option, value.join(','));
      }
    } else {
      throw new UnscopedValidationError(lit`UnsupportedCompilerOption`, `Missing support for compilerOption: [${key}]: { ${type}, ${value}} \n`);
    }
  });

  return args;
}

function extractTsConfig(tsconfigPath: string, previousCompilerOptions?: Record<string, any>): Record<string, any> | undefined {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { extends: extendedConfig, compilerOptions } = require(tsconfigPath);
  const updatedCompilerOptions = {
    ...compilerOptions,
    ...(previousCompilerOptions ?? {}),
  };
  if (extendedConfig) {
    return extractTsConfig(
      path.resolve(tsconfigPath.replace(/[^\/]+$/, ''), extendedConfig),
      updatedCompilerOptions,
    );
  }
  return updatedCompilerOptions;
}

/**
 * Detect if a given Node.js runtime uses SDKv2
 */
export function isSdkV2Runtime(runtime: Runtime): boolean {
  const sdkV2RuntimeList = [
    Runtime.NODEJS,
    Runtime.NODEJS_4_3,
    Runtime.NODEJS_6_10,
    Runtime.NODEJS_8_10,
    Runtime.NODEJS_10_X,
    Runtime.NODEJS_12_X,
    Runtime.NODEJS_14_X,
    Runtime.NODEJS_16_X,
  ];

  return sdkV2RuntimeList.some((r) => {return r.family === runtime.family && r.name === runtime.name;});
}
