import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { IConstruct } from 'constructs';
import * as semver from 'semver';
import { PackageInstallation } from './package-installation';
import { LockFile, PackageManager } from './package-manager';
import { getPnpmFrozenInstallCommand, preparePnpmBundlingFiles } from './pnpm';
import type { BundlingOptions } from './types';
import { OutputFormat, SourceMapMode } from './types';
import { exec, extractDependencies, findUp, getTsconfigCompilerOptionsArray, isSdkV2Runtime, tscRequiresIgnoreConfig } from './util';
import type { Architecture, AssetCode } from '../../aws-lambda';
import { Code, Runtime } from '../../aws-lambda';
import * as cdk from '../../core';
import { AssumptionError, ValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';
import { profileFn, profileSpan } from '../../core/lib/private/perf';
import { posixShellEscape, posixShellEscapeMinimal, powershellEscape } from '../../core/lib/private/shell-escape';
import { LAMBDA_NODEJS_SDK_V3_EXCLUDE_SMITHY_PACKAGES } from '../../cx-api';

const ESBUILD_MAJOR_VERSION = '0';
const ESBUILD_DEFAULT_VERSION = '0.21';

/**
 * Returns true when `relativePath` (the output of `path.relative(projectRoot, ...)`)
 * navigates out of the project root. A canonical relative path produced by
 * `path.relative()` only starts with `..` segments when the target is outside
 * the base; a literal `..` substring anywhere else (for example in a filename
 * like `app..js`, or in a pnpm content-addressed directory such as
 * `node_modules/.pnpm/file+..+pkg+0.0.1`) does not indicate path escape.
 *
 * On Windows, `path.relative()` cannot produce a relative path when the two
 * paths are on different drives and returns the absolute target path instead
 * (for example `D:\\other` relative to `C:\\project`). An absolute result is
 * therefore also treated as an escape.
 */
function pathEscapesRoot(relativePath: string): boolean {
  return path.isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${path.sep}`);
}

/**
 * Returns true when npm reads `spec` as a local tarball file, even if it is also a valid version.
 */
function isTarballFileName(spec: string): boolean {
  // The `.` in `tar.gz` is unescaped on purpose: npm 10 accepts any character there.
  return /\.(?:tgz|tar.gz|tar)$/i.test(spec);
}

/**
 * Returns true when `spec` is an npm version, version range or dist-tag that npm resolves from the registry.
 */
function isNpmVersionSpec(spec: string): boolean {
  if (isTarballFileName(spec)) {
    return false;
  }
  return semver.validRange(spec) !== null || /^[a-zA-Z][\w.-]*$/.test(spec);
}

/**
 * Returns true when `spec` has an empty `||` alternative, which semver reads as any version, or a `+`,
 * which starts build metadata that semver drops.
 */
function hasEmptyAlternativeOrBuildMetadata(spec: string): boolean {
  return spec.includes('+') || spec.split('||').some(set => set.trim() === '');
}

/**
 * Returns the strict form of a version or range that only npm's loose parsing reads, or `undefined`
 * when loose parsing would drop a comparator or the result is not a registry version spec. `spec` must
 * have no empty alternative and no build metadata.
 */
function strictFromLooseRange(spec: string): string | undefined {
  // Loose parsing drops a comparator it cannot read, so each one must parse on its own.
  const comparators = spec.split('||').flatMap(set => set.trim().split(/\s+/));
  if (!comparators.every(comparator => semver.validRange(comparator, { loose: true }) !== null)) {
    return undefined;
  }
  const range = semver.validRange(spec, { loose: true });
  return range !== null && isNpmVersionSpec(range) ? range : undefined;
}

/**
 * Returns the esbuild version, range or dist-tag that `esbuildVersion` names, directly or as an
 * `npm:esbuild@` alias, registry tarball URL or loose version or range, or `undefined` for anything else.
 */
function normalizeEsbuildVersion(esbuildVersion: string): string | undefined {
  const tarballVersion = /^https:\/\/registry\.npmjs\.org\/esbuild\/-\/esbuild-(.+)\.tgz$/.exec(esbuildVersion)?.[1];
  if (tarballVersion !== undefined) {
    return semver.valid(tarballVersion) === tarballVersion && isNpmVersionSpec(tarballVersion) ? tarballVersion : undefined;
  }
  const spec = /^npm:esbuild@(\S.*)$/.exec(esbuildVersion)?.[1] ?? esbuildVersion;
  if (hasEmptyAlternativeOrBuildMetadata(spec)) {
    return undefined;
  }
  if (isNpmVersionSpec(spec)) {
    return spec;
  }
  // Tarball names never reach loose parsing: npm installs them from a file.
  return isTarballFileName(spec) ? undefined : strictFromLooseRange(spec);
}

/**
 * Bundling properties
 */
export interface BundlingProps extends BundlingOptions {
  /**
   * Path to lock file
   */
  readonly depsLockFilePath: string;

  /**
   * Entry file
   */
  readonly entry: string;

  /**
   * The runtime of the lambda function
   */
  readonly runtime: Runtime;

  /**
   * The system architecture of the lambda function
   */
  readonly architecture: Architecture;

  /**
   * Path to project root
   */
  readonly projectRoot: string;

  /**
   * Run compilation using `tsc` before bundling
   */
  readonly preCompilation?: boolean;

  /**
   * Which option to use to copy the source files to the docker container and output files back
   * @default - BundlingFileAccess.BIND_MOUNT
   */
  readonly bundlingFileAccess?: cdk.BundlingFileAccess;
}

/**
 * Bundling with esbuild
 */
export class Bundling implements cdk.BundlingOptions {
  /**
   * esbuild bundled Lambda asset code
   */
  public static bundle(scope: IConstruct, options: BundlingProps): AssetCode {
    return Code.fromAsset(options.projectRoot, {
      assetHash: options.assetHash,
      assetHashType: options.assetHash ? cdk.AssetHashType.CUSTOM : cdk.AssetHashType.OUTPUT,
      bundling: new Bundling(scope, options),
    });
  }

  public static clearEsbuildInstallationCache(): void {
    this.esbuildInstallation = undefined;
  }

  public static clearTscInstallationCache(): void {
    this.tscInstallation = undefined;
  }

  private static esbuildInstallation?: PackageInstallation;
  private static tscInstallation?: PackageInstallation;

  public readonly [cdk.PERF_BUNDLING_SRC_SYM] = 'NodejsFunction';

  // Core bundling options
  public readonly image: cdk.DockerImage;
  public readonly entrypoint?: string[];
  public readonly command: string[];
  public readonly volumes?: cdk.DockerVolume[];
  public readonly volumesFrom?: string[];
  public readonly environment?: { [key: string]: string };
  public readonly workingDirectory: string;
  public readonly user?: string;
  public readonly securityOpt?: string;
  public readonly network?: string;
  public readonly local?: cdk.ILocalBundling;
  public readonly bundlingFileAccess?: cdk.BundlingFileAccess;

  private readonly projectRoot: string;
  private readonly relativeEntryPath: string;
  private readonly relativeTsconfigPath?: string;
  private readonly relativeDepsLockFilePath: string;
  private readonly externals: string[];
  private readonly packageManager: PackageManager;

  constructor(scope: IConstruct, private readonly props: BundlingProps) {
    this.packageManager = PackageManager.fromLockFile(props.depsLockFilePath, props.logLevel);

    Bundling.esbuildInstallation = Bundling.esbuildInstallation ?? PackageInstallation.detect('esbuild');
    Bundling.tscInstallation = Bundling.tscInstallation ?? PackageInstallation.detect('typescript');

    this.projectRoot = props.projectRoot;
    this.relativeEntryPath = path.relative(this.projectRoot, path.resolve(props.entry));
    this.relativeDepsLockFilePath = path.relative(this.projectRoot, path.resolve(props.depsLockFilePath));

    if (pathEscapesRoot(this.relativeEntryPath)) {
      throw new ValidationError(lit`PathNotUnderRoot`, `entryPath (${props.entry}) should be under projectRoot (${this.projectRoot})`, scope);
    }

    if (pathEscapesRoot(this.relativeDepsLockFilePath)) {
      throw new ValidationError(lit`PathNotUnderRoot`, `depsLockFilePath (${props.depsLockFilePath}) should be under projectRoot (${this.projectRoot})`, scope);
    }

    if (props.tsconfig) {
      this.relativeTsconfigPath = path.relative(this.projectRoot, path.resolve(props.tsconfig));
    }

    if (props.preCompilation && !/\.tsx?$/.test(props.entry)) {
      throw new ValidationError(lit`PreCompilationTypescriptFiles`, 'preCompilation can only be used with typescript files', scope);
    }

    if (props.format === OutputFormat.ESM && !isEsmRuntime(props.runtime)) {
      throw new ValidationError(lit`ScriptModuleOutputFormatSupported`, `ECMAScript module output format is not supported by the ${props.runtime.name} runtime`, scope);
    }

    /**
     * For Lambda runtime that uses AWS SDK v3, we need to remove both `aws-sdk/*` modules
     * and `smithy/*` modules to prevent version mismatches. Hide it behind feature flag
     * to make sure no breaking change is introduced.
     *
     * Issue reference: https://github.com/aws/aws-cdk/issues/31610#issuecomment-2389983347
     */
    const sdkV3Externals = cdk.FeatureFlags.of(scope).isEnabled(LAMBDA_NODEJS_SDK_V3_EXCLUDE_SMITHY_PACKAGES) ?
      ['@aws-sdk/*', '@smithy/*'] : ['@aws-sdk/*'];
    // Modules to externalize when using a constant known version of the runtime.
    // Mark aws-sdk as external by default (available in the runtime)
    const isV2Runtime = isSdkV2Runtime(props.runtime);
    const versionedExternals = isV2Runtime ? ['aws-sdk'] : sdkV3Externals;
    // Don't automatically externalize any dependencies when using a `latest` runtime which may
    // update versions in the future.
    // Don't automatically externalize aws sdk if `bundleAwsSDK` is true so it can be
    // include in the bundle asset
    const defaultExternals = props.runtime?.isVariable || props.bundleAwsSDK ? [] : versionedExternals;

    const externals = props.externalModules ?? defaultExternals;

    // warn users if they are using a runtime that does not support sdk v2
    // and the sdk is not explicitly bundled
    if (externals.length && isV2Runtime) {
      cdk.Annotations.of(scope).addWarningV2('aws-cdk-lib/aws-lambda-nodejs:runtimeUpdateSdkV2Breakage', 'Be aware that the NodeJS runtime of Node 16 will be deprecated by Lambda on June 12, 2024. Lambda runtimes Node 18 and higher include SDKv3 and not SDKv2. Updating your Lambda runtime will require bundling the SDK, or updating all SDK calls in your handler code to use SDKv3 (which is not a trivial update). Please account for this added complexity and update as soon as possible.');
    }

    // Warn users if they are trying to rely on global versions of the SDK that aren't available in
    // their environment.
    if (isV2Runtime && externals.some((pkgName) => pkgName.startsWith('@aws-sdk/'))) {
      cdk.Annotations.of(scope).addWarningV2('@aws-cdk/aws-lambda-nodejs:sdkV3NotInRuntime', 'If you are relying on AWS SDK v3 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 18 or higher.');
    } else if (!isV2Runtime && externals.includes('aws-sdk')) {
      cdk.Annotations.of(scope).addWarningV2('@aws-cdk/aws-lambda-nodejs:sdkV2NotInRuntime', 'If you are relying on AWS SDK v2 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 16 or lower.');
    }

    // Warn users if they are using a runtime that may change and are excluding any dependencies from
    // bundling.
    if (externals.length && props.runtime?.isVariable) {
      cdk.Annotations.of(scope).addWarningV2('@aws-cdk/aws-lambda-nodejs:variableRuntimeExternals', 'When using NODEJS_LATEST the runtime version may change as new runtimes are released, this may affect the availability of packages shipped with the environment. Ensure that any external dependencies are available through layers or specify a specific runtime version.');
    }

    this.externals = [
      ...externals,
      ...props.nodeModules ?? [], // Mark the modules that we are going to install as externals also
    ];

    // Docker bundling
    const shouldBuildImage = props.forceDockerBundling || !Bundling.esbuildInstallation;

    if (shouldBuildImage && props.dockerImage) {
      // Use the user's image
      this.image = props.dockerImage;
    } else if (shouldBuildImage && !props.dockerImage) {
      // An empty or whitespace-only value uses the default.
      const requestedEsbuildVersion = props.esbuildVersion?.trim() || ESBUILD_DEFAULT_VERSION;
      const esbuildVersion = normalizeEsbuildVersion(requestedEsbuildVersion);
      if (esbuildVersion === undefined) {
        throw new ValidationError(lit`InvalidEsbuildVersion`, `esbuildVersion must be an npm version, version range or dist-tag without build metadata, such as "0.21.5", "^0.21" or "latest", got ${JSON.stringify(requestedEsbuildVersion)}; to install esbuild another way, use a custom dockerImage`, scope);
      }

      // Build our own image to run esbuild in. We do some counter trickery here: we do want to count
      // the time spent here as part of 'bundle:NodejsFunction', but by default only the RUNNING of the Docker
      // image would count as that. So we add an additional timer span just for the building of the runner image.
      using _span = profileSpan(`bundle:${this[cdk.PERF_BUNDLING_SRC_SYM]}`, { telemetry: true, skipCount: true });

      this.image = cdk.DockerImage.fromBuild(path.join(__dirname, 'docker'), {
        buildArgs: {
          ...props.buildArgs ?? {},
          // If runtime isn't passed use regional default, lowest common denominator is node18
          IMAGE: props.runtime.bundlingImage.image,
          ESBUILD_VERSION: esbuildVersion,
        },
        platform: props.architecture.dockerPlatform,
        network: props.network,
      });
    } else {
      // We won't use a Docker image, but this field must have a value.
      this.image = cdk.DockerImage.fromRegistry('dummy');
    }

    const bundlingCommand = this.createBundlingCommand(scope, {
      inputDir: cdk.AssetStaging.BUNDLING_INPUT_DIR,
      outputDir: cdk.AssetStaging.BUNDLING_OUTPUT_DIR,
      esbuildRunner: 'esbuild', // esbuild is installed globally in the docker image
      tscRunner: 'tsc', // tsc is installed globally in the docker image
      osPlatform: 'linux', // linux docker image
    });
    this.command = props.command ?? ['bash', '-c', bundlingCommand];
    this.environment = props.environment;
    // Bundling sets the working directory to cdk.AssetStaging.BUNDLING_INPUT_DIR
    // and we want to force npx to use the globally installed esbuild.
    this.workingDirectory = props.workingDirectory ?? '/';
    this.entrypoint = props.entrypoint;
    this.volumes = props.volumes;
    this.volumesFrom = props.volumesFrom;
    this.user = props.user;
    this.securityOpt = props.securityOpt;
    this.network = props.network;
    this.bundlingFileAccess = props.bundlingFileAccess;

    // Local bundling
    if (!props.forceDockerBundling) { // only if Docker is not forced
      this.local = this.getLocalBundlingProvider(scope);
    }
  }

  /**
   * Builds the raw esbuild CLI arguments as an array of strings.
   * No shell quoting — callers apply their own formatting.
   */
  private buildEsbuildArgs(
    scope: IConstruct,
    inputDir: string,
    outputDir: string,
    pathJoin: (...parts: string[]) => string,
  ): string[] {
    if (this.props.sourceMap === false && this.props.sourceMapMode) {
      throw new ValidationError(lit`SourceMapModeCannotSource`, 'sourceMapMode cannot be used when sourceMap is false', scope);
    }

    const sourceMapEnabled = this.props.sourceMapMode ?? this.props.sourceMap;
    const sourceMapMode = this.props.sourceMapMode ?? SourceMapMode.DEFAULT;
    const sourceMapValue = sourceMapMode === SourceMapMode.DEFAULT ? '' : `=${this.props.sourceMapMode}`;
    const sourcesContent = this.props.sourcesContent ?? true;
    const outFile = this.props.format === OutputFormat.ESM ? 'index.mjs' : 'index.js';

    return [
      `--target=${this.props.target ?? toTarget(scope, this.props.runtime)}`,
      '--platform=node',
      ...this.props.format ? [`--format=${this.props.format}`] : [],
      `--outfile=${pathJoin(outputDir, outFile)}`,
      ...this.props.minify ? ['--minify'] : [],
      ...sourceMapEnabled ? [`--sourcemap${sourceMapValue}`] : [],
      ...sourcesContent ? [] : [`--sources-content=${sourcesContent}`],
      ...this.externals.map(external => `--external:${external}`),
      ...Object.entries(this.props.loader ?? {}).map(([ext, name]) => `--loader:${ext}=${name}`),
      ...Object.entries(this.props.define ?? {}).map(([key, value]) => `--define:${key}=${value}`),
      ...this.props.logLevel ? [`--log-level=${this.props.logLevel}`] : [],
      ...this.props.keepNames ? ['--keep-names'] : [],
      ...this.relativeTsconfigPath ? [`--tsconfig=${pathJoin(inputDir, this.relativeTsconfigPath)}`] : [],
      ...this.props.metafile ? [`--metafile=${pathJoin(outputDir, 'index.meta.json')}`] : [],
      ...this.props.banner ? [`--banner:js=${this.props.banner}`] : [],
      ...this.props.footer ? [`--footer:js=${this.props.footer}`] : [],
      ...this.props.mainFields ? [`--main-fields=${this.props.mainFields.join(',')}`] : [],
      ...this.props.inject ? this.props.inject.map(i => `--inject:${i}`) : [],
    ];
  }

  private createBundlingCommand(scope: IConstruct, options: BundlingCommandOptions): string {
    const pathJoin = osPathJoin(options.osPlatform);
    const osCommand = new OsCommand(options.osPlatform);
    const tscRunner = options.tscRunner;

    const steps = this.createBundlingSteps(scope, {
      inputDir: options.inputDir,
      outputDir: options.outputDir,
      pathJoin,
      esbuildRunner: [options.esbuildRunner],
      createTscStep: tscRunner ? (args) => dockerTscStep(tscRunner, args) : undefined,
      createFileOps: (deps) => this.dockerFileOps(osCommand, pathJoin, options, deps),
    });

    return stepsToPosixShellCommand(steps);
  }

  /**
   * Produces shell-command steps for file operations in Docker bundling.
   */
  private dockerFileOps(
    osCommand: OsCommand,
    pathJoin: (...parts: string[]) => string,
    options: BundlingCommandOptions,
    deps: NodeModuleDeps,
  ): BundlingStep[] {
    const lockFilePath = pathJoin(options.inputDir, this.relativeDepsLockFilePath ?? this.packageManager.lockFile);
    const isPnpm = this.packageManager.lockFile === LockFile.PNPM;
    const isBun = this.packageManager.lockFile === LockFile.BUN_LOCK || this.packageManager.lockFile === LockFile.BUN;
    const preparedPnpm = isPnpm && deps.pkgPath
      ? preparePnpmBundlingFiles({
        lockFilePath: path.join(this.projectRoot, this.relativeDepsLockFilePath ?? this.packageManager.lockFile),
        pkgPath: deps.pkgPath,
        dependencies: deps.dependencies,
        projectRoot: this.projectRoot,
        outputDir: options.outputDir,
        containerInputDir: options.inputDir,
      })
      : undefined;
    // Built-in Docker bundling image installs pnpm 7, which rejects lockfileVersion >= 6 under --frozen-lockfile.
    const usesBundledDockerImage = !this.props.dockerImage;
    const canFreezeDocker = Boolean(
      preparedPnpm &&
      preparedPnpm.freezeLockfile &&
      (!usesBundledDockerImage || preparedPnpm.lockfileMajorVersion <= 5),
    );
    const installCommand = preparedPnpm && canFreezeDocker
      ? getPnpmFrozenInstallCommand(this.packageManager.installCommand, preparedPnpm.hasSecondaryImporters)
      : this.packageManager.installCommand;

    return [{
      type: 'shell',
      commands: [chain([
        isPnpm ? osCommand.write(pathJoin(options.outputDir, 'pnpm-workspace.yaml'), preparedPnpm ? preparedPnpm.workspaceYaml : '') : '',
        osCommand.writeJson(pathJoin(options.outputDir, 'package.json'), preparedPnpm ? preparedPnpm.packageJson : { dependencies: deps.dependencies }),
        preparedPnpm
          ? osCommand.write(pathJoin(options.outputDir, this.packageManager.lockFile), preparedPnpm.lockFileYaml)
          : osCommand.copy(lockFilePath, pathJoin(options.outputDir, this.packageManager.lockFile)),
        osCommand.changeDirectory(options.outputDir),
        installCommand.map(posixShellEscapeMinimal).join(' '),
        isPnpm ? osCommand.remove(pathJoin(options.outputDir, 'node_modules', '.modules.yaml'), true) : '',
        isBun ? osCommand.removeDir(pathJoin(options.outputDir, 'node_modules', '.cache')) : '',
      ])],
    }];
  }

  /**
   * Produces callback+spawn steps for file operations in local bundling.
   */
  private localFileOps(outputDir: string, deps: NodeModuleDeps): BundlingStep[] {
    const lockFilePath = path.join(this.projectRoot, this.relativeDepsLockFilePath ?? this.packageManager.lockFile);
    const isPnpm = this.packageManager.lockFile === LockFile.PNPM;
    const isBun = this.packageManager.lockFile === LockFile.BUN_LOCK || this.packageManager.lockFile === LockFile.BUN;
    const preparedPnpm = isPnpm && deps.pkgPath
      ? preparePnpmBundlingFiles({
        lockFilePath,
        pkgPath: deps.pkgPath,
        dependencies: deps.dependencies,
        projectRoot: this.projectRoot,
        outputDir,
      })
      : undefined;
    const installCommand = preparedPnpm && preparedPnpm.freezeLockfile
      ? getPnpmFrozenInstallCommand(this.packageManager.installCommand, preparedPnpm.hasSecondaryImporters)
      : [...this.packageManager.installCommand];

    const steps: BundlingStep[] = [];

    steps.push({
      type: 'callback',
      operation: () => {
        if (preparedPnpm) {
          fs.writeFileSync(path.join(outputDir, 'pnpm-workspace.yaml'), preparedPnpm.workspaceYaml);
          fs.writeFileSync(path.join(outputDir, 'package.json'), JSON.stringify(preparedPnpm.packageJson));
          fs.writeFileSync(path.join(outputDir, this.packageManager.lockFile), preparedPnpm.lockFileYaml);
        } else {
          if (isPnpm) {
            fs.writeFileSync(path.join(outputDir, 'pnpm-workspace.yaml'), '');
          }
          fs.writeFileSync(path.join(outputDir, 'package.json'), JSON.stringify({ dependencies: deps.dependencies }));
          fs.copyFileSync(lockFilePath, path.join(outputDir, this.packageManager.lockFile));
        }
      },
    });

    steps.push({ type: 'spawn', command: installCommand, cwd: outputDir });

    if (isPnpm) {
      steps.push({
        type: 'callback',
        operation: () => {
          const modulesYaml = path.join(outputDir, 'node_modules', '.modules.yaml');
          if (fs.existsSync(modulesYaml)) {
            fs.rmSync(modulesYaml, { force: true });
          }
        },
      });
    }
    if (isBun) {
      steps.push({
        type: 'callback',
        operation: () => {
          const cacheDir = path.join(outputDir, 'node_modules', '.cache');
          if (fs.existsSync(cacheDir)) {
            fs.rmSync(cacheDir, { recursive: true, force: true });
          }
        },
      });
    }

    return steps;
  }

  private getLocalBundlingProvider(scope: IConstruct): cdk.ILocalBundling {
    const cwd = this.projectRoot;

    return {
      tryBundle: (outputDir: string) => {
        if (!Bundling.esbuildInstallation) {
          process.stderr.write('esbuild cannot run locally. Switching to Docker bundling.\n');
          return false;
        }

        if (!Bundling.esbuildInstallation.version.startsWith(`${ESBUILD_MAJOR_VERSION}.`)) {
          throw new ValidationError(lit`ExpectedEsbuildVersion`, `Expected esbuild version ${ESBUILD_MAJOR_VERSION}.x but got ${Bundling.esbuildInstallation.version}`, scope);
        }

        const esbuild = Bundling.esbuildInstallation!;
        const tsc = Bundling.tscInstallation;

        const steps = this.createBundlingSteps(scope, {
          inputDir: cwd,
          outputDir,
          pathJoin: (...args: string[]) => path.join(...args),
          esbuildRunner: esbuild.isWorkspacePackage ? this.packageManager.runBinCommand('esbuild') : ['esbuild'],
          createTscStep: tsc && ((args) => {
            const tscRunner = tsc.isWorkspacePackage ? this.packageManager.runBinCommand('tsc') : ['tsc'];
            const ignoreConfig = tscRequiresIgnoreConfig(tsc.version) ? ['--ignoreConfig'] : [];
            return { type: 'spawn', command: [...tscRunner, ...args, ...ignoreConfig] };
          }),
          createFileOps: (deps) => this.localFileOps(outputDir, deps),
        });

        this.executeBundlingSteps(scope, steps);

        return true;
      },
    };
  }

  /**
   * Creates the sequence of bundling steps.
   *
   * This is the single source of truth for the bundling pipeline, used by both
   * Docker bundling (rendered to a shell command) and local bundling (executed directly).
   */
  private createBundlingSteps(
    scope: IConstruct,
    options: StepBuilderOptions,
  ): BundlingStep[] {
    const steps: BundlingStep[] = [];

    let entryPath = options.pathJoin(options.inputDir, this.relativeEntryPath);

    // 1. Before bundling hooks
    const beforeBundling = this.props.commandHooks?.beforeBundling(options.inputDir, options.outputDir) ?? [];
    if (beforeBundling.length) {
      steps.push({ type: 'shell', commands: beforeBundling });
    }

    // 2. Pre-compilation with tsc
    if (this.props.preCompilation) {
      const tsconfig = this.props.tsconfig ?? findUp('tsconfig.json', path.dirname(this.props.entry));
      if (!tsconfig) {
        throw new ValidationError(lit`CannotFindTsconfigJsonPre`, 'Cannot find a `tsconfig.json` but `preCompilation` is set to `true`, please specify it via `tsconfig`', scope);
      }
      const compilerOptionsArray = getTsconfigCompilerOptionsArray(tsconfig);
      if (options.createTscStep) {
        steps.push(options.createTscStep([entryPath, ...compilerOptionsArray]));
      }
      entryPath = entryPath.replace(/\.ts(x?)$/, '.js$1');
    }

    // 3. Esbuild
    const esbuildArgs: string[] = [
      ...this.buildEsbuildArgs(scope, options.inputDir, options.outputDir, options.pathJoin),
      ...this.props.esbuildArgs ? toCliArgsArray(this.props.esbuildArgs) : [],
    ];
    steps.push({
      type: 'spawn',
      command: [...options.esbuildRunner, '--bundle', entryPath, ...esbuildArgs],
      counter: esbuildCounter(options.esbuildRunner),
    });

    // 4-5. Node modules installation
    if (this.props.nodeModules) {
      const pkgPath = findUp('package.json', path.dirname(this.props.entry));
      if (!pkgPath) {
        throw new ValidationError(lit`CannotFindPackageJsonProject`, 'Cannot find a `package.json` in this project. Using `nodeModules` requires a `package.json`.', scope);
      }

      // Before install hooks
      const beforeInstall = this.props.commandHooks?.beforeInstall(options.inputDir, options.outputDir) ?? [];
      if (beforeInstall.length) {
        steps.push({ type: 'shell', commands: beforeInstall });
      }

      const dependencies = extractDependencies(pkgPath, this.props.nodeModules);
      steps.push(...options.createFileOps({ dependencies, pkgPath }));
    }

    // 6. After bundling hooks
    const afterBundling = this.props.commandHooks?.afterBundling(options.inputDir, options.outputDir) ?? [];
    if (afterBundling.length) {
      steps.push({ type: 'shell', commands: afterBundling });
    }

    return steps;
  }

  @profileFn('NodejsFunction#tryBundle', { telemetry: true })
  private executeBundlingSteps(scope: IConstruct, steps: BundlingStep[]) {
    const cwd = this.projectRoot;
    const osPlatform = os.platform();
    const isWindows = osPlatform === 'win32';
    const environment = this.props.environment ?? {};

    const execOptions = {
      env: { ...process.env, ...environment },
      stdio: [
        'ignore', // ignore stdio
        process.stderr, // redirect stdout to stderr
        'inherit', // inherit stderr
      ] as ['ignore', NodeJS.WriteStream, 'inherit'],
      cwd,
    };

    for (const step of steps) {
      switch (step.type) {
        case 'shell':
          for (const cmd of step.commands) {
            if (isWindows) {
              exec(process.env.COMSPEC ?? 'cmd', ['/c', cmd], {
                ...execOptions,
                windowsVerbatimArguments: true,
              });
            } else {
              exec('bash', ['-c', cmd], execOptions);
            }
          }
          break;
        case 'spawn': {
          using _span = step.counter ? profileSpan(step.counter, { telemetry: true }) : undefined;

          // On Windows, spawnSync fails with EINVAL when invoking .cmd shims
          // (e.g. npx.cmd, npx.bat) directly. We need to route through a shell.
          // Powershell.exe instead of cmd.exe because the quoting rules are saner.
          // See https://github.com/aws/aws-cdk/issues/37387
          if (isWindows) {
            exec('powershell.exe', ['-NoProfile', '-Command', powershellCommandLine(step.command)], {
              ...execOptions,
              cwd: step.cwd ?? cwd,
            });
          } else {
            exec(step.command[0], step.command.slice(1), {
              ...execOptions,
              cwd: step.cwd ?? cwd,
            });
          }
          break;
        }
        case 'callback':
          try {
            step.operation();
          } catch (err) {
            throw new ValidationError(lit`LocalBundlingFileOperationFailed`, `Local bundling file operation failed: ${err instanceof Error ? err.message : String(err)}`, scope);
          }
          break;
      }
    }
  }
}

/**
 * A single step in the local bundling process.
 */
type BundlingStep =
  | { type: 'shell'; commands: string[] }
  | {
    type: 'spawn';
    command: string[];
    cwd?: string;
    /** Telemetry counter for the time this step takes when it runs locally */
    counter?: string;
  }
  | { type: 'callback'; operation: () => void };

/**
 * The telemetry counter for running esbuild, named after the program that starts it
 *
 * Separates running the esbuild binary directly from running it through a package manager.
 */
function esbuildCounter(esbuildRunner: string[]): string {
  const program = esbuildRunner[0].replace(/\.cmd$/, '');
  const known = ['esbuild', 'npx', 'yarn', 'pnpm', 'bun'];
  return `NodejsFunction#esbuild:${known.includes(program) ? program : 'other'}`;
}

interface BundlingCommandOptions {
  readonly inputDir: string;
  readonly outputDir: string;
  readonly esbuildRunner: string;
  readonly tscRunner?: string;
  readonly osPlatform: NodeJS.Platform;
}

/**
 * Dependencies extracted for nodeModules installation.
 */
interface NodeModuleDeps {
  readonly dependencies: { [key: string]: string };
  readonly pkgPath?: string;
}

/**
 * Options for the unified step builder.
 */
interface StepBuilderOptions {
  /** The input directory (project root for local, /asset-input for Docker) */
  readonly inputDir: string;
  /** The output directory */
  readonly outputDir: string;
  /** Platform-aware path join */
  readonly pathJoin: (...parts: string[]) => string;
  /** The esbuild command as an argv array */
  readonly esbuildRunner: string[];
  /**
   * Produces the tsc pre-compilation step for the given tsc arguments
   * (differs between local and Docker), or undefined if tsc is not available
   */
  readonly createTscStep?: (args: string[]) => BundlingStep;
  /** Produces steps for nodeModules file operations (differs between local and Docker) */
  readonly createFileOps: (deps: NodeModuleDeps) => BundlingStep[];
}

/**
 * Produces the tsc pre-compilation step for Docker bundling.
 *
 * The TypeScript version in the image is only known when the command runs
 * (the default image installs the latest release, and users can supply their own image),
 * so `--ignoreConfig` is added by the shell when `tsc --version` reports 6 or later.
 * See `tscRequiresIgnoreConfig()` for why the flag is version dependent.
 */
function dockerTscStep(tscRunner: string, args: string[]): BundlingStep {
  const tsc = posixShellEscape(tscRunner);
  const ignoreConfig = `$(TSC_VERSION=$(${tsc} --version); TSC_VERSION=\${TSC_VERSION##* }; [ "\${TSC_VERSION%%.*}" -ge 6 ] 2>/dev/null && echo --ignoreConfig)`;
  return { type: 'shell', commands: [`${preparePosixShellCommand([tscRunner, ...args])} ${ignoreConfig}`] };
}

/**
 * Renders an array of BundlingSteps into a single shell command string for Docker execution.
 * `spawn` steps are converted to shell commands via posixShellEscape.
 * `shell` steps are included as-is.
 * `callback` steps are not supported (they should not appear in Docker steps).
 */
function stepsToPosixShellCommand(steps: BundlingStep[]): string {
  const commands: string[] = [];
  for (const step of steps) {
    switch (step.type) {
      case 'shell':
        commands.push(...step.commands);
        break;
      case 'spawn':
        commands.push(preparePosixShellCommand(step.command));
        break;
      case 'callback':
        throw new AssumptionError(lit`CallbackNotRenderable`, 'callback steps cannot be rendered to a shell command');
    }
  }
  return chain(commands);
}

/**
 * OS agnostic command
 */
class OsCommand {
  constructor(private readonly osPlatform: NodeJS.Platform) { }

  public write(filePath: string, data: string): string {
    if (this.osPlatform === 'win32') {
      if (!data) { // if `data` is empty, echo a blank line, otherwise the file will contain a `^` character
        return `echo. > "${filePath}"`;
      }
      return `echo ^${data}^ > "${filePath}"`;
    }

    return `echo ${posixShellEscape(data)} > ${posixShellEscape(filePath)}`;
  }

  public writeJson(filePath: string, data: any): string {
    const stringifiedData = JSON.stringify(data);
    return this.write(filePath, stringifiedData);
  }

  public copy(src: string, dest: string): string {
    if (this.osPlatform === 'win32') {
      return `copy "${src}" "${dest}"`;
    }

    return `cp ${posixShellEscape(src)} ${posixShellEscape(dest)}`;
  }

  public changeDirectory(dir: string): string {
    if (this.osPlatform === 'win32') {
      return `cd "${dir}"`;
    }
    return `cd ${posixShellEscape(dir)}`;
  }

  public remove(filePath: string, force: boolean = false): string {
    if (this.osPlatform === 'win32') {
      return `del "${filePath}"`;
    }

    const opts = force ? ['-f'] : [];
    return `rm ${opts.join(' ')} ${posixShellEscape(filePath)}`;
  }

  public removeDir(dir: string): string {
    if (this.osPlatform === 'win32') {
      return `rmdir /s /q "${dir}"`;
    }

    return `rm -rf ${posixShellEscape(dir)}`;
  }
}

/**
 * Converts a clean argv array into a single POSIX shell command string.
 * Each argument is escaped if it contains characters that have special
 * meaning in a shell. Safe characters (alphanumeric plus a few punctuation
 * marks commonly found in CLI flags) are left unquoted for readability.
 */
function preparePosixShellCommand(argv: string[]): string {
  return argv.map(posixShellEscape).join(' ');
}

/**
 * Build the PowerShell command line used to run a bundling spawn step on Windows.
 *
 * The executable is resolved with `Get-Command -CommandType Application` rather than
 * being passed to the call operator directly. Given a bare command name such as `npm`,
 * PowerShell's own command discovery can select the `npm.ps1` shim, and `.ps1` scripts
 * are subject to the execution policy: under `AllSigned` (typically set at
 * `MachinePolicy` scope via Group Policy, which overrides every other scope) the shim is
 * refused and bundling fails. `-CommandType Application` only matches external programs
 * such as `npm.cmd`, which the execution policy does not apply to.
 *
 * Arguments remain individually quoted, so this keeps the argument handling introduced
 * to fix command injection in local bundling.
 *
 * See https://github.com/aws/aws-cdk/issues/38439
 */
function powershellCommandLine(command: string[]): string {
  const [executable, ...args] = command;
  const resolved = `(Get-Command ${powershellEscape(executable)} -CommandType Application)[0].Source`;
  return ['&', resolved, ...args.map(powershellEscape)].join(' ');
}

/**
 * Chain commands
 */
function chain(commands: string[]): string {
  return commands.filter(c => !!c).join(' && ');
}

/**
 * Platform specific path join
 */
function osPathJoin(platform: NodeJS.Platform) {
  return function (...paths: string[]): string {
    const joined = path.join(...paths);
    // If we are on win32 but need posix style paths
    if (os.platform() === 'win32' && platform !== 'win32') {
      return joined.replace(/\\/g, '/');
    }
    return joined;
  };
}

/**
 * Converts a runtime to an esbuild node target
 */
function toTarget(scope: IConstruct, runtime: Runtime): string {
  const match = runtime.name.match(/nodejs(\d+)/);

  if (!match) {
    throw new ValidationError(lit`CannotExtractVersionRuntime`, 'Cannot extract version from runtime.', scope);
  }

  return `node${match[1]}`;
}

/**
 * Converts esbuild args to an array of CLI arguments for direct spawn (no shell quoting).
 */
function toCliArgsArray(esbuildArgs: { [key: string]: string | boolean | string[] }): string[] {
  const args: string[] = [];
  const reSpecifiedKeys = ['--alias', '--drop', '--pure', '--log-override', '--out-extension'];

  for (const [key, value] of Object.entries(esbuildArgs)) {
    if (Array.isArray(value)) {
      // esbuild only accumulates repeated flags in its --flag:value form.
      args.push(...value.map(item => `${key}:${item}`));
    } else if (value === true || value === '') {
      args.push(key);
    } else if (reSpecifiedKeys.includes(key)) {
      args.push(`${key}:${value}`);
    } else if (value) {
      args.push(`${key}=${value}`);
    }
  }

  return args;
}

/**
 * Detect if a given Node.js runtime supports ESM (ECMAScript modules)
 */
function isEsmRuntime(runtime: Runtime): boolean {
  const unsupportedRuntimes = [
    Runtime.NODEJS,
    Runtime.NODEJS_4_3,
    Runtime.NODEJS_6_10,
    Runtime.NODEJS_8_10,
    Runtime.NODEJS_10_X,
    Runtime.NODEJS_12_X,
  ];

  return !unsupportedRuntimes.some((r) => { return r.family === runtime.family && r.name === runtime.name; });
}
