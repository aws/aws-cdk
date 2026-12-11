import * as os from 'os';
import * as path from 'path';
import type { Architecture, AssetCode } from 'aws-cdk-lib/aws-lambda';
import { Code, Runtime } from 'aws-cdk-lib/aws-lambda';
import * as cdk from 'aws-cdk-lib/core';
import { lit, posixShellEscape, profileSpan } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { BundlingOptions } from './types';
import { exec, findUp, getGoBuildVersion } from './util';

/**
 * Options for bundling
 */
export interface BundlingProps extends BundlingOptions {
  /**
   * Directory containing your go.mod file
   *
   * This will accept either a directory path containing a `go.mod` file
   * or a filepath to your `go.mod` file (i.e. `path/to/go.mod`).
   *
   * This will be used as the source of the volume mounted in the Docker
   * container and will be the directory where it will run `go build` from.
   *
   * @default - the path is found by walking up parent directories searching for
   *  a `go.mod` file from the location of `entry`
   */
  readonly moduleDir: string;

  /**
   * The path to the folder or file that contains the main application entry point files for the project.
   *
   * This accepts either a path to a directory or file.
   *
   * If a directory path is provided then it will assume there is a Go entry file (i.e. `main.go`) and
   * will construct the build command using the directory path.
   *
   * For example, if you provide the entry as:
   *
   *     entry: 'my-lambda-app/cmd/api'
   *
   * Then the `go build` command would be:
   *
   *     `go build ./cmd/api`
   *
   * If a path to a file is provided then it will use the filepath in the build command.
   *
   * For example, if you provide the entry as:
   *
   *     entry: 'my-lambda-app/cmd/api/main.go'
   *
   * Then the `go build` command would be:
   *
   *     `go build ./cmd/api/main.go`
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
   * Which option to use to copy the source files to the docker container and output files back
   * @default - BundlingFileAccess.BIND_MOUNT
   */
  readonly bundlingFileAccess?: cdk.BundlingFileAccess;
}

/**
 * Bundling
 */
export class Bundling implements cdk.BundlingOptions {
  public static bundle(options: BundlingProps): AssetCode {
    const bundling = new Bundling(options);

    return Code.fromAsset(bundling.projectRoot, {
      assetHashType: options.assetHashType ?? cdk.AssetHashType.OUTPUT,
      assetHash: options.assetHash,
      bundling: {
        image: bundling.image,
        command: bundling.command,
        environment: bundling.environment,
        local: bundling.local,
        entrypoint: bundling.entrypoint,
        volumes: bundling.volumes,
        volumesFrom: bundling.volumesFrom,
        workingDirectory: bundling.workingDirectory,
        user: bundling.user,
        securityOpt: bundling.securityOpt,
        network: bundling.network,
        sshForwarding: bundling.sshForwarding,
        bundlingFileAccess: bundling.bundlingFileAccess,
      },
    });
  }

  public static clearRunsLocallyCache(): void { // for tests
    this.runsLocally = undefined;
  }

  private static runsLocally?: boolean;

  public readonly [cdk.PERF_BUNDLING_SRC_SYM] = 'GoFunction';

  // Core bundling options
  public readonly image: cdk.DockerImage;
  public readonly command: string[];
  public readonly environment?: { [key: string]: string };
  public readonly local?: cdk.ILocalBundling;
  public readonly entrypoint?: string[];
  public readonly volumes?: cdk.DockerVolume[];
  public readonly volumesFrom?: string[];
  public readonly workingDirectory?: string;
  public readonly user?: string;
  public readonly securityOpt?: string;
  public readonly network?: string;
  public readonly sshForwarding?: cdk.SshForwarding;
  public readonly bundlingFileAccess?: cdk.BundlingFileAccess;

  private readonly relativeEntryPath: string;
  private readonly projectRoot: string;

  constructor(private readonly props: BundlingProps) {
    Bundling.runsLocally = Bundling.runsLocally
      ?? getGoBuildVersion()
      ?? false;

    const projectRoot = moduleRoot(props.moduleDir);
    const pathLib = pathFor(projectRoot, props.entry);
    const relativeEntryPath = pathLib.relative(pathLib.resolve(projectRoot), pathLib.resolve(props.entry));
    if (pathEscapesRoot(relativeEntryPath)) {
      throw new cdk.UnscopedValidationError(
        lit`PathNotUnderRoot`,
        `entryPath (${JSON.stringify(props.entry)}) should be under projectRoot (${JSON.stringify(projectRoot)})`,
      );
    }
    this.relativeEntryPath = `./${relativeEntryPath}`;
    this.projectRoot = projectRoot;

    const cgoEnabled = props.cgoEnabled ? '1' : '0';

    const environment: Record<string, string> = {
      CGO_ENABLED: cgoEnabled,
      GO111MODULE: 'on',
      GOARCH: props.architecture.dockerPlatform.split('/')[1],
      GOOS: 'linux',
      ...props.environment,
    };

    if (props.goProxies) {
      environment.GOPROXY = props.goProxies.join(',');
    }

    // Docker bundling
    const shouldBuildImage = props.forcedDockerBundling || !Bundling.runsLocally;

    if (shouldBuildImage && props.dockerImage) {
      // Use the user's image
      this.image = props.dockerImage;
    } else if (shouldBuildImage && !props.dockerImage) {
      // Build our own image to run esbuild in. We do some counter trickery here: we do want to count
      // the time spent here as part of 'bundle:GoFunction', but by default only the RUNNING of the Docker
      // image would count as that. So we add an additional timer span just for the building of the runner image.
      using _span = profileSpan(`bundle:${this[cdk.PERF_BUNDLING_SRC_SYM]}`, { telemetry: true, skipCount: true });

      this.image = cdk.DockerImage.fromBuild(path.join(__dirname, 'docker'), {
        buildArgs: {
          ...props.buildArgs ?? {},
          IMAGE: Runtime.GO_1_X.bundlingImage.image, // always use the GO_1_X build image
        },
        platform: props.architecture.dockerPlatform,
        network: props.network,
      });
    } else {
      // We won't use a Docker image, but this field must have a value.
      this.image = cdk.DockerImage.fromRegistry('dummy');
    }

    const bundlingCommand = this.createBundlingCommand(cdk.AssetStaging.BUNDLING_INPUT_DIR, cdk.AssetStaging.BUNDLING_OUTPUT_DIR);
    this.command = props.command ?? ['bash', '-c', bundlingCommand];
    this.environment = environment;
    this.entrypoint = props.entrypoint;
    this.volumes = props.volumes;
    this.volumesFrom = props.volumesFrom;
    this.workingDirectory = props.workingDirectory;
    this.user = props.user;
    this.securityOpt = props.securityOpt;
    this.network = props.network;
    this.sshForwarding = props.sshForwarding;
    this.bundlingFileAccess = props.bundlingFileAccess;

    // Local bundling
    if (!props.forcedDockerBundling) { // only if Docker is not forced
      const osPlatform = os.platform();
      const createLocalCommand = (outputDir: string) => this.createBundlingCommand(projectRoot, outputDir, osPlatform);

      this.local = {
        tryBundle(outputDir: string) {
          if (Bundling.runsLocally == false) {
            process.stderr.write('go build cannot run locally. Switching to Docker bundling.\n');
            return false;
          }

          using _span = profileSpan('GoFunction#tryBundle', { telemetry: true });

          const localCommand = createLocalCommand(outputDir);
          exec(
            osPlatform === 'win32' ? 'cmd' : 'bash',
            [
              osPlatform === 'win32' ? '/c' : '-c',
              localCommand,
            ],
            {
              env: { ...process.env, ...environment ?? {} },
              stdio: [ // show output
                'ignore', // ignore stdio
                process.stderr, // redirect stdout to stderr
                'inherit', // inherit stderr
              ],
              cwd: projectRoot,
              windowsVerbatimArguments: osPlatform === 'win32',
            },
          );
          return true;
        },
      };
    }
  }

  public createBundlingCommand(inputDir: string, outputDir: string, osPlatform: NodeJS.Platform = 'linux'): string {
    const pathJoin = osPathJoin(osPlatform);

    const hasVendor = findUp('vendor', path.dirname(this.props.entry));

    const goBuildCommand: string = [
      'go', 'build',
      hasVendor ? '-mod=vendor' : '',
      '-o', shellEscape(pathJoin(outputDir, 'bootstrap'), osPlatform),
      `${this.props.goBuildFlags ? this.props.goBuildFlags.join(' ') : ''}`,
      shellEscape(this.relativeEntryPath.replace(/\\/g, '/'), osPlatform),
    ].filter(c => !!c).join(' ');

    return chain([
      ...this.props.commandHooks?.beforeBundling(inputDir, outputDir) ?? [],
      goBuildCommand,
      ...this.props.commandHooks?.afterBundling(inputDir, outputDir) ?? [],
    ]);
  }
}

/**
 * Platform specific path join
 */
function osPathJoin(platform: NodeJS.Platform) {
  return function (...paths: string[]): string {
    if (platform === 'win32') {
      return path.win32.join(...paths);
    }

    return os.platform() === 'win32'
      ? path.posix.join(...paths.map(p => p.replace(/\\/g, '/')))
      : path.posix.join(...paths);
  };
}

function chain(commands: string[]): string {
  return commands.filter(c => !!c).join(' && ');
}

function pathEscapesRoot(relativePath: string): boolean {
  return path.posix.isAbsolute(relativePath)
    || path.win32.isAbsolute(relativePath)
    || relativePath === '..'
    || relativePath.startsWith('../')
    || relativePath.startsWith('..\\');
}

function shellEscape(arg: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return windowsCmdQuote(arg);
  }

  return posixShellEscape(arg);
}

function windowsCmdQuote(arg: string): string {
  if (/["%\x00-\x1f]/.test(arg)) {
    throw new cdk.UnscopedValidationError(
      lit`InvalidWindowsShellPath`,
      `Path argument (${JSON.stringify(arg)}) cannot contain '"', '%', or control characters on Windows local bundling`,
    );
  }

  return `"${arg}"`;
}

function moduleRoot(moduleDir: string): string {
  const pathLib = pathFor(moduleDir);
  return pathLib.basename(moduleDir) === 'go.mod' ? pathLib.dirname(moduleDir) : moduleDir;
}

function pathFor(...paths: string[]): typeof path.posix | typeof path.win32 {
  return os.platform() === 'win32' || paths.some(p => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\')) ? path.win32 : path.posix;
}
