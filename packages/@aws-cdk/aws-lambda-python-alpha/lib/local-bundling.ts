import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileSystem, IgnoreStrategy, SymlinkFollowMode, UnscopedValidationError } from 'aws-cdk-lib';
import type { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import type * as cdk from 'aws-cdk-lib/core';
import { lit, profileSpan } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Packaging } from './packaging';
import { DependenciesFile } from './packaging';
import { resolvePlatformTags, runtimeToAbiTag, runtimeToPythonVersion } from './platform';
import type { ICommandHooks } from './types';
import { runCommand } from './util';

const PYTHON_CANDIDATES = ['python3', 'python'] as const;

let cachedPython: string | undefined;

export interface LocalBundlingProps {
  readonly entry: string;
  readonly runtime: Runtime;
  readonly architecture: Architecture;
  readonly packaging: Packaging;
  readonly excludes: string[];
  readonly outputPathSuffix?: string;
  readonly platformTags?: string[];
  readonly additionalPlatformTags?: string[];
  readonly commandHooks?: ICommandHooks;
  readonly environment?: { [key: string]: string };
}

export class LocalBundling implements cdk.ILocalBundling {
  private readonly pipArgs: string[];

  constructor(private readonly props: LocalBundlingProps) {
    const pythonVersion = runtimeToPythonVersion(props.runtime);
    const abiTag = runtimeToAbiTag(props.runtime);
    const tags = resolvePlatformTags(props.runtime, props.architecture, props);
    // Check before asset staging so a previously bundled copy cannot bypass validation.
    validateSourceSymlinks(props.entry, props.excludes);
    this.pipArgs = [
      ...tags.flatMap((tag) => ['--platform', tag]),
      '--python-version', pythonVersion,
      '--only-binary=:all:',
      '--implementation', 'cp',
      '--abi', abiTag,
    ];
  }

  public toJSON() {
    // AssetStaging hashes the serialized bundler. Leave out the absolute entry
    // path and keep options that can change the staged files.
    const { packaging, excludes, outputPathSuffix } = this.props;
    return {
      packaging,
      excludes,
      outputPathSuffix,
      pipArgs: this.pipArgs,
      beforeBundlingInEntry: this.props.commandHooks ? true : undefined,
      // Invalidate staged assets that may contain exported index credentials.
      discardExportedRequirements: packaging.exportCommand ? true : undefined,
    };
  }

  public tryBundle(outputDir: string): boolean {
    using _span = profileSpan('PythonFunction#tryBundle', { telemetry: true });
    const { entry, packaging, excludes, commandHooks } = this.props;
    const osPlatform = os.platform();
    const targetDir = path.resolve(outputDir, this.props.outputPathSuffix ?? '');
    const relative = path.relative(outputDir, targetDir);
    if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
      throw new UnscopedValidationError(
        lit`OutputPathSuffixEscapesOutputDir`,
        'outputPathSuffix should not escape the local bundling output directory.',
      );
    }

    if (packaging.exportCommand && osPlatform === 'win32') {
      throw new UnscopedValidationError(
        lit`PythonLocalBundlingWindowsExportUnsupported`,
        'Local bundling on Windows does not support pipenv/poetry/uv projects. Use Docker bundling, or generate a requirements.txt manually.',
      );
    }

    const env = this.props.environment && { ...process.env, ...this.props.environment };
    const python = resolvePython(env);

    fs.mkdirSync(targetDir, { recursive: true });
    const before = commandHooks?.beforeBundling(entry, targetDir);
    if (before?.length) {
      this.runHookCommands(before, entry, osPlatform, env);
      // Hooks can create new symlinks after the initial validation.
      validateSourceSymlinks(entry, excludes);
    }
    FileSystem.copyDirectory(entry, targetDir, {
      exclude: excludes,
      follow: SymlinkFollowMode.ALWAYS,
    });

    try {
      if (packaging.exportCommand) {
        this.runShellCommand(packaging.exportCommand, targetDir, osPlatform, env);
      }

      if (packaging.dependenciesFile !== DependenciesFile.NONE) {
        runCommand(
          python,
          ['-m', 'pip', 'install', '-r', DependenciesFile.PIP, '--target', '.', ...this.pipArgs],
          { cwd: targetDir, stdio: 'pipe', env },
        );
      }

      this.runHookCommands(commandHooks?.afterBundling(entry, targetDir), targetDir, osPlatform, env);
    } finally {
      // Poetry can write configured index credentials into the exported file.
      if (packaging.exportCommand) {
        fs.rmSync(path.join(targetDir, DependenciesFile.PIP), { force: true });
      }
    }

    return true;
  }

  private runHookCommands(
    commands: string[] | undefined,
    cwd: string,
    osPlatform: NodeJS.Platform,
    env: NodeJS.ProcessEnv | undefined,
  ): void {
    if (!commands) {
      return;
    }
    const nonEmpty = commands.filter((c) => c !== '');
    if (nonEmpty.length === 0) {
      return;
    }
    this.runShellCommand(nonEmpty.join(' && '), cwd, osPlatform, env);
  }

  private runShellCommand(command: string, cwd: string, osPlatform: NodeJS.Platform, env: NodeJS.ProcessEnv | undefined): void {
    const isWindows = osPlatform === 'win32';
    runCommand(
      isWindows ? 'cmd' : 'bash',
      [isWindows ? '/c' : '-c', command],
      {
        cwd,
        stdio: 'pipe',
        env,
        windowsVerbatimArguments: isWindows,
      },
    );
  }
}

function validateSourceSymlinks(entry: string, excludes: string[]): void {
  const root = path.resolve(entry);
  const realRoot = fs.realpathSync(root);
  const ignore = IgnoreStrategy.glob(root, excludes);
  const ancestors = new Set<string>();

  visit(root, realRoot);

  function visit(directory: string, realDirectory: string): void {
    if (ancestors.has(realDirectory)) {
      return;
    }
    ancestors.add(realDirectory);
    for (const child of fs.readdirSync(realDirectory, { withFileTypes: true })) {
      const source = path.join(directory, child.name);
      if (ignore.ignores(source)) {
        continue;
      }
      const realChild = path.join(realDirectory, child.name);
      if (child.isSymbolicLink()) {
        const target = fs.realpathSync(realChild);
        const relative = path.relative(realRoot, target);
        if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
          throw new UnscopedValidationError(
            lit`PythonLocalBundlingExternalSymlink`,
            `Local bundling cannot follow symbolic link '${source}' outside the entry directory.`,
          );
        }
        if (fs.statSync(target).isDirectory()) {
          visit(source, target);
        }
      } else if (child.isDirectory()) {
        visit(source, realChild);
      }
    }
    ancestors.delete(realDirectory);
  }
}

function resolvePython(env: NodeJS.ProcessEnv | undefined): string {
  if (env === undefined && cachedPython) {
    return cachedPython;
  }
  const errors: string[] = [];
  for (const candidate of PYTHON_CANDIDATES) {
    try {
      runCommand(candidate, ['-m', 'pip', '--version'], { stdio: 'pipe', env });
      if (env === undefined) {
        cachedPython = candidate;
      }
      return candidate;
    } catch (err) {
      errors.push(`${candidate}: ${(err as Error).message}`);
    }
  }
  throw new UnscopedValidationError(
    lit`PythonLocalBundlingPythonMissing`,
    `Local bundling requires 'python3' or 'python' (with pip) on PATH. Tried both:\n${errors.join('\n')}`,
  );
}

/** @internal */
export function _resetPythonCache(): void {
  cachedPython = undefined;
}
