import type { SpawnSyncReturns } from 'child_process';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import os from 'os';
import * as path from 'path';
import { DockerImage, FileSystem, SymlinkFollowMode } from 'aws-cdk-lib';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import type { ICommandHooks } from '../lib';
import { PlatformTag } from '../lib';
import { Bundling } from '../lib/bundling';
import { LocalBundling, _resetPythonCache } from '../lib/local-bundling';
import { Packaging } from '../lib/packaging';

jest.mock('child_process', () => ({
  spawnSync: jest.fn(),
}));

const mockedSpawnSync = spawnSync as unknown as jest.Mock;

const OK: SpawnSyncReturns<Buffer> = {
  status: 0,
  stderr: Buffer.from(''),
  stdout: Buffer.from(''),
  pid: 1,
  output: [null, Buffer.from(''), Buffer.from('')] as unknown as SpawnSyncReturns<Buffer>['output'],
  signal: null,
};

function fail(stderr: string, status: number = 1): SpawnSyncReturns<Buffer> {
  return {
    status,
    stderr: Buffer.from(stderr),
    stdout: Buffer.from(''),
    pid: 1,
    output: [null, Buffer.from(''), Buffer.from(stderr)] as unknown as SpawnSyncReturns<Buffer>['output'],
    signal: null,
  };
}

const FIXTURES = path.resolve(__dirname);
const ENTRY_PIP = path.join(FIXTURES, 'lambda-handler');
const ENTRY_NODEPS = path.join(FIXTURES, 'lambda-handler-nodeps');
const ENTRY_PIPENV = path.join(FIXTURES, 'lambda-handler-pipenv');
const ENTRY_POETRY = path.join(FIXTURES, 'lambda-handler-poetry');
const ENTRY_UV = path.join(FIXTURES, 'lambda-handler-uv');

let outputDir: string;
let copyDirectorySpy: jest.SpyInstance;
let osPlatformSpy: jest.SpyInstance;

beforeEach(() => {
  outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'python-local-bundling-test-'));
  mockedSpawnSync.mockReset();
  mockedSpawnSync.mockReturnValue(OK);
  copyDirectorySpy = jest.spyOn(FileSystem, 'copyDirectory').mockImplementation(() => {});
  osPlatformSpy = jest.spyOn(os, 'platform').mockReturnValue('linux');
  _resetPythonCache();
});

afterEach(() => {
  copyDirectorySpy.mockRestore();
  osPlatformSpy.mockRestore();
  fs.rmSync(outputDir, { recursive: true, force: true });
});

function isPythonCmd(cmd: string): boolean {
  return cmd === 'python3' || cmd === 'python';
}

interface BundlingFixtureOverrides {
  readonly entry: string;
  readonly runtime: Runtime;
  readonly architecture: Architecture;
  readonly outputPathSuffix?: string;
  readonly platformTags?: PlatformTag[];
  readonly assetExcludes?: string[];
  readonly environment?: Record<string, string>;
  readonly commandHooks?: ICommandHooks;
}

function makeLocalBundling(opts: BundlingFixtureOverrides): LocalBundling {
  const packaging = Packaging.fromEntry(opts.entry);
  return new LocalBundling({
    entry: opts.entry,
    runtime: opts.runtime,
    architecture: opts.architecture,
    packaging,
    excludes: opts.assetExcludes ?? [],
    outputPathSuffix: opts.outputPathSuffix,
    platformTags: opts.platformTags,
    environment: opts.environment,
    commandHooks: opts.commandHooks,
  });
}

function pipInstallCall(): string[] | undefined {
  const call = mockedSpawnSync.mock.calls.find(
    ([cmd, args]: [string, string[]]) => isPythonCmd(cmd) && args[0] === '-m' && args[1] === 'pip' && args[2] === 'install',
  );
  return call?.[1];
}

function shellCall(command: string): [string, string[]] | undefined {
  return mockedSpawnSync.mock.calls.find(
    ([cmd, args]: [string, string[]]) => (cmd === 'bash' || cmd === 'cmd') && args[1] === command,
  );
}

describe('AL2-base pip path', () => {
  test('PYTHON_3_11 + X86_64 passes the AL2 wheel tags to pip', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(local.tryBundle(outputDir)).toBe(true);

    const args = pipInstallCall();
    expect(args).toBeDefined();
    expect(args).toEqual([
      '-m', 'pip', 'install',
      '-r', 'requirements.txt',
      '--target', '.',
      ...[26, 25, 24, 23, 22, 21, 20, 19, 18, 17].flatMap(minor => ['--platform', `manylinux_2_${minor}_x86_64`]),
      '--platform', 'manylinux2014_x86_64',
      '--python-version', '3.11',
      '--only-binary=:all:',
      '--implementation', 'cp',
      '--abi', 'cp311',
    ]);
  });

  test('PYTHON_3_11 + ARM_64 passes the AL2 wheel tags to pip', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.ARM_64,
    });

    local.tryBundle(outputDir);

    const args = pipInstallCall()!;
    const platformCount = args.filter((a) => a === '--platform').length;
    expect(platformCount).toBe(11);
    expect(args).toEqual(expect.arrayContaining(['--platform', 'manylinux2014_aarch64']));
    expect(args).not.toEqual(expect.arrayContaining(['manylinux2014_x86_64']));
  });
});

describe('AL2023-base pip path', () => {
  test('PYTHON_3_12 + X86_64 passes the AL2023 wheel tags to pip', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_12,
      architecture: Architecture.X86_64,
    });

    local.tryBundle(outputDir);

    const args = pipInstallCall()!;
    const platformIdx1 = args.indexOf('--platform');
    const lastPlatformIdx = args.lastIndexOf('--platform');
    expect(args[platformIdx1 + 1]).toBe('manylinux_2_34_x86_64');
    expect(args[lastPlatformIdx + 1]).toBe('manylinux2014_x86_64');
    expect(args).toEqual(expect.arrayContaining(['--python-version', '3.12']));
    expect(args).toEqual(expect.arrayContaining(['--abi', 'cp312']));
  });

  test('PYTHON_3_13 + ARM_64 passes the AL2023 wheel tags to pip', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_13,
      architecture: Architecture.ARM_64,
    });

    local.tryBundle(outputDir);

    const args = pipInstallCall()!;
    const platformIdx1 = args.indexOf('--platform');
    const lastPlatformIdx = args.lastIndexOf('--platform');
    expect(args[platformIdx1 + 1]).toBe('manylinux_2_34_aarch64');
    expect(args[lastPlatformIdx + 1]).toBe('manylinux2014_aarch64');
    expect(args).toEqual(expect.arrayContaining(['--python-version', '3.13']));
    expect(args).toEqual(expect.arrayContaining(['--abi', 'cp313']));
  });
});

describe('parametrized sweeps', () => {
  test.each([
    [Architecture.X86_64, 'manylinux2014_x86_64'],
    [Architecture.ARM_64, 'manylinux2014_aarch64'],
  ])('PYTHON_3_9 + %s -> %s', (arch, tag) => {
    const local = makeLocalBundling({ entry: ENTRY_PIP, runtime: Runtime.PYTHON_3_9, architecture: arch });
    local.tryBundle(outputDir);
    const args = pipInstallCall()!;
    expect(args).toEqual(expect.arrayContaining(['--platform', tag]));
  });

  test.each([
    [Runtime.PYTHON_3_7, '3.7', 'cp37m'],
    [Runtime.PYTHON_3_11, '3.11', 'cp311'],
    [Runtime.PYTHON_3_12, '3.12', 'cp312'],
    [Runtime.PYTHON_3_13, '3.13', 'cp313'],
    [Runtime.PYTHON_3_14, '3.14', 'cp314'],
  ])('%s passes --python-version=%s and --abi=%s (plus --only-binary=:all:)', (runtime, pyVersion, abi) => {
    const local = makeLocalBundling({ entry: ENTRY_PIP, runtime, architecture: Architecture.X86_64 });
    local.tryBundle(outputDir);
    const args = pipInstallCall()!;
    expect(args).toEqual(expect.arrayContaining(['--python-version', pyVersion]));
    expect(args).toEqual(expect.arrayContaining(['--abi', abi]));
    // Invariant: every cell must pass --only-binary=:all: so source-only
    // distributions are rejected (they'd be built against the host, not the
    // Lambda runtime).
    expect(args).toContain('--only-binary=:all:');
  });
});

test('local bundling receives the effective excludes, platform tags, and environment', () => {
  const environment = { PIP_INDEX_URL: 'https://example.test/simple' };
  const buildImage = jest.spyOn(DockerImage, 'fromBuildV2');
  const hostEnvironment = jest.replaceProperty(process, 'env', {
    ...process.env,
    PIP_INDEX_URL: 'https://host.example/simple',
    CDK_TEST_HOST_ENV: 'host-value',
  });
  const beforeBundling = jest.fn(() => ['echo before']);
  const afterBundling = jest.fn(() => ['echo after']);
  try {
    const bundling = new Bundling({
      entry: ENTRY_UV,
      runtime: Runtime.PYTHON_3_11,
      localBundling: {
        platformTags: [PlatformTag.MANYLINUX2014],
        additionalPlatformTags: [PlatformTag.manylinuxGlibc2(26)],
      },
      environment,
      assetExcludes: ['.ignorefile'],
      commandHooks: { beforeBundling, afterBundling },
    });

    expect(bundling.image.image).toBe(Runtime.PYTHON_3_11.bundlingImage.image);
    expect(buildImage).not.toHaveBeenCalled();
    expect(bundling.local!.tryBundle(outputDir, bundling)).toBe(true);
    expect(copyDirectorySpy).toHaveBeenCalledWith(ENTRY_UV, outputDir, expect.objectContaining({
      exclude: ['.ignorefile', '.python-version'],
    }));
    const pipArgs = pipInstallCall()!;
    expect(pipArgs.filter((_, index) => pipArgs[index - 1] === '--platform')).toEqual([
      'manylinux2014_x86_64', 'manylinux_2_26_x86_64',
    ]);
    for (const hook of [beforeBundling, afterBundling]) {
      expect(hook).toHaveBeenNthCalledWith(1, '/asset-input', '/asset-output');
      expect(hook).toHaveBeenNthCalledWith(2, ENTRY_UV, outputDir);
    }
    for (const [, , options] of mockedSpawnSync.mock.calls) {
      expect(options.env.PIP_INDEX_URL).toBe(environment.PIP_INDEX_URL);
      expect(options.env.CDK_TEST_HOST_ENV).toBe('host-value');
    }
    expect(shellCall('echo before')).toBeDefined();
    expect(shellCall('echo after')).toBeDefined();
    expect(shellCall(Packaging.withUv().exportCommand!)).toBeDefined();
  } finally {
    hostEnvironment.restore();
    buildImage.mockRestore();
  }
});

describe('platformTags override', () => {
  test('user tags fully replace the defaults', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_12,
      architecture: Architecture.X86_64,
      platformTags: [PlatformTag.manylinuxGlibc2(24)],
    });

    local.tryBundle(outputDir);

    const args = pipInstallCall()!;
    const platformValues = args.reduce<string[]>((acc, value, idx) => {
      if (args[idx - 1] === '--platform') acc.push(value);
      return acc;
    }, []);
    expect(platformValues).toEqual(['manylinux_2_24_x86_64']);
  });
});

describe('dependency managers', () => {
  test.each([
    [ENTRY_PIPENV, 'pipenv requirements', ['PIPENV_VENV_IN_PROJECT=1', '> requirements.txt', 'rm -rf .venv']],
    [ENTRY_POETRY, 'poetry export', ['--without-hashes', '--format requirements.txt', '--output requirements.txt']],
    [ENTRY_UV, 'uv export', ['--frozen', '-o requirements.txt']],
  ])('%s runs its export before pip install', (entry, exportCommand, expectedArgs) => {
    const local = makeLocalBundling({
      entry,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });
    local.tryBundle(outputDir);

    const calls = mockedSpawnSync.mock.calls;
    const exportIdx = calls.findIndex(([, args]) => args[1]?.includes(exportCommand));
    const pipInstallIdx = calls.findIndex(([cmd, args]) => isPythonCmd(cmd) && args[2] === 'install');
    expect(exportIdx).toBeGreaterThanOrEqual(0);
    expect(pipInstallIdx).toBeGreaterThan(exportIdx);
    for (const arg of expectedArgs) {
      expect(calls[exportIdx][1][1]).toContain(arg);
    }
  });

  test.each([
    [{ poetryIncludeHashes: true }, 'poetry export'],
    [{ poetryWithoutUrls: true }, 'poetry export --without-hashes --without-urls'],
    [{ poetryIncludeHashes: true, poetryWithoutUrls: true }, 'poetry export --without-urls'],
  ])('local Poetry export honors %j', (options, command) => {
    const bundling = new Bundling({
      entry: ENTRY_POETRY,
      runtime: Runtime.PYTHON_3_11,
      localBundling: {},
      ...options,
    });
    bundling.local!.tryBundle(outputDir, bundling);

    expect(shellCall(`${command} --with-credentials --format requirements.txt --output requirements.txt`)).toBeDefined();
  });

  test('no deps: pip install is not called', () => {
    const local = makeLocalBundling({
      entry: ENTRY_NODEPS,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });
    local.tryBundle(outputDir);

    expect(pipInstallCall()).toBeUndefined();
    const pythonCalls = mockedSpawnSync.mock.calls.filter(([cmd]) => isPythonCmd(cmd));
    expect(pythonCalls).toHaveLength(1);
    expect(pythonCalls[0][1]).toEqual(['-m', 'pip', '--version']);
  });
});

describe('command hooks', () => {
  test('beforeBundling runs before pip install, afterBundling runs after', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      commandHooks: {
        beforeBundling: () => ['echo before'],
        afterBundling: () => ['echo after'],
      },
    });
    local.tryBundle(outputDir);

    const calls = mockedSpawnSync.mock.calls;
    const beforeIdx = calls.findIndex(([cmd, args]) => (cmd === 'bash' || cmd === 'cmd') && args[1] === 'echo before');
    const afterIdx = calls.findIndex(([cmd, args]) => (cmd === 'bash' || cmd === 'cmd') && args[1] === 'echo after');
    const pipInstallIdx = calls.findIndex(([cmd, args]) => isPythonCmd(cmd) && args[2] === 'install');

    expect(beforeIdx).toBeGreaterThanOrEqual(0);
    expect(afterIdx).toBeGreaterThanOrEqual(0);
    expect(beforeIdx).toBeLessThan(pipInstallIdx);
    expect(afterIdx).toBeGreaterThan(pipInstallIdx);
  });

  test('multiple hook commands are joined with && into a single shell invocation', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      commandHooks: {
        beforeBundling: () => ['cd subdir', 'echo nested'],
        afterBundling: () => [],
      },
    });
    local.tryBundle(outputDir);

    const joined = shellCall('cd subdir && echo nested');
    expect(joined).toBeDefined();
    expect(shellCall('cd subdir')).toBeUndefined();
    expect(shellCall('echo nested')).toBeUndefined();
  });

  test('hooks receive both paths and run from the input then the staged output', () => {
    const beforeBundling = jest.fn(() => ['echo before']);
    const afterBundling = jest.fn(() => ['echo after']);
    const targetDir = path.join(outputDir, 'python', 'lib');
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      outputPathSuffix: 'python/lib',
      commandHooks: { beforeBundling, afterBundling },
    });
    local.tryBundle(outputDir);

    expect(beforeBundling).toHaveBeenCalledWith(ENTRY_PIP, targetDir);
    expect(afterBundling).toHaveBeenCalledWith(ENTRY_PIP, targetDir);
    const before = shellCall('echo before')!;
    const after = shellCall('echo after')!;
    const beforeOpts = mockedSpawnSync.mock.calls.find(
      ([cmd, args]) => (cmd === 'bash' || cmd === 'cmd') && args[1] === 'echo before',
    )![2];
    const afterOpts = mockedSpawnSync.mock.calls.find(
      ([cmd, args]) => (cmd === 'bash' || cmd === 'cmd') && args[1] === 'echo after',
    )![2];
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(beforeOpts.cwd).toBe(ENTRY_PIP);
    expect(afterOpts.cwd).toBe(targetDir);
  });

  test('beforeBundling generated files are copied with asset exclusions', () => {
    const entry = path.join(outputDir, 'entry');
    fs.mkdirSync(entry);
    copyDirectorySpy.mockRestore();
    mockedSpawnSync.mockImplementation((cmd, _args, options) => {
      if (cmd === 'bash') {
        fs.writeFileSync(path.join(options.cwd, 'generated.py'), 'generated');
        fs.writeFileSync(path.join(options.cwd, 'ignored.txt'), 'ignored');
      }
      return OK;
    });
    const local = makeLocalBundling({
      entry,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      assetExcludes: ['ignored.txt'],
      commandHooks: {
        beforeBundling: () => ['generate'],
        afterBundling: () => [],
      },
    });
    const target = path.join(outputDir, 'bundle');
    local.tryBundle(target);

    expect(fs.readFileSync(path.join(target, 'generated.py'), 'utf8')).toBe('generated');
    expect(fs.existsSync(path.join(target, 'ignored.txt'))).toBe(false);
  });

  test('rejects an external symlink created by beforeBundling before copying', () => {
    const entry = path.join(outputDir, 'entry');
    const outside = path.join(outputDir, 'outside');
    fs.mkdirSync(entry);
    fs.mkdirSync(outside);
    mockedSpawnSync.mockImplementation((cmd, _args, options) => {
      if (cmd === 'bash') {
        fs.symlinkSync(outside, path.join(options.cwd, 'escape'), 'junction');
      }
      return OK;
    });
    const local = makeLocalBundling({
      entry,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      commandHooks: { beforeBundling: () => ['link'], afterBundling: () => [] },
    });

    expect(() => local.tryBundle(path.join(outputDir, 'bundle')))
      .toThrow(/symbolic link .*escape.*outside the entry directory/);
    expect(copyDirectorySpy).not.toHaveBeenCalled();
  });

  test('Windows host uses cmd /c instead of bash -c', () => {
    osPlatformSpy.mockReturnValue('win32');

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      commandHooks: {
        beforeBundling: () => ['echo hi'],
        afterBundling: () => [],
      },
    });
    local.tryBundle(outputDir);

    const bashCall = mockedSpawnSync.mock.calls.find(
      ([cmd, args]) => cmd === 'bash' && args[1] === 'echo hi',
    );
    const cmdCall = mockedSpawnSync.mock.calls.find(
      ([cmd, args]) => cmd === 'cmd' && args[0] === '/c' && args[1] === 'echo hi',
    );
    expect(bashCall).toBeUndefined();
    expect(cmdCall?.[2]).toEqual(expect.objectContaining({
      cwd: ENTRY_PIP,
      windowsVerbatimArguments: true,
    }));
  });
});

describe('python binary resolution', () => {
  test('prefers python3 when available', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });
    local.tryBundle(outputDir);

    const probe = mockedSpawnSync.mock.calls[0];
    expect(probe[0]).toBe('python3');
    const pipInstall = mockedSpawnSync.mock.calls.find(
      ([, args]) => args[0] === '-m' && args[1] === 'pip' && args[2] === 'install',
    )!;
    expect(pipInstall[0]).toBe('python3');
  });

  test('reuses the default interpreter but probes again with an overridden PATH', () => {
    const options = { entry: ENTRY_PIP, runtime: Runtime.PYTHON_3_11, architecture: Architecture.X86_64 };
    const local = makeLocalBundling(options);
    local.tryBundle(outputDir);
    local.tryBundle(outputDir);

    const probes = () => mockedSpawnSync.mock.calls.filter(([, args]) => args[2] === '--version');
    expect(probes()).toHaveLength(1);

    const environment = { PATH: 'custom-python-bin' };
    makeLocalBundling({ ...options, environment }).tryBundle(outputDir);
    expect(probes()).toHaveLength(2);
    expect(probes()[1][2].env.PATH).toBe(environment.PATH);
  });

  const failedProbes: [string, SpawnSyncReturns<Buffer>][] = [
    ['pip exits with an error', fail('No module named pip')],
    ['the executable cannot be launched', {
      ...OK,
      status: null,
      error: Object.assign(new Error('spawnSync ENOENT'), { code: 'ENOENT' }),
    }],
  ];

  test.each(failedProbes)('falls back to python when the python3 probe fails (%s)', (_reason, failure) => {
    mockedSpawnSync.mockReturnValueOnce(failure);
    mockedSpawnSync.mockReturnValue(OK);

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });
    local.tryBundle(outputDir);

    const probes = mockedSpawnSync.mock.calls.filter(
      ([, args]) => args[0] === '-m' && args[1] === 'pip' && args[2] === '--version',
    );
    expect(probes.map(([cmd]) => cmd)).toEqual(['python3', 'python']);

    const pipInstall = mockedSpawnSync.mock.calls.find(
      ([, args]) => args[0] === '-m' && args[1] === 'pip' && args[2] === 'install',
    )!;
    expect(pipInstall[0]).toBe('python');
  });

  test.each(failedProbes)('reports both failed Python probes (%s)', (_reason, failure) => {
    mockedSpawnSync.mockReturnValue(failure);

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(() => local.tryBundle(outputDir)).toThrow(expect.objectContaining({ name: 'PythonLocalBundlingPythonMissing', message: expect.stringMatching(/python3:.*python:/s) }));
  });
});

test.each([false, true])('removes the generated Poetry requirements after bundling (pip failure: %s)', pipFails => {
  const targetDir = path.join(outputDir, 'python');
  const requirements = path.join(targetDir, 'requirements.txt');
  mockedSpawnSync.mockImplementation((_cmd: string, args: string[], options: { cwd: string }) => {
    if (args[1] === Packaging.withPoetry().exportCommand) {
      expect(options.cwd).toBe(targetDir);
      fs.writeFileSync(path.join(options.cwd, 'requirements.txt'), '--index-url https://user:placeholder@example.test/simple');
    }
    if (args[2] === 'install') {
      expect(fs.existsSync(requirements)).toBe(true);
      if (pipFails) {
        return fail('pip install failed');
      }
    }
    return OK;
  });
  const local = makeLocalBundling({
    entry: ENTRY_POETRY,
    outputPathSuffix: 'python',
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
  });
  if (pipFails) {
    expect(() => local.tryBundle(outputDir)).toThrow(/pip install failed/);
  } else {
    expect(local.tryBundle(outputDir)).toBe(true);
  }
  expect(fs.existsSync(requirements)).toBe(false);
});

describe('Windows export guard', () => {
  test.each([
    ['pipenv', ENTRY_PIPENV],
    ['poetry', ENTRY_POETRY],
    ['uv', ENTRY_UV],
  ])('fails fast on Windows for %s projects', (_name, entry) => {
    osPlatformSpy.mockReturnValue('win32');

    const local = makeLocalBundling({
      entry,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(() => local.tryBundle(outputDir)).toThrow(/Windows does not support pipenv\/poetry\/uv/i);
  });

  test('plain requirements.txt projects still work on Windows', () => {
    osPlatformSpy.mockReturnValue('win32');

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(local.tryBundle(outputDir)).toBe(true);
    expect(copyDirectorySpy).toHaveBeenCalledWith(ENTRY_PIP, outputDir, expect.anything());
    expect(pipInstallCall()).toEqual(expect.arrayContaining(['install', '-r', 'requirements.txt', '--target', '.']));
  });
});

describe('validation', () => {
  test.each(['..', '../escape', path.resolve(os.tmpdir(), 'outside-bundling')])(
    'rejects output suffix %s before writing outside staging',
    outputPathSuffix => {
      const local = makeLocalBundling({
        entry: ENTRY_PIP,
        runtime: Runtime.PYTHON_3_11,
        architecture: Architecture.X86_64,
        outputPathSuffix,
      });
      expect(() => local.tryBundle(outputDir)).toThrow(/outputPathSuffix should not escape the local bundling output directory/);
      expect(copyDirectorySpy).not.toHaveBeenCalled();
      expect(mockedSpawnSync).not.toHaveBeenCalled();
    },
  );

  test('non-Python runtime throws at construction', () => {
    expect(() => makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.NODEJS_20_X,
      architecture: Architecture.X86_64,
    })).toThrow(/only Python runtimes/i);
  });

  test('unsupported architecture throws at construction', () => {
    expect(() => makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.custom('weird', 'linux/mips64'),
    })).toThrow(/linux\/mips64/);
  });

  test.each([
    { tags: [], error: /at least one Linux platform tag/ },
    { tags: ['macosx_11_0_arm64'], error: /is not a glibc-compatible Linux tag/ },
    { tags: ['musllinux_1_2_aarch64'], error: /is not a glibc-compatible Linux tag/ },
  ])('fails with platform tags $tags', ({ tags, error }) => {
    expect(() => makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.ARM_64,
      platformTags: tags.map(tag => new PlatformTag(tag)),
    })).toThrow(error);
  });

  test.each([
    [Architecture.ARM_64, 'manylinux_2_28_aarch64', 'manylinux_2_28_x86_64'],
    [Architecture.X86_64, 'manylinux2014_x86_64', 'manylinux2014_aarch64'],
    [Architecture.X86_64, 'manylinux2014_x86_64', 'manylinux2014_i686'],
  ])('rejects a conflicting platform tag for %s', (architecture, validTag, invalidTag) => {
    expect(() => makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_12,
      architecture,
      platformTags: [new PlatformTag(validTag), new PlatformTag(invalidTag)],
    })).toThrow(new RegExp(invalidTag + '.*' + architecture.name));
  });

  test.each([
    [Runtime.PYTHON_3_7, 'manylinux_2_18_x86_64', 'platformTags'],
    [Runtime.PYTHON_3_11, 'manylinux_2_28_x86_64', 'platformTags'],
    [Runtime.PYTHON_3_12, 'manylinux_2_35_x86_64', 'additionalPlatformTags'],
  ])('rejects %s tags that require a newer glibc (%s)', (runtime, tag, option) => {
    expect(() => new Bundling({
      entry: ENTRY_PIP,
      runtime,
      localBundling: { [option]: [new PlatformTag(tag)] },
    })).toThrow(/requires a newer glibc/);
  });

  test('appends extra platform tags after the runtime defaults', () => {
    const bundling = new Bundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_12,
      architecture: Architecture.ARM_64,
      localBundling: { additionalPlatformTags: [PlatformTag.LINUX] },
    });
    expect(bundling.local!.tryBundle(outputDir, bundling)).toBe(true);
    const pipArgs = pipInstallCall()!;
    const tags = pipArgs.filter((_, index) => pipArgs[index - 1] === '--platform');
    expect(tags[0]).toBe('manylinux_2_34_aarch64');
    expect(tags.slice(-2)).toEqual(['manylinux2014_aarch64', 'linux_aarch64']);
  });

  test('explicit platform tags bypass validation for the default architecture mapping', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.custom('weird', 'linux/mips64'),
      platformTags: [new PlatformTag('linux_mips64')],
    });
    expect(local.tryBundle(outputDir)).toBe(true);
    expect(pipInstallCall()).toEqual(expect.arrayContaining(['--platform', 'linux_mips64']));
  });
});

describe('subprocess failures', () => {
  test('pip probe failure throws PythonLocalBundlingPythonMissing', () => {
    mockedSpawnSync.mockReturnValue(fail('command not found', 127));

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(() => local.tryBundle(outputDir)).toThrow(expect.objectContaining({ name: 'PythonLocalBundlingPythonMissing', message: expect.stringMatching(/python3:.*python:/s) }));
    expect(mockedSpawnSync).toHaveBeenCalledTimes(2);
  });

  test('pip install failure surfaces stderr', () => {
    mockedSpawnSync.mockReturnValueOnce(OK).mockReturnValueOnce(fail('ERROR: No matching distribution found for foobar'));

    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(() => local.tryBundle(outputDir)).toThrow(/No matching distribution found for foobar/);
  });

  test('pipenv missing fails with the export command in the error message', () => {
    mockedSpawnSync.mockReturnValueOnce(OK);
    mockedSpawnSync.mockReturnValueOnce(fail('pipenv: command not found', 127));

    const local = makeLocalBundling({
      entry: ENTRY_PIPENV,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
    });

    expect(() => local.tryBundle(outputDir)).toThrow(/bash -c .*pipenv requirements/);
  });
});

test('fails when a source symlink resolves outside the entry', () => {
  const entry = path.join(outputDir, 'entry');
  fs.mkdirSync(entry);
  const sibling = path.join(outputDir, 'entry-other');
  fs.mkdirSync(sibling);
  fs.symlinkSync(sibling, path.join(entry, 'outside'), 'junction');

  const options = {
    entry,
    runtime: Runtime.PYTHON_3_11,
    architecture: Architecture.X86_64,
  };
  expect(() => makeLocalBundling(options)).toThrow(/symbolic link .*outside the entry directory/);
  expect(() => makeLocalBundling({ ...options, assetExcludes: ['outside'] })).not.toThrow();
});

test('accepts an excluded dangling virtual environment symlink', () => {
  const entry = path.join(outputDir, 'entry');
  fs.mkdirSync(entry);
  fs.symlinkSync(path.join(outputDir, 'missing-venv'), path.join(entry, '.venv'), 'junction');

  expect(() => makeLocalBundling({
    entry,
    runtime: Runtime.PYTHON_3_11,
    architecture: Architecture.X86_64,
    assetExcludes: ['.venv'],
  })).not.toThrow();
});

test('accepts symlinks that stay inside the entry, including a directory cycle', () => {
  const entry = path.join(outputDir, 'entry');
  const pkg = path.join(entry, 'pkg');
  fs.mkdirSync(pkg, { recursive: true });
  fs.symlinkSync(pkg, path.join(entry, 'alias'), 'junction');
  fs.symlinkSync(entry, path.join(pkg, 'loop'), 'junction');

  expect(() => makeLocalBundling({
    entry,
    runtime: Runtime.PYTHON_3_11,
    architecture: Architecture.X86_64,
  })).not.toThrow();
});

test('fails when a link escapes through an included alias of an excluded directory', () => {
  const entry = path.join(outputDir, 'entry');
  const pkg = path.join(entry, 'pkg');
  const outside = path.join(outputDir, 'entry-other');
  fs.mkdirSync(pkg, { recursive: true });
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(pkg, 'out'), 'junction');
  fs.symlinkSync(pkg, path.join(entry, 'alias'), 'junction');

  expect(() => makeLocalBundling({
    entry,
    runtime: Runtime.PYTHON_3_11,
    architecture: Architecture.X86_64,
    assetExcludes: ['pkg'],
  })).toThrow(/symbolic link .*alias.*outside the entry directory/);
});

describe('assetExcludes', () => {
  test('excludes are forwarded to FileSystem.copyDirectory', () => {
    const local = makeLocalBundling({
      entry: ENTRY_PIP,
      runtime: Runtime.PYTHON_3_11,
      architecture: Architecture.X86_64,
      assetExcludes: ['.ignorelist'],
    });
    local.tryBundle(outputDir);

    expect(copyDirectorySpy).toHaveBeenCalledTimes(1);
    const [src, dest, options] = copyDirectorySpy.mock.calls[0];
    expect(src).toBe(ENTRY_PIP);
    expect(dest).toBe(outputDir);
    expect(options.exclude).toEqual(['.ignorelist']);
    expect(options.follow).toBe(SymlinkFollowMode.ALWAYS);
  });
});
