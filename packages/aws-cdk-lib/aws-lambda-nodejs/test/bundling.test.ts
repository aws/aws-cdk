
import child_process from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { version as delayVersion } from 'delay/package.json';
import { Annotations } from '../../assertions';
import { Architecture, Code, Runtime, RuntimeFamily } from '../../aws-lambda';
import { App, AssetHashType, BundlingFileAccess, DockerImage, Stack } from '../../core';
import { readPerfCounters, resetCounters } from '../../core/lib/private/perf';
import { Bundling, needsWindowsShell } from '../lib/bundling';
import { PackageInstallation } from '../lib/package-installation';
import { LockFile, PackageManager } from '../lib/package-manager';
import { Charset, LogLevel, OutputFormat, SourceMapMode } from '../lib/types';
import * as util from '../lib/util';

const STANDARD_RUNTIME = Runtime.NODEJS_20_X;
const STANDARD_TARGET = 'node20';
const STANDARD_EXTERNAL = '@aws-sdk/*';
// Docker bundling adds --ignoreConfig at run time when the image has TypeScript 6 or later
const DOCKER_TSC_IGNORE_CONFIG = '$(TSC_VERSION=$(\'tsc\' --version); TSC_VERSION=${TSC_VERSION##* }; [ "${TSC_VERSION%%.*}" -ge 6 ] 2>/dev/null && echo --ignoreConfig)';

let detectPackageInstallationMock: jest.SpyInstance<PackageInstallation | undefined>;
const app = new App();
const stack = new Stack(app, 'MyTestStack');
beforeEach(() => {
  jest.clearAllMocks();
  jest.resetAllMocks();
  jest.restoreAllMocks();
  Bundling.clearEsbuildInstallationCache();
  Bundling.clearTscInstallationCache();

  jest.spyOn(Code, 'fromAsset');

  detectPackageInstallationMock = jest.spyOn(PackageInstallation, 'detect').mockReturnValue({
    isWorkspacePackage: true,
    version: '0.8.8',
  });

  jest.spyOn(DockerImage, 'fromBuildV2').mockReturnValue({
    image: 'built-image',
    buildImage: () => { },
    cp: () => 'dest-path',
    run: () => { },
    toJSON: () => 'built-image',
  });
});

let projectRoot = '/project';
let depsLockFilePath = '/project/yarn.lock';
let entry = '/project/lib/handler.ts';
let tsconfig = '/project/lib/custom-tsconfig.ts';

test('esbuild bundling in Docker', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    environment: {
      KEY: 'value',
    },
    loader: {
      '.png': 'dataurl',
    },
    forceDockerBundling: true,
    network: 'host',
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      environment: {
        KEY: 'value',
      },
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}' '--loader:.png=dataurl'`,
      ],
      workingDirectory: '/',
    }),
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/aws-lambda-nodejs\/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      IMAGE: expect.stringMatching(/build-nodejs/),
    }),
    platform: 'linux/amd64',
    network: 'host',
  }));
});

test('esbuild bundling with handler named index.ts', () => {
  Bundling.bundle(stack, {
    entry: '/project/lib/index.ts',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/index.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}'`,
      ],
    }),
  });
});

test('esbuild bundling with verbose log level', () => {
  Bundling.bundle(stack, {
    entry: '/project/lib/index.ts',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    logLevel: LogLevel.VERBOSE,
  });

  // Correctly bundles with esbuild with log level VERBOSE
  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/index.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}' '--log-level=verbose'`,
      ],
    }),
  });
});

test('esbuild bundling with tsx handler', () => {
  Bundling.bundle(stack, {
    entry: '/project/lib/handler.tsx',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.tsx' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}'`,
      ],
    }),
  });
});

test('esbuild with Windows paths', () => {
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  // Mock path.basename() because it cannot extract the basename of a Windows
  // path when running on Linux
  jest.spyOn(path, 'basename').mockReturnValueOnce('package-lock.json');
  jest.spyOn(path, 'relative').mockReturnValueOnce('lib\\entry.ts').mockReturnValueOnce('package-lock.json');

  Bundling.bundle(stack, {
    entry: 'C:\\my-project\\lib\\entry.ts',
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    projectRoot: 'C:\\my-project',
    depsLockFilePath: 'C:\\my-project\\package-lock.json',
    forceDockerBundling: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    bundling: expect.objectContaining({
      command: expect.arrayContaining([
        expect.stringContaining('/lib/entry.ts'),
      ]),
    }),
  }));

  osPlatformMock.mockRestore();
});

test('esbuild bundling with externals and dependencies', () => {
  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    externalModules: ['abc'],
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(packageLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/test/bundling.test.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:abc' '--external:delay'`,
          `echo \'{\"dependencies\":{\"delay\":\"${delayVersion}\"}}\' > \'/asset-output/package.json\'`,
          "cp '/asset-input/package-lock.json' '/asset-output/package-lock.json'",
          "cd '/asset-output'",
          'npm ci',
        ].join(' && '),
      ],
    }),
  });
});

describe('logLevel', () => {
  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const props = {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  };
  const expectCommand = (pattern: RegExp) => expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(packageLock), expect.objectContaining({
    bundling: expect.objectContaining({ command: ['bash', '-c', expect.stringMatching(pattern)] }),
  }));

  test('throws for a value that is not a LogLevel', () => {
    expect(() => Bundling.bundle(stack, { ...props, logLevel: 'loud' as any }))
      .toThrow('logLevel must be one of verbose, debug, info, warning, error, silent, got "loud"');
  });

  test.each([null, ''])('%p is treated as not set', (logLevel) => {
    Bundling.bundle(stack, { ...props, logLevel: logLevel as any });
    expectCommand(/^(?!.*--log-level).*cd '\/asset-output' && npm ci$/);
  });

  test('is passed to the npm install command', () => {
    Bundling.bundle(stack, { ...props, logLevel: LogLevel.ERROR });
    expectCommand(/cd '\/asset-output' && npm ci --loglevel error$/);
  });

  test('install command arguments are escaped', () => {
    jest.spyOn(PackageManager, 'fromLockFile').mockReturnValue(new PackageManager({
      lockFile: LockFile.NPM,
      installCommand: ['npm', 'ci', '--loglevel', 'silent; echo hello'],
      runCommand: ['npx', '--no-install'],
    }));
    Bundling.bundle(stack, props);
    expectCommand(/cd '\/asset-output' && npm ci --loglevel 'silent; echo hello'$/);
  });
});

test('esbuild bundling with esbuild options', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    minify: true,
    sourceMap: true,
    sourcesContent: false,
    target: 'es2020',
    loader: {
      '.png': 'dataurl',
    },
    logLevel: LogLevel.SILENT,
    keepNames: true,
    tsconfig,
    metafile: true,
    banner: '/* comments */',
    footer: '/* comments */',
    charset: Charset.UTF8,
    forceDockerBundling: true,
    mainFields: ['module', 'main'],
    define: {
      'process.env.KEY': JSON.stringify('VALUE'),
      'process.env.BOOL': 'true',
      'process.env.NUMBER': '7777',
      'process.env.STRING': JSON.stringify('this is a "test"'),
    },
    format: OutputFormat.ESM,
    inject: ['./my-shim.js', './path with space/second-shim.js'],
    esbuildArgs: {
      '--log-limit': '0',
      '--resolve-extensions': '.ts,.js',
      '--splitting': true,
      '--keep-names': '',
      '--out-extension': '.js=.mjs',
    },
  });

  // Correctly bundles with esbuild
  const defineInstructions = '\'--define:process.env.KEY="VALUE"\' \'--define:process.env.BOOL=true\' \'--define:process.env.NUMBER=7777\' \'--define:process.env.STRING="this is a \\"test\\""\'';
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash',
        '-c',
        [
          '\'esbuild\' \'--bundle\' \'/asset-input/lib/handler.ts\'',
          '\'--target=es2020\' \'--platform=node\' \'--format=esm\' \'--outfile=/asset-output/index.mjs\'',
          `'--minify' '--sourcemap' '--sources-content=false' '--external:${STANDARD_EXTERNAL}' '--loader:.png=dataurl'`,
          defineInstructions,
          '\'--log-level=silent\' \'--keep-names\' \'--tsconfig=/asset-input/lib/custom-tsconfig.ts\'',
          '\'--metafile=/asset-output/index.meta.json\' \'--banner:js=/* comments */\' \'--footer:js=/* comments */\'',
          '\'--main-fields=module,main\' \'--inject:./my-shim.js\' \'--inject:./path with space/second-shim.js\'',
          '\'--log-limit=0\' \'--resolve-extensions=.ts,.js\' \'--splitting\' \'--keep-names\' \'--out-extension:.js=.mjs\'',
        ].join(' '),
      ],
    }),
  });

  // Make sure that the define instructions are working as expected with the esbuild CLI
  const bundleProcess = util.exec('bash', ['-c', `npx esbuild --bundle ${`${__dirname}/handlers/define.ts`} ${defineInstructions}`]);
  expect(bundleProcess.stdout.toString()).toMatchSnapshot();
});

test('throws with ESM and NODEJS_12_X', () => {
  expect(() => Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_12_X,
    architecture: Architecture.X86_64,
    format: OutputFormat.ESM,
  })).toThrow(/ECMAScript module output format is not supported by the nodejs12.x runtime/);
});

test('allows entry whose filename contains ".." (regression for issue #38017)', () => {
  expect(() => Bundling.bundle(stack, {
    entry: '/project/lib/app..js',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).not.toThrow();
});

test('allows entry inside a directory whose name contains ".." (regression for issue #38017)', () => {
  // pnpm content-addressed tarball deps land at paths like
  // node_modules/.pnpm/file+..+other+pkg+0.0.1 which contain '..' mid-segment
  // but are clearly under projectRoot.
  expect(() => Bundling.bundle(stack, {
    entry: '/project/node_modules/.pnpm/file+..+other+pkg+0.0.1/lib/handler.ts',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).not.toThrow();
});

test('allows depsLockFilePath inside a directory whose name contains ".." (regression for issue #38017)', () => {
  expect(() => Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath: '/project/.pnpm/file+..+pkg/yarn.lock',
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).not.toThrow();
});

test('throws when entry is outside projectRoot', () => {
  expect(() => Bundling.bundle(stack, {
    entry: '/other/escape.ts',
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).toThrow(/entryPath \(\/other\/escape\.ts\) should be under projectRoot/);
});

test('throws when depsLockFilePath is outside projectRoot', () => {
  expect(() => Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath: '/other/yarn.lock',
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).toThrow(/depsLockFilePath \(\/other\/yarn\.lock\) should be under projectRoot/);
});

test('throws when entry is on a different Windows drive than projectRoot', () => {
  // On Windows, path.relative() cannot produce a relative path across drives and
  // returns the absolute target path instead. Simulate that here: mock the
  // platform, the relative() result, and isAbsolute() to apply win32 rules.
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  jest.spyOn(path, 'relative').mockReturnValueOnce('D:\\other\\entry.ts');
  jest.spyOn(path, 'isAbsolute').mockImplementation((p) => path.win32.isAbsolute(p));

  expect(() => Bundling.bundle(stack, {
    entry: 'D:\\other\\entry.ts',
    projectRoot: 'C:\\my-project',
    depsLockFilePath: 'C:\\my-project\\package-lock.json',
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  })).toThrow(/entryPath \(D:\\other\\entry\.ts\) should be under projectRoot/);

  osPlatformMock.mockRestore();
});

test('esbuild bundling source map default', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    sourceMap: true,
    sourceMapMode: SourceMapMode.DEFAULT,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
          `'--sourcemap' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });
});

test.each([
  [Runtime.NODEJS_20_X, 'node20'],
])('esbuild bundling without aws-sdk v3 and smithy with feature flag enabled using Node 18+', (runtime, target) => {
  const cdkApp = new App({
    context: {
      '@aws-cdk/aws-lambda-nodejs:sdkV3ExcludeSmithyPackages': true,
    },
  });
  const cdkStack = new Stack(cdkApp, 'MyTestStack');
  Bundling.bundle(cdkStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: runtime,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${target}' '--platform=node' '--outfile=/asset-output/index.js' '--external:@aws-sdk/*' '--external:@smithy/*'`,
      ],
    }),
  });
});

test('esbuild bundling with bundleAwsSdk true with feature flag enabled using Node 18+', () => {
  const cdkApp = new App({
    context: {
      '@aws-cdk/aws-lambda-nodejs:sdkV3ExcludeSmithyPackages': true,
    },
  });
  const cdkStack = new Stack(cdkApp, 'MyTestStack');
  Bundling.bundle(cdkStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    bundleAwsSDK: true,
    runtime: Runtime.NODEJS_20_X,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
      ],
    }),
  });
});

test('esbuild bundling with feature flag enabled using Node Latest', () => {
  const cdkApp = new App({
    context: {
      '@aws-cdk/aws-lambda-nodejs:sdkV3ExcludeSmithyPackages': true,
    },
  });
  const cdkStack = new Stack(cdkApp, 'MyTestStack');
  Bundling.bundle(cdkStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_LATEST,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        '\'esbuild\' \'--bundle\' \'/asset-input/lib/handler.ts\' \'--target=node26\' \'--platform=node\' \'--outfile=/asset-output/index.js\'',
      ],
    }),
  });
});

test('esbuild bundling with feature flag enabled using Node 16', () => {
  const cdkApp = new App({
    context: {
      '@aws-cdk/aws-lambda-nodejs:sdkV3ExcludeSmithyPackages': true,
    },
  });
  const cdkStack = new Stack(cdkApp, 'MyTestStack');
  Bundling.bundle(cdkStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_16_X,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        '\'esbuild\' \'--bundle\' \'/asset-input/lib/handler.ts\' \'--target=node16\' \'--platform=node\' \'--outfile=/asset-output/index.js\' \'--external:aws-sdk\'',
      ],
    }),
  });
});

test('esbuild bundling without aws-sdk v3 when use greater than or equal Runtime.NODEJS_20_X', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_20_X,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:@aws-sdk/*'`,
      ],
    }),
  });
});

test('esbuild bundling includes aws-sdk', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_20_X,
    architecture: Architecture.X86_64,
    bundleAwsSDK: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
      ],
    }),
  });
});

test('esbuild bundling source map inline', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    sourceMap: true,
    sourceMapMode: SourceMapMode.INLINE,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
          `'--sourcemap=inline' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });
});

test('esbuild bundling is correctly done with custom runtime matching predefined runtime', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: new Runtime(STANDARD_RUNTIME.name, RuntimeFamily.NODEJS, { supportsInlineCode: true }),
    architecture: Architecture.X86_64,
    sourceMapMode: SourceMapMode.INLINE,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
          `'--sourcemap=inline' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });
});

test('esbuild bundling source map enabled when only source map mode exists', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    sourceMapMode: SourceMapMode.INLINE,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/lib/handler.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js'`,
          `'--sourcemap=inline' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });
});

test('esbuild bundling throws when sourceMapMode used with false sourceMap', () => {
  expect(() => {
    Bundling.bundle(stack, {
      entry,
      projectRoot,
      depsLockFilePath,
      runtime: STANDARD_RUNTIME,
      architecture: Architecture.X86_64,
      sourceMap: false,
      sourceMapMode: SourceMapMode.INLINE,
    });
  }).toThrow('sourceMapMode cannot be used when sourceMap is false');
});

test('Detects yarn.lock', () => {
  const yarnLock = path.join(__dirname, '..', 'yarn.lock');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(yarnLock),
    depsLockFilePath: yarnLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(yarnLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: expect.arrayContaining([
        expect.stringMatching(/yarn\.lock.+yarn install --no-immutable/),
      ]),
    }),
  });
});

test('Detects pnpm-lock.yaml', () => {
  const pnpmLock = path.join(__dirname, '..', 'pnpm-lock.yaml');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(pnpmLock),
    depsLockFilePath: pnpmLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(pnpmLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: expect.arrayContaining([
        expect.stringMatching(/echo '' > '\/asset-output\/pnpm-workspace.yaml\'.+pnpm-lock\.yaml.+pnpm install --config.node-linker=hoisted --config.package-import-method=clone-or-copy --no-prefer-frozen-lockfile && rm -f '\/asset-output\/node_modules\/.modules.yaml'/),
      ]),
    }),
  });
});

test('Detects bun.lockb', () => {
  const bunLock = path.join(__dirname, '..', 'bun.lockb');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(bunLock),
    depsLockFilePath: bunLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(bunLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: expect.arrayContaining([
        expect.stringMatching(/bun\.lockb.+bun install/),
      ]),
    }),
  });
});

test('Detects bun.lock', () => {
  const bunLock = path.join(__dirname, '..', 'bun.lock');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(bunLock),
    depsLockFilePath: bunLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(bunLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: expect.arrayContaining([
        expect.stringMatching(/bun\.lock.+bun install/),
      ]),
    }),
  });
});

test('with Docker build args', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    buildArgs: {
      HELLO: 'WORLD',
    },
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      HELLO: 'WORLD',
    }),
  }));
});

test('bundling image uses esbuild 0.21 by default', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: '0.21',
    }),
  }));
});

test('bundling image uses esbuildVersion over an ESBUILD_VERSION build arg', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    buildArgs: {
      ESBUILD_VERSION: 'not a version',
    },
    esbuildVersion: '0.21.5',
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: '0.21.5',
    }),
  }));
});

test('bundling image passes the esbuild version to npm as a single argument', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '..', 'lib', 'docker', 'Dockerfile'), 'utf-8');

  const linesUsingEsbuildVersion = dockerfile.split('\n').filter(line => /\$\{?ESBUILD_VERSION/.test(line));

  expect(linesUsingEsbuildVersion).toEqual([
    'RUN npm install --global --unsafe-perm=true "esbuild@$ESBUILD_VERSION"',
  ]);
});

test.each([
  '0.21',
  '0.21.5',
  '^0.21',
  '~0.21.0',
  '0.21.x',
  '^0.20 || ^0.21',
  '>=0.21.0 <0.22.0',
  'latest',
  'v0',
  '*',
  'x',
  '>= 0.21.0',
  '0.21.0 - 0.22',
  '0.21.5 || 0.22',
  '0.21.5-rc',
])('bundling image uses esbuild version %j', (esbuildVersion) => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion,
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: esbuildVersion,
    }),
  }));
});

test.each([
  ['latest ', 'latest'],
  [' 0.21.5 ', '0.21.5'],
])('bundling image uses esbuild version %j without surrounding whitespace', (esbuildVersion, expected) => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion,
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: expected,
    }),
  }));
});

test.each([
  '',
  '   ',
  '\t\n',
])('bundling image uses esbuild 0.21 for the empty esbuild version %j', (esbuildVersion) => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion,
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: '0.21',
    }),
  }));
});

test.each([
  ['npm:esbuild@0.21.5', '0.21.5'],
  ['npm:esbuild@^0.21', '^0.21'],
  ['npm:esbuild@>=0.21.0 <0.22.0', '>=0.21.0 <0.22.0'],
  ['npm:esbuild@latest', 'latest'],
  ['https://registry.npmjs.org/esbuild/-/esbuild-0.21.5.tgz', '0.21.5'],
  ['0.21.05', '0.21.5'],
  ['npm:esbuild@0.21.05', '0.21.5'],
  ['^0.21.05', '>=0.21.5 <0.22.0-0'],
  ['~0.21.05', '>=0.21.5 <0.22.0-0'],
  ['>=0.21.05', '>=0.21.5'],
  ['0.21.05||0.22', '0.21.5||>=0.22.0 <0.23.0-0'],
  ['>=0.21.05 <0.22.0', '>=0.21.5 <0.22.0'],
  ['npm:esbuild@^0.21.05', '>=0.21.5 <0.22.0-0'],
  ['npm:esbuild@~0.21.05', '>=0.21.5 <0.22.0-0'],
  ['npm:esbuild@>=0.21.05', '>=0.21.5'],
  ['npm:esbuild@0.21.05||0.22', '0.21.5||>=0.22.0 <0.23.0-0'],
  ['npm:esbuild@>=0.21.05 <0.22.0', '>=0.21.5 <0.22.0'],
])('bundling image uses esbuild version %j as %j', (esbuildVersion, expected) => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion,
    forceDockerBundling: true,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(/lib\/docker$/), expect.objectContaining({
    buildArgs: expect.objectContaining({
      ESBUILD_VERSION: expected,
    }),
  }));
});

test.each([
  '0.21 extra',
  '0.21.05 extra',
  '0.21.05\textra',
  'v 0.21.05',
  'latest || 0.21.05',
  'latest||0.21.05',
  '^0.21.05 || file:../x',
  '^0.21.05||file:../x',
  '^0.21.05||extra',
  'npm:esbuild@^0.21.05 extra',
  '^0.21.05 +extra',
  '0.21.05 +extra',
  '^0.21.05||+extra',
  'npm:esbuild@^0.21.05 +extra',
  '^0.21.05 ||',
  '|| ^0.21.05',
  '^0.21.05 || || 0.22',
  'npm:esbuild@>=021||',
  '0.21.5 +extra',
  '+foo',
  '||',
  '0.21.5 ||',
  '|| 0.21.5',
  '^0.21 || || 0.22',
  'npm:esbuild@0.21.5 ||',
  'npm:esbuild@0.21.5 +extra',
  'npm:esbuild@+foo',
  'npm:esbuild@|| 0.21.5',
  '0.21.5\t+foo',
  '>=+foo 0.21.5',
  '^+foo 0.21.5',
  '~+foo 0.21.5',
  '=+foo 0.21.5',
  '<=+foo 0.22.0',
  '>+foo=0.21.5',
  '0.21.5 -+foo 0.22.0',
  '>=+extra 0.21.5 <0.22.0',
  '>+foo=0.21.05',
  'npm:esbuild@>=+foo 0.21.5',
  'v+foo=0.21.5',
  '0.21.5+build',
  '0.21.5+a+b',
  '0.21.5+a.b',
  'x+foo',
  '*+foo',
  '0.21+foo',
  '0.21.5-rc+b',
  '0.21.5-rc-+b',
  '0.21.5 - 0.22+foo',
  '0.21.5+a || 0.22+b',
  '>=0.20 <0.21+a+b',
  '>=0.20 <0.21+a',
  '0.21.+a*',
  '0+a.*',
  '>0.2+foo1.*',
  '0.21.5+foo*',
  '0.21.05+build',
  'npm:esbuild@0.21.5+build',
  'latest+foo',
  '^0.21.05+x.tgz',
  '0.21.05-beta.tar',
  '^0.21.05-a.tar',
  '~0.21.05-x.tgz',
  '0.21.05-x.tgz >=0',
  '0.21.5.1',
  'npm:other@1',
  'npm:esbuild-wasm@1',
  'npm:@esbuild/linux-x64@0.21.5',
  'npm:esbuild@0.21 extra',
  'npm:esbuild@npm:other@1',
  'npm:other@npm:esbuild@1',
  'npm:esbuild@0.21.5\nextra',
  'npm:esbuild@file:../esbuild',
  'npm:esbuild@ 0.21.5',
  'npm:esbuild@',
  'npm:esbuild',
  'NPM:esbuild@0.21.5',
  'npm:Esbuild@0.21.5',
  'file:../esbuild',
  'github:evanw/esbuild',
  'https://example.com/esbuild.tgz',
  'https://example.com/esbuild/-/esbuild-0.21.5.tgz',
  'https://registry.npmjs.org:443/esbuild/-/esbuild-0.21.5.tgz',
  'http://registry.npmjs.org/esbuild/-/esbuild-0.21.5.tgz',
  'HTTPS://REGISTRY.NPMJS.ORG/esbuild/-/esbuild-0.21.5.tgz',
  'https://registry.npmjs.org/esbuild-wasm/-/esbuild-wasm-0.21.5.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.5/esbuild-0.21.5.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.5.tgz extra',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-latest.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.05.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-v0.21.5.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.5+b.tgz',
  'npm:esbuild@https://registry.npmjs.org/esbuild/-/esbuild-0.21.5.tgz',
  'https://registry.npmjs.org/esbuild/-/esbuild-0.21.5-beta.tar.tgz',
  'example/esbuild',
  'latest.tgz',
  '0.21.5-beta.tar',
  '0.21.5-beta.TAR.GZ',
  'latest.tar-gz',
  '0.21.5+x.tgz',
  'v0.21.5+x.tgz',
  '0.21.05+x.tgz',
  '=0.21.5+a.tar',
  '0.21.5+a.TGZ',
  '0.21.5-beta+x.tar.gz',
  '0.01.5-beta+5.tgz',
  'v=21.021.1+x.y.tgz',
  'npm:esbuild@0.21.5+x.tgz',
  'npm:esbuild@=01.1.05-latest+tar.gz.tgz',
  '0.21.05-beta.tar+b',
])('fails for invalid esbuild version %j', (esbuildVersion) => {
  expect(() => Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion,
    forceDockerBundling: true,
  })).toThrow(`esbuildVersion must be an npm version, version range or dist-tag without build metadata, such as "0.21.5", "^0.21" or "latest", got ${JSON.stringify(esbuildVersion)}; to install esbuild another way, use a custom dockerImage`);

  expect(DockerImage.fromBuildV2).not.toHaveBeenCalled();
});

test('esbuildVersion is not used with a custom Docker image', () => {
  const dockerImage = DockerImage.fromRegistry('my-bundling-image');

  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion: 'not a version',
    dockerImage,
    forceDockerBundling: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(projectRoot, expect.objectContaining({
    bundling: expect.objectContaining({ image: dockerImage }),
  }));
  expect(DockerImage.fromBuildV2).not.toHaveBeenCalled();
});

test('esbuildVersion is not used with local bundling', () => {
  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildVersion: 'not a version',
  });

  expect(bundler.local).toBeDefined();
  expect(DockerImage.fromBuildV2).not.toHaveBeenCalled();
});

test('Local bundling', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    environment: {
      KEY: 'value',
    },
    logLevel: LogLevel.ERROR,
  });

  expect(bundler.local).toBeDefined();

  const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });
  expect(tryBundle).toBe(true);

  // Verify esbuild is called directly via spawn (not through bash -c)
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'yarn',
    expect.arrayContaining([
      'run', 'esbuild',
      '--bundle', entry,
      `--target=${STANDARD_TARGET}`,
      '--platform=node',
      '--outfile=/outdir/index.js',
      `--external:${STANDARD_EXTERNAL}`,
      '--log-level=error',
    ]),
    expect.objectContaining({
      env: expect.objectContaining({ KEY: 'value' }),
      cwd: '/project',
    }),
  );

  // Verify bash is NOT used for the esbuild step
  expect(spawnSyncMock).not.toHaveBeenCalledWith(
    'bash',
    expect.anything(),
    expect.anything(),
  );

  // Docker image is not built
  expect(DockerImage.fromBuildV2).not.toHaveBeenCalled();

  spawnSyncMock.mockRestore();
});

test('Local bundling counts the esbuild run by the program that starts it', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });
  resetCounters();

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });
  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  expect(readPerfCounters({ telemetry: true })).toMatchObject({ 'NodejsFunction#esbuild:yarn': { count: 1 } });

  spawnSyncMock.mockRestore();
});

test('esbuild local bundling uses resolved binPath directly with node', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  detectPackageInstallationMock.mockReturnValueOnce({
    isWorkspacePackage: true,
    version: '0.8.8',
    binPath: '/project/node_modules/esbuild/bin/esbuild',
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });

  expect(bundler.local).toBeDefined();
  const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });
  expect(tryBundle).toBe(true);

  expect(spawnSyncMock).toHaveBeenCalledWith(
    process.execPath,
    expect.arrayContaining([
      '/project/node_modules/esbuild/bin/esbuild',
      '--bundle', entry,
      `--target=${STANDARD_TARGET}`,
      '--platform=node',
      '--outfile=/outdir/index.js',
    ]),
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
});

test('esbuild local bundling runs a native esbuild binary directly on non-Windows', () => {
  const osMock = jest.spyOn(os, 'platform').mockReturnValue('linux');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-esbuild-native-'));
  const nativeEsbuild = path.join(directory, 'esbuild');
  const header = Buffer.alloc(20);
  header.write('\x7fELF', 0, 4, 'binary');
  fs.writeFileSync(nativeEsbuild, header);

  try {
    detectPackageInstallationMock.mockReturnValueOnce({
      isWorkspacePackage: true,
      version: '0.8.8',
      binPath: nativeEsbuild,
    });

    const bundler = new Bundling(stack, {
      entry,
      projectRoot,
      depsLockFilePath,
      runtime: STANDARD_RUNTIME,
      architecture: Architecture.X86_64,
    });

    expect(bundler.local).toBeDefined();
    const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });
    expect(tryBundle).toBe(true);

    expect(spawnSyncMock).toHaveBeenCalledWith(
      nativeEsbuild,
      expect.arrayContaining([
        '--bundle', entry,
        `--target=${STANDARD_TARGET}`,
        '--platform=node',
        '--outfile=/outdir/index.js',
      ]),
      expect.anything(),
    );
    expect(spawnSyncMock).not.toHaveBeenCalledWith(
      process.execPath,
      expect.arrayContaining([nativeEsbuild]),
      expect.anything(),
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
    spawnSyncMock.mockRestore();
    osMock.mockRestore();
  }
});

test('esbuild local bundling uses custom esbuildBinaryPath', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildBinaryPath: '/custom/bin/esbuild',
  });

  expect(bundler.local).toBeDefined();
  const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });
  expect(tryBundle).toBe(true);

  expect(spawnSyncMock).toHaveBeenCalledWith(
    '/custom/bin/esbuild',
    expect.arrayContaining([
      '--bundle', entry,
      `--target=${STANDARD_TARGET}`,
      '--platform=node',
      '--outfile=/outdir/index.js',
    ]),
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
});

test('needsWindowsShell correctly identifies commands requiring shell', () => {
  expect(needsWindowsShell('foo.cmd')).toBe(true);
  expect(needsWindowsShell('foo.bat')).toBe(true);
  expect(needsWindowsShell('C:\\tools\\esbuild.CMD')).toBe(true);
  expect(needsWindowsShell('C:\\tools\\esbuild.BAT')).toBe(true);
  expect(needsWindowsShell('foo.exe')).toBe(false);
  expect(needsWindowsShell('C:\\bin\\esbuild.exe')).toBe(false);
  expect(needsWindowsShell(process.execPath)).toBe(false);
  expect(needsWindowsShell('esbuild')).toBe(true);
  expect(needsWindowsShell('npx')).toBe(true);
});

test('esbuild local bundling on Windows spawns process.execPath directly without powershell when binPath is resolved', () => {
  const osMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  detectPackageInstallationMock.mockReturnValueOnce({
    isWorkspacePackage: true,
    version: '0.8.8',
    binPath: 'C:\\project\\node_modules\\esbuild\\bin\\esbuild',
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });

  expect(bundler.local).toBeDefined();
  const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });
  expect(tryBundle).toBe(true);

  expect(spawnSyncMock).toHaveBeenCalledWith(
    process.execPath,
    expect.arrayContaining([
      'C:\\project\\node_modules\\esbuild\\bin\\esbuild',
      '--bundle',
      entry,
      '--platform=node',
      '--outfile=/outdir/index.js',
    ]),
    expect.anything(),
  );
  expect(spawnSyncMock).not.toHaveBeenCalledWith(
    'powershell.exe',
    expect.anything(),
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
  osMock.mockRestore();
});

test('esbuild local bundling on Windows routes through powershell when runner command is a .cmd shim', () => {
  const osMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildBinaryPath: 'C:\\custom\\bin\\esbuild.cmd',
  });

  expect(bundler.local).toBeDefined();
  const tryBundle = bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });
  expect(tryBundle).toBe(true);

  expect(spawnSyncMock).toHaveBeenCalledWith(
    'powershell.exe',
    expect.arrayContaining([
      '-NoProfile',
      '-Command',
      expect.stringContaining('esbuild.cmd'),
    ]),
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
  osMock.mockRestore();
});

test('Incorrect esbuild version', () => {
  detectPackageInstallationMock.mockReturnValueOnce({
    isWorkspacePackage: true,
    version: '3.4.5',
  });

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });

  expect(() => bundler.local?.tryBundle('/outdir', {
    image: STANDARD_RUNTIME.bundlingImage,
  })).toThrow(/Expected esbuild version 0.x but got 3.4.5/);
});

test('Custom bundling docker image', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    dockerImage: DockerImage.fromRegistry('my-custom-image'),
    forceDockerBundling: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      image: { image: 'my-custom-image' },
    }),
  });
});

test('with command hooks', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    commandHooks: {
      beforeBundling(inputDir: string, outputDir: string): string[] {
        return [
          `echo hello > ${inputDir}/a.txt`,
          `cp ${inputDir}/a.txt ${outputDir}`,
        ];
      },
      afterBundling(inputDir: string, outputDir: string): string[] {
        return [`cp ${inputDir}/b.txt ${outputDir}/txt`];
      },
      beforeInstall() {
        return [];
      },
    },
    forceDockerBundling: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        expect.stringMatching(/^echo hello > \/asset-input\/a.txt && cp \/asset-input\/a.txt \/asset-output && .+ && cp \/asset-input\/b.txt \/asset-output\/txt$/),
      ],
    }),
  });
});

test('esbuild bundling with projectRoot', () => {
  Bundling.bundle(stack, {
    entry: '/project/lib/index.ts',
    projectRoot: '/project',
    depsLockFilePath,
    tsconfig,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        `'esbuild' '--bundle' '/asset-input/lib/index.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}' '--tsconfig=/asset-input/lib/custom-tsconfig.ts'`,
      ],
    }),
  });
});

test('esbuild bundling with projectRoot and externals and dependencies', () => {
  const repoRoot = path.join(__dirname, '..', '..', '..', '..');
  const packageLock = path.join(repoRoot, 'common', 'package-lock.json');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: repoRoot,
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    externalModules: ['abc'],
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(repoRoot, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'esbuild' '--bundle' '/asset-input/packages/aws-cdk-lib/aws-lambda-nodejs/test/bundling.test.ts' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:abc' '--external:delay'`,
          `echo \'{\"dependencies\":{\"delay\":\"${delayVersion}\"}}\' > \'/asset-output/package.json\'`,
          "cp '/asset-input/common/package-lock.json' '/asset-output/package-lock.json'",
          "cd '/asset-output'",
          'npm ci',
        ].join(' && '),
      ],
    }),
  });
});

test('esbuild bundling with pre compilations', () => {
  const packageLock = path.join(__dirname, '..', 'package-lock.json');

  Bundling.bundle(stack, {
    entry: __filename.replace('.js', '.ts'),
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    preCompilation: true,
    forceDockerBundling: true,
    architecture: Architecture.X86_64,
  });

  const compilerOptionsArray = util.getTsconfigCompilerOptionsArray(findParentTsConfigPath(__dirname));
  const quotedCompilerOptions = compilerOptionsArray.map((a: string) => `'${a}'`).join(' ');

  // Correctly bundles with esbuild
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(packageLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'tsc' '/asset-input/test/bundling.test.ts' ${quotedCompilerOptions} ${DOCKER_TSC_IGNORE_CONFIG} &&`,
          `'esbuild' '--bundle' '/asset-input/test/bundling.test.js' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });

  expect(detectPackageInstallationMock).toHaveBeenCalledWith('typescript');
});

test('throws with pre compilation and not found tsconfig', () => {
  expect(() => {
    Bundling.bundle(stack, {
      entry,
      projectRoot,
      depsLockFilePath,
      runtime: STANDARD_RUNTIME,
      forceDockerBundling: true,
      preCompilation: true,
      architecture: Architecture.X86_64,
    });
  }).toThrow('Cannot find a `tsconfig.json` but `preCompilation` is set to `true`, please specify it via `tsconfig`');
});

test('with custom hash', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    forceDockerBundling: true,
    assetHash: 'custom',
    architecture: Architecture.X86_64,
  });

  // Correctly passes asset hash options
  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(depsLockFilePath), expect.objectContaining({
    assetHash: 'custom',
    assetHashType: AssetHashType.CUSTOM,
  }));
});

test('Custom bundling entrypoint', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    entrypoint: ['/cool/entrypoint', '--cool-entrypoint-arg'],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      entrypoint: ['/cool/entrypoint', '--cool-entrypoint-arg'],
    }),
  });
});

test('Custom bundling volumes', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    volumes: [{ hostPath: '/host-path', containerPath: '/container-path' }],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      volumes: [{ hostPath: '/host-path', containerPath: '/container-path' }],
    }),
  });
});

test('Custom bundling volumesFrom', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    volumesFrom: ['777f7dc92da7'],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      volumesFrom: ['777f7dc92da7'],
    }),
  });
});

test('Custom bundling workingDirectory', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    workingDirectory: '/working-directory',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      workingDirectory: '/working-directory',
    }),
  });
});

test('Custom bundling user', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    user: 'user:group',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      user: 'user:group',
    }),
  });
});

test('Custom bundling securityOpt', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    securityOpt: 'no-new-privileges',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      securityOpt: 'no-new-privileges',
    }),
  });
});

test('Custom bundling network', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    network: 'host',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      network: 'host',
    }),
  });
});

test('Custom bundling file copy variant', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    bundlingFileAccess: BundlingFileAccess.VOLUME_COPY,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      bundlingFileAccess: BundlingFileAccess.VOLUME_COPY,
    }),
  });
});

test('bundling using NODEJS_LATEST doesn\'t externalize anything by default', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_LATEST,
    architecture: Architecture.X86_64,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith('/project', {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        '\'esbuild\' \'--bundle\' \'/asset-input/lib/handler.ts\' \'--target=node26\' \'--platform=node\' \'--outfile=/asset-output/index.js\'',
      ],
    }),
  });
});

test('bundling with <= Node16 warns when sdk v3 is external', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_16_X,
    architecture: Architecture.X86_64,
    externalModules: ['@aws-sdk/client-s3'],
  });

  Annotations.fromStack(stack).hasWarning('*',
    'If you are relying on AWS SDK v3 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 18 or higher. [ack: @aws-cdk/aws-lambda-nodejs:sdkV3NotInRuntime]',
  );
});

test('bundling with <= Node16 does not warn with default externalModules', () => {
  const myStack = new Stack(app, 'MyTestStack2');
  Bundling.bundle(myStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_16_X,
    architecture: Architecture.X86_64,
  });

  Annotations.fromStack(myStack).hasNoWarning('*',
    'If you are relying on AWS SDK v3 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 18 or higher. [ack: @aws-cdk/aws-lambda-nodejs:sdkV3NotInRuntime]',
  );
  Annotations.fromStack(myStack).hasNoWarning('*',
    'If you are relying on AWS SDK v2 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 16 or lower. [ack: @aws-cdk/aws-lambda-nodejs:sdkV2NotInRuntime]',
  );
});

test('bundling with >= Node18 warns when sdk v2 is external', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_20_X,
    architecture: Architecture.X86_64,
    externalModules: ['aws-sdk'],
  });

  Annotations.fromStack(stack).hasWarning('*',
    'If you are relying on AWS SDK v2 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 16 or lower. [ack: @aws-cdk/aws-lambda-nodejs:sdkV2NotInRuntime]',
  );
});

test('bundling with >= Node18 does not warn with default externalModules', () => {
  const myStack = new Stack(app, 'MyTestStack3');
  Bundling.bundle(myStack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_20_X,
    architecture: Architecture.X86_64,
  });

  Annotations.fromStack(myStack).hasNoWarning('*',
    'If you are relying on AWS SDK v3 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 18 or higher. [ack: @aws-cdk/aws-lambda-nodejs:sdkV3NotInRuntime]',
  );
  Annotations.fromStack(myStack).hasNoWarning('*',
    'If you are relying on AWS SDK v2 to be present in the Lambda environment already, please explicitly configure a NodeJS runtime of Node 16 or lower. [ack: @aws-cdk/aws-lambda-nodejs:sdkV2NotInRuntime]',
  );
});

test('bundling with NODEJS_LATEST warns when any dependencies are external', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_LATEST,
    architecture: Architecture.X86_64,
    externalModules: ['my-external-dep'],
  });

  Annotations.fromStack(stack).hasWarning('*',
    'When using NODEJS_LATEST the runtime version may change as new runtimes are released, this may affect the availability of packages shipped with the environment. Ensure that any external dependencies are available through layers or specify a specific runtime version. [ack: @aws-cdk/aws-lambda-nodejs:variableRuntimeExternals]',
  );
});

test('Node 16 runtimes warn about sdk v2 upgrades', () => {
  Bundling.bundle(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: Runtime.NODEJS_16_X,
    architecture: Architecture.X86_64,
  });

  Annotations.fromStack(stack).hasWarning('*',
    'Be aware that the NodeJS runtime of Node 16 will be deprecated by Lambda on June 12, 2024. Lambda runtimes Node 18 and higher include SDKv3 and not SDKv2. Updating your Lambda runtime will require bundling the SDK, or updating all SDK calls in your handler code to use SDKv3 (which is not a trivial update). Please account for this added complexity and update as soon as possible. [ack: aws-cdk-lib/aws-lambda-nodejs:runtimeUpdateSdkV2Breakage]',
  );
});

// --- Regression tests for PR review findings ---

test('Docker bundling with preCompilation uses getTsconfigCompilerOptionsArray for proper escaping', () => {
  const packageLock = path.join(__dirname, '..', 'package-lock.json');

  Bundling.bundle(stack, {
    entry: __filename.replace('.js', '.ts'),
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    preCompilation: true,
    forceDockerBundling: true,
    architecture: Architecture.X86_64,
  });

  // The Docker tsc command should use getTsconfigCompilerOptionsArray (not naive string splitting)
  // to properly handle compiler option values that may contain spaces.
  // Verify the Docker command matches what getTsconfigCompilerOptionsArray produces.
  const compilerOptionsArray = util.getTsconfigCompilerOptionsArray(findParentTsConfigPath(__dirname));
  const quotedCompilerOptions = compilerOptionsArray.map((a: string) => `'${a}'`).join(' ');

  expect(Code.fromAsset).toHaveBeenCalledWith(path.dirname(packageLock), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        [
          `'tsc' '/asset-input/test/bundling.test.ts' ${quotedCompilerOptions} ${DOCKER_TSC_IGNORE_CONFIG} &&`,
          `'esbuild' '--bundle' '/asset-input/test/bundling.test.js' '--target=${STANDARD_TARGET}' '--platform=node' '--outfile=/asset-output/index.js' '--external:${STANDARD_EXTERNAL}'`,
        ].join(' '),
      ],
    }),
  });
});

test('Local bundling callback failure includes contextual error message', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue({
    status: 0,
    stderr: Buffer.from('stderr'),
    stdout: Buffer.from('stdout'),
    pid: 123,
    output: ['stdout', 'stderr'],
    signal: null,
  });
  const writeFileSyncMock = jest.spyOn(fs, 'writeFileSync').mockImplementation(() => {
    throw new Error('EACCES: permission denied');
  });
  const copyFileSyncMock = jest.spyOn(fs, 'copyFileSync').mockReturnValue();

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    externalModules: ['abc'],
    nodeModules: ['delay'],
  });

  // The callback step should wrap fs errors with context
  expect(() => {
    bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });
  }).toThrow(/Local bundling file operation failed.*EACCES/);

  spawnSyncMock.mockRestore();
  writeFileSyncMock.mockRestore();
  copyFileSyncMock.mockRestore();
});

// --- Local bundling spawn tests ---

const spawnSyncMockReturnValue = {
  status: 0,
  stderr: Buffer.from('stderr'),
  stdout: Buffer.from('stdout'),
  pid: 123,
  output: ['stdout', 'stderr'],
  signal: null,
};

test('Local bundling with esbuild options via spawn', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    minify: true,
    sourceMap: true,
    sourcesContent: false,
    target: 'es2020',
    loader: { '.png': 'dataurl' },
    logLevel: LogLevel.SILENT,
    keepNames: true,
    tsconfig,
    metafile: true,
    banner: '/* comments */',
    footer: '/* comments */',
    charset: Charset.UTF8,
    mainFields: ['module', 'main'],
    define: {
      'process.env.KEY': JSON.stringify('VALUE'),
      'process.env.BOOL': 'true',
    },
    format: OutputFormat.ESM,
    inject: ['./my-shim.js'],
    esbuildArgs: {
      '--log-limit': '0',
      '--resolve-extensions': '.ts,.js',
      '--splitting': true,
      '--keep-names': '',
      '--out-extension': '.js=.mjs',
    },
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  const esbuildCall = spawnSyncMock.mock.calls.find(c => c[1]?.includes('--bundle'));
  expect(esbuildCall).toBeDefined();
  const args = esbuildCall![1] as string[];

  // Each option is a direct array element — no shell quoting
  expect(args).toContain('--bundle');
  expect(args).toContain('--target=es2020');
  expect(args).toContain('--platform=node');
  expect(args).toContain('--format=esm');
  expect(args).toContain('--minify');
  expect(args).toContain('--sourcemap');
  expect(args).toContain('--sources-content=false');
  expect(args).toContain(`--external:${STANDARD_EXTERNAL}`);
  expect(args).toContain('--loader:.png=dataurl');
  expect(args).toContain('--define:process.env.KEY="VALUE"');
  expect(args).toContain('--define:process.env.BOOL=true');
  expect(args).toContain('--log-level=silent');
  expect(args).toContain('--keep-names');
  expect(args).toContain('--banner:js=/* comments */');
  expect(args).toContain('--footer:js=/* comments */');
  expect(args).toContain('--main-fields=module,main');
  expect(args).toContain('--inject:./my-shim.js');
  expect(args).toContain('--outfile=/outdir/index.mjs');
  // esbuildArgs — no shell quoting around values
  expect(args).toContain('--log-limit=0');
  expect(args).toContain('--resolve-extensions=.ts,.js');
  expect(args).toContain('--splitting');
  expect(args).toContain('--out-extension:.js=.mjs');
  // tsconfig and metafile use real paths, not Docker paths
  expect(args).toEqual(expect.arrayContaining([
    expect.stringMatching(/^--tsconfig=/),
    expect.stringMatching(/^--metafile=\/outdir\/index\.meta\.json$/),
  ]));

  spawnSyncMock.mockRestore();
});

test('Local bundling with nodeModules uses fs and spawn', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);
  const writeFileSyncMock = jest.spyOn(fs, 'writeFileSync').mockReturnValue();
  const copyFileSyncMock = jest.spyOn(fs, 'copyFileSync').mockReturnValue();

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    externalModules: ['abc'],
    nodeModules: ['delay'],
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // Verify fs operations for dependency setup
  expect(writeFileSyncMock).toHaveBeenCalledWith(
    '/outdir/package.json',
    expect.stringContaining('"delay"'),
  );
  expect(copyFileSyncMock).toHaveBeenCalledWith(
    packageLock,
    '/outdir/package-lock.json',
  );

  // Verify install command is spawned directly (not through shell)
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'npm',
    ['ci'],
    expect.objectContaining({ cwd: '/outdir' }),
  );

  spawnSyncMock.mockRestore();
  writeFileSyncMock.mockRestore();
  copyFileSyncMock.mockRestore();
});

test('Local bundling with commandHooks executes hooks via shell', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    commandHooks: {
      beforeBundling(inputDir: string, _outputDir: string): string[] {
        return [`echo hello > ${inputDir}/a.txt`];
      },
      afterBundling(inputDir: string, outputDir: string): string[] {
        return [`cp ${inputDir}/b.txt ${outputDir}/txt`];
      },
      beforeInstall() {
        return [];
      },
    },
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // Hooks are executed via bash -c
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'bash',
    ['-c', expect.stringContaining('echo hello')],
    expect.anything(),
  );
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'bash',
    ['-c', expect.stringContaining('cp')],
    expect.anything(),
  );

  // Esbuild is still called directly (not via bash)
  const esbuildCall = spawnSyncMock.mock.calls.find(c => c[1]?.includes('--bundle'));
  expect(esbuildCall).toBeDefined();
  expect(esbuildCall![0]).not.toBe('bash');

  spawnSyncMock.mockRestore();
});

test('Local bundling with preCompilation spawns tsc directly', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename.replace('.js', '.ts'),
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    preCompilation: true,
    architecture: Architecture.X86_64,
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // tsc is spawned directly (not via bash -c)
  const tscCall = spawnSyncMock.mock.calls.find(c => {
    const args = c[1] as string[];
    return args?.some(a => a.endsWith('.ts'));
  });
  expect(tscCall).toBeDefined();
  expect(tscCall![0]).not.toBe('bash');
  // Verify compiler options are passed as separate args
  const tscArgs = tscCall![1] as string[];
  expect(tscArgs).toEqual(expect.arrayContaining([
    expect.stringMatching(/--outDir/),
    expect.stringMatching(/--rootDir/),
  ]));

  // esbuild receives the .js file (post-compilation)
  const esbuildCall = spawnSyncMock.mock.calls.find(c => c[1]?.includes('--bundle'));
  expect(esbuildCall).toBeDefined();
  const esbuildArgs = esbuildCall![1] as string[];
  expect(esbuildArgs).toEqual(expect.arrayContaining([
    expect.stringMatching(/\.js$/),
  ]));

  spawnSyncMock.mockRestore();
});

test('Local bundling with preCompilation uses resolved tsc binPath with node', () => {
  detectPackageInstallationMock.mockImplementation((module: string) => module === 'typescript'
    ? { isWorkspacePackage: true, version: '5.9.3', binPath: '/project/node_modules/typescript/bin/tsc' }
    : { isWorkspacePackage: true, version: '0.8.8', binPath: '/project/node_modules/esbuild/bin/esbuild' });
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename.replace('.js', '.ts'),
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    preCompilation: true,
    architecture: Architecture.X86_64,
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingDockerImage });

  const tscCall = spawnSyncMock.mock.calls.find(c => {
    const args = c[1] as string[];
    return args?.some(a => a.endsWith('.ts'));
  });
  expect(tscCall).toBeDefined();
  expect(tscCall![0]).toBe(process.execPath);
  expect((tscCall![1] as string[])[0]).toBe('/project/node_modules/typescript/bin/tsc');

  spawnSyncMock.mockRestore();
});

test.each([
  ['0.8.8', true, false],
  ['5.9.3', true, false],
  ['6.0.3', true, true],
  ['Version 7.0.2', false, true],
])('Local bundling with preCompilation and TypeScript %s (workspace package: %s) passes --ignoreConfig: %s', (tscVersion, isWorkspacePackage, expectIgnoreConfig) => {
  detectPackageInstallationMock.mockImplementation((module: string) => module === 'typescript'
    ? { isWorkspacePackage, version: tscVersion }
    : { isWorkspacePackage: true, version: '0.8.8' });
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename.replace('.js', '.ts'),
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    preCompilation: true,
    architecture: Architecture.X86_64,
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  const tscCall = spawnSyncMock.mock.calls.find(c => (c[1] as string[])?.some(a => a.endsWith('.ts')));
  expect(tscCall).toBeDefined();
  if (expectIgnoreConfig) {
    expect(tscCall![1]).toContain('--ignoreConfig');
  } else {
    expect(tscCall![1]).not.toContain('--ignoreConfig');
  }

  spawnSyncMock.mockRestore();
});

test('Local bundling with shell metacharacters in externalModules does not cause injection', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    externalModules: ['foo & echo PWNED'],
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // The malicious string is passed as a single literal arg to esbuild
  const esbuildCall = spawnSyncMock.mock.calls.find(c => c[1]?.includes('--bundle'));
  expect(esbuildCall).toBeDefined();
  const args = esbuildCall![1] as string[];
  expect(args).toContain('--external:foo & echo PWNED');

  // bash is never invoked (no shell to interpret metacharacters)
  expect(spawnSyncMock).not.toHaveBeenCalledWith(
    'bash',
    expect.anything(),
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
});

test('Local bundling on Windows uses powershell for spawn steps', () => {
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // Esbuild is invoked via powershell with single-quoted args
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'powershell.exe',
    ['-NoProfile', '-Command', expect.stringContaining('--bundle')],
    expect.objectContaining({ cwd: '/project' }),
  );

  // Args are single-quoted (posixShellEscape)
  const psCall = spawnSyncMock.mock.calls.find(c => c[0] === 'powershell.exe' && (c[1] as string[])[2]?.includes('--bundle'));
  expect(psCall).toBeDefined();
  const cmdString = (psCall![1] as string[])[2];
  expect(cmdString).toContain("'--bundle'");
  expect(cmdString).toContain("'--platform=node'");

  // The executable is resolved to an Application so PowerShell cannot select the
  // .ps1 shim, which the AllSigned execution policy refuses. See issue #38439.
  expect(cmdString).toMatch(/^& \(Get-Command '[^']+' -CommandType Application\)\[0\]\.Source /);

  spawnSyncMock.mockRestore();
  osPlatformMock.mockRestore();
});

test('Local bundling on Windows resolves the spawned executable to an Application', () => {
  // A bare command name passed to the PowerShell call operator can resolve to the
  // .ps1 shim (e.g. npm.ps1), which is blocked under an AllSigned execution policy.
  // Resolving with -CommandType Application only matches npm.cmd / npm.exe.
  // See https://github.com/aws/aws-cdk/issues/38439
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);
  jest.spyOn(fs, 'copyFileSync').mockReturnValue();
  jest.spyOn(fs, 'writeFileSync').mockReturnValue();

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  const psCommands = spawnSyncMock.mock.calls
    .filter(c => c[0] === 'powershell.exe')
    .map(c => (c[1] as string[])[2]);
  expect(psCommands.length).toBeGreaterThan(0);

  for (const command of psCommands) {
    // Every spawn resolves its executable rather than invoking a bare name.
    expect(command).toMatch(/^& \(Get-Command '[^']+' -CommandType Application\)\[0\]\.Source/);
    expect(command).not.toMatch(/^& '/);
  }

  // The npm install step is present and goes through the resolved form.
  expect(psCommands.some(c => c.includes('-CommandType Application') && c.includes("'ci'"))).toEqual(true);

  spawnSyncMock.mockRestore();
  osPlatformMock.mockRestore();
});

test('Local bundling on Windows uses cmd for shell steps', () => {
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);

  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    commandHooks: {
      beforeBundling(_inputDir: string, _outputDir: string): string[] {
        return ['echo hello'];
      },
      afterBundling(): string[] {
        return [];
      },
      beforeInstall(): string[] {
        return [];
      },
    },
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // Shell hooks still use cmd on Windows
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'cmd',
    ['/c', 'echo hello'],
    expect.objectContaining({ windowsVerbatimArguments: true }),
  );

  // But esbuild spawn step uses powershell
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'powershell.exe',
    ['-NoProfile', '-Command', expect.stringContaining('--bundle')],
    expect.anything(),
  );

  spawnSyncMock.mockRestore();
  osPlatformMock.mockRestore();
});

test('Local bundling with pnpm uses fs for workspace yaml and cleanup', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);
  const writeFileSyncMock = jest.spyOn(fs, 'writeFileSync').mockReturnValue();
  const copyFileSyncMock = jest.spyOn(fs, 'copyFileSync').mockReturnValue();
  const rmSyncMock = jest.spyOn(fs, 'rmSync').mockReturnValue();

  // Use a real project root with a package.json that contains 'delay'
  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const pnpmProjectRoot = path.dirname(packageLock);
  const pnpmLock = path.join(pnpmProjectRoot, 'pnpm-lock.yaml');

  const bundler = new Bundling(stack, {
    entry: __filename,
    projectRoot: pnpmProjectRoot,
    depsLockFilePath: pnpmLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
  });

  // Mock existsSync to return true only for cleanup paths
  const originalExistsSync = fs.existsSync;
  const existsSyncMock = jest.spyOn(fs, 'existsSync').mockImplementation((p) => {
    if (typeof p === 'string' && (p.includes('.modules.yaml') || p.includes('.cache'))) {
      return true;
    }
    return originalExistsSync(p);
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  // pnpm-workspace.yaml is written
  expect(writeFileSyncMock).toHaveBeenCalledWith('/outdir/pnpm-workspace.yaml', '');
  // .modules.yaml is cleaned up
  expect(rmSyncMock).toHaveBeenCalledWith(
    '/outdir/node_modules/.modules.yaml',
    expect.objectContaining({ force: true }),
  );
  // Install via direct spawn
  expect(spawnSyncMock).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['install']),
    expect.objectContaining({ cwd: '/outdir' }),
  );

  spawnSyncMock.mockRestore();
  writeFileSyncMock.mockRestore();
  copyFileSyncMock.mockRestore();
  existsSyncMock.mockRestore();
  rmSyncMock.mockRestore();
});

test('Docker bundling escapes shell metacharacters in nodeModules dependency versions does not cause injection', () => {
  // A malicious (e.g. transitive) dependency version containing a single quote must not
  // break out of the `echo '...'`.
  const maliciousVersion = "1.0.0' && touch /asset-input/PWNED && echo '";
  jest.spyOn(util, 'extractDependencies').mockReturnValue({ delay: maliciousVersion });

  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  const fromAssetCall = (Code.fromAsset as jest.Mock).mock.calls[0];
  const bashScript: string = fromAssetCall[1].bundling.command[2];

  const shellEscape = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
  const expectedArg = shellEscape(JSON.stringify({ dependencies: { delay: maliciousVersion } }));
  expect(bashScript).toContain(`echo ${expectedArg} > `);

  // The vulnerable (unescaped) breakout sequence must NOT be present.
  expect(bashScript).not.toContain('1.0.0\' && touch');
});

test('Docker bundling escapes shell metacharacters in the nodeModules lock file path', () => {
  jest.spyOn(util, 'extractDependencies').mockReturnValue({ delay: '5.0.0' });

  const pkgRoot = path.join(__dirname, '..');

  // The lock file path flows into `cp <src> ...` via OsCommand.copy
  const depsLockPath = path.join(pkgRoot, '$(touch PWNED)', 'package-lock.json');
  Bundling.bundle(stack, {
    entry: __filename,
    projectRoot: pkgRoot,
    depsLockFilePath: depsLockPath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    nodeModules: ['delay'],
    forceDockerBundling: true,
  });

  const fromAssetCall = (Code.fromAsset as jest.Mock).mock.calls[0];
  const bashScript: string = fromAssetCall[1].bundling.command[2];

  const shellEscape = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
  const src = path.join('/asset-input', path.relative(pkgRoot, depsLockPath));
  expect(bashScript).toContain(`cp ${shellEscape(src)} `);

  // The vulnerable double-quoted rendering (where `$(...)` would execute) must NOT be present.
  expect(bashScript).not.toContain(`cp "${src}"`);
});

function findParentTsConfigPath(dir: string, depth: number = 1, limit: number = 5): string {
  const target = path.join(dir, 'tsconfig.json');
  if (fs.existsSync(target)) {
    return target;
  } else if (depth < limit) {
    return findParentTsConfigPath(path.join(dir, '..'), depth + 1, limit);
  }

  throw new Error(`No \`package.json\` file found within ${depth} parent directories`);
}

test('repeated esbuild arguments use separate shell-escaped Docker arguments', () => {
  const bundler = new Bundling(stack, {
    entry,
    projectRoot,
    depsLockFilePath,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    forceDockerBundling: true,
    esbuildArgs: {
      '--alias': ['first=./path with spaces', "second=./it's second"],
      '--pure': ['console.log', 'console.debug'],
      '--supported': ['bigint=true', 'top-level-await=false'],
      '--conditions': 'first,second',
      '--drop': [],
      '--minify': true,
      '--splitting': false,
    },
  });

  const command = bundler.command[2];
  expect(command).toContain("'--alias:first=./path with spaces'");
  expect(command).toContain("'--alias:second=./it'\\''s second'");
  expect(command).toContain("'--pure:console.log' '--pure:console.debug'");
  expect(command).toContain("'--supported:bigint=true' '--supported:top-level-await=false'");
  expect(command).toContain("'--conditions=first,second'");
  expect(command).not.toContain('--drop');
  expect(command).toContain("'--minify'");
  expect(command).not.toContain('--splitting');
});

test('repeated esbuild arguments are individual values in local spawn', () => {
  const spawnSyncMock = jest.spyOn(child_process, 'spawnSync').mockReturnValue(spawnSyncMockReturnValue);
  const packageLock = path.join(__dirname, '..', 'package-lock.json');
  const bundler = new Bundling(stack, {
    entry: __filename,
    projectRoot: path.dirname(packageLock),
    depsLockFilePath: packageLock,
    runtime: STANDARD_RUNTIME,
    architecture: Architecture.X86_64,
    esbuildArgs: {
      '--alias': ['first=./path with spaces', "second=./it's second"],
      '--pure': ['console.log', 'console.debug'],
      '--supported': ['bigint=true', 'top-level-await=false'],
      '--conditions': 'first,second',
      '--drop': [],
    },
  });

  bundler.local?.tryBundle('/outdir', { image: STANDARD_RUNTIME.bundlingImage });

  const esbuildCall = spawnSyncMock.mock.calls.find(c => c[1]?.includes('--bundle'));
  const args = esbuildCall![1] as string[];
  expect(args).toEqual(expect.arrayContaining([
    '--alias:first=./path with spaces',
    "--alias:second=./it's second",
    '--pure:console.log',
    '--pure:console.debug',
    '--supported:bigint=true',
    '--supported:top-level-await=false',
    '--conditions=first,second',
  ]));
  expect(args.some(arg => arg.startsWith('--drop'))).toBe(false);
});
