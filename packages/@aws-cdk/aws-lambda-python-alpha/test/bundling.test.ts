
import * as fs from 'fs';
import * as path from 'path';
import { App, AssetStaging, BundlingFileAccess, DockerImage, Stack, SymlinkFollowMode } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Architecture, Code, Runtime } from 'aws-cdk-lib/aws-lambda';
import * as cxapi from 'aws-cdk-lib/cx-api';
import { PythonFunction, PythonLayerVersion } from '../lib';
import { Bundling } from '../lib/bundling';

jest.spyOn(Code, 'fromAsset');
// Stub `DockerImage.fromBuild` for the tests that build a custom bundling image with it, and
// `buildImage()` for the bundling image that PythonFunction builds on demand, so these unit
// tests never run a real `docker build`. (The `child_process` mock below is bypassed
// intermittently in CI.) The spies still record calls, so the assertions below are unaffected.
jest.spyOn(DockerImage, 'fromBuild').mockReturnValue(new DockerImage('cdk-bundling-image-stub'));
jest.spyOn(DockerImage, 'fromBuildV2');
const buildImage = jest.spyOn(DockerImage.prototype, 'buildImage').mockImplementation(() => {});

jest.mock('child_process', () => ({
  spawnSync: jest.fn(() => {
    return {
      status: 0,
      stderr: Buffer.from('stderr'),
      stdout: Buffer.from('sha256:1234567890abcdef'),
      pid: 123,
      output: ['stdout', 'stderr'],
      signal: null,
    };
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

test('Bundling a function without dependencies', () => {
  const entry = path.join(__dirname, 'lambda-handler-nodeps');
  const assetCode = Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
    network: 'host',
  });

  // Correctly bundles
  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output' && cd '/asset-output'",
      ],
    }),
  }));

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(path.join(__dirname, '..', 'lib')), expect.objectContaining({
    buildArgs: expect.objectContaining({
      IMAGE: expect.stringMatching(/build-python/),
    }),
    platform: 'linux/amd64',
    network: 'host',
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
});

test('Bundling a function with requirements.txt', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  const assetCode = Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles
  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output' && cd '/asset-output' && python -m pip install -r requirements.txt -t '/asset-output'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('requirements.txt');
  expect(files).toContain('.ignorelist');
});

test('Bundling a function with requirements.txt using assetExcludes', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  const assetCode = Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
    assetExcludes: ['.ignorelist'],
  });

  // Correctly bundles
  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv --exclude='.ignorelist' '/asset-input/' '/asset-output' && cd '/asset-output' && python -m pip install -r requirements.txt -t '/asset-output'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('requirements.txt');
});

test('quotes assetExcludes entries containing special characters', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
    assetExcludes: ["it's *.log", 'build/**'],
  });

  // Each pattern is passed to rsync as a single argument, with the quote preserved
  // and the glob left unexpanded for rsync to interpret.
  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv --exclude='it'\\''s *.log' --exclude='build/**' '/asset-input/' '/asset-output' && cd '/asset-output' && python -m pip install -r requirements.txt -t '/asset-output'",
      ],
    }),
  }));
});

test('Bundling with requirements.txt installed at the asset-output root', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    architecture: Architecture.X86_64,
  });

  // Correctly bundles with requirements.txt pip installed
  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output' && cd '/asset-output' && python -m pip install -r requirements.txt -t '/asset-output'",
      ],
    }),
  }));
});

test('Bundling a layer with dependencies', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));
});

test('shell-escapes outputPathSuffix containing special characters', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  // Characters like spaces are valid directory names and stay contained within
  // /asset-output, so they are accepted and safely single-quoted for the shell.
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python lib',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python lib' && cd '/asset-output/python lib' && python -m pip install -r requirements.txt -t '/asset-output/python lib'",
      ],
    }),
  }));
});

test('allows safe outputPathSuffix values', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python.v1_2-3/subdir',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python.v1_2-3/subdir' && cd '/asset-output/python.v1_2-3/subdir' && python -m pip install -r requirements.txt -t '/asset-output/python.v1_2-3/subdir'",
      ],
    }),
  }));
});

test('rejects outputPathSuffix that escapes the bundling output directory', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  expect(() => Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: '../asset-input',
  })).toThrow(/outputPathSuffix \(\.\.\/asset-input\) should not escape \/asset-output/);
});

test('rejects outputPathSuffix parent directory', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  expect(() => Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: '..',
  })).toThrow(/outputPathSuffix \(\.\.\) should not escape \/asset-output/);
});

test('rejects outputPathSuffix that points into the bundling input directory', () => {
  const entry = path.join(__dirname, 'lambda-handler');

  expect(() => Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: '../asset-input',
  })).toThrow(/outputPathSuffix \(\.\.\/asset-input\) should not escape \/asset-output/);
});

test('Bundling a python code layer', () => {
  const entry = path.join(__dirname, 'lambda-handler-nodeps');

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python'",
      ],
    }),
  }));
});

test('Bundling a function with pipenv dependencies', () => {
  const entry = path.join(__dirname, 'lambda-handler-pipenv');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && PIPENV_VENV_IN_PROJECT=1 pipenv requirements > requirements.txt && rm -rf .venv && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('Pipfile');
  expect(files).toContain('Pipfile.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('Bundling a function with pipenv dependencies with assetExcludes', () => {
  const entry = path.join(__dirname, 'lambda-handler-pipenv');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
    assetExcludes: ['.ignorefile'],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv --exclude='.ignorefile' '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && PIPENV_VENV_IN_PROJECT=1 pipenv requirements > requirements.txt && rm -rf .venv && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('Pipfile');
  expect(files).toContain('Pipfile.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('Bundling a function with poetry dependencies', () => {
  const entry = path.join(__dirname, 'lambda-handler-poetry');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && poetry export --without-hashes --with-credentials --format requirements.txt --output requirements.txt && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('pyproject.toml');
  expect(files).toContain('poetry.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('Bundling a function with poetry and assetExcludes', () => {
  const entry = path.join(__dirname, 'lambda-handler-poetry');

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
    assetExcludes: ['.ignorefile'],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv --exclude='.ignorefile' '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && poetry export --without-hashes --with-credentials --format requirements.txt --output requirements.txt && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));
});

test('Bundling a function with poetry and no assetExcludes', () => {
  const entry = path.join(__dirname, 'lambda-handler-poetry');

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        expect.not.stringContaining('--exclude'),
      ],
    }),
  }));
});

test('Bundling a function with poetry dependencies, with hashes', () => {
  const entry = path.join(__dirname, 'lambda-handler-poetry');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
    poetryIncludeHashes: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && poetry export --with-credentials --format requirements.txt --output requirements.txt && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('pyproject.toml');
  expect(files).toContain('poetry.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('Bundling a function with poetry dependencies, without urls', () => {
  const entry = path.join(__dirname, 'lambda-handler-poetry');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
    poetryWithoutUrls: true,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && poetry export --without-hashes --without-urls --with-credentials --format requirements.txt --output requirements.txt && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('pyproject.toml');
  expect(files).toContain('poetry.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('Bundling a function with custom bundling image', () => {
  const entry = path.join(__dirname, 'lambda-handler-custom-build');
  const image = DockerImage.fromBuild(path.join(entry));

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_9,
    architecture: Architecture.X86_64,
    outputPathSuffix: 'python',
    image,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      image,
      command: [
        'bash', '-c',
        "rsync -rLv '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && python -m pip install -r requirements.txt -t '/asset-output/python'",
      ],
    }),
  }));

  expect(DockerImage.fromBuild).toHaveBeenCalledTimes(1);
  expect(DockerImage.fromBuild).toHaveBeenCalledWith(expect.stringMatching(entry));
});

test('Bundling with custom build args', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  const testPypi = 'https://test.pypi.org/simple/';
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    buildArgs: { PIP_INDEX_URL: testPypi },
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalledWith(expect.stringMatching(path.join(__dirname, '..', 'lib')), expect.objectContaining({
    buildArgs: expect.objectContaining({
      PIP_INDEX_URL: testPypi,
    }),
  }));
});

test('Bundling with custom environment vars`', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    environment: {
      KEY: 'value',
    },
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      environment: {
        KEY: 'value',
      },
    }),
  }));
});

test('Bundling with volumes from other container', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    volumesFrom: ['777f7dc92da7'],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      volumesFrom: ['777f7dc92da7'],
    }),
  }));
});

test('Bundling with custom volume paths', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    volumes: [{ hostPath: '/host-path', containerPath: '/container-path' }],
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      volumes: [{ hostPath: '/host-path', containerPath: '/container-path' }],
    }),
  }));
});

test('Bundling with custom working directory', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    workingDirectory: '/my-dir',

  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      workingDirectory: '/my-dir',
    }),
  }));
});

test('Bundling with custom user', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    user: 'user:group',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      user: 'user:group',
    }),
  }));
});

test('Bundling with custom securityOpt', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    securityOpt: 'no-new-privileges',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      securityOpt: 'no-new-privileges',
    }),
  }));
});

test('Bundling with custom network', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    network: 'host',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      network: 'host',
    }),
  }));
});

test('Bundling with docker copy variant', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
    bundlingFileAccess: BundlingFileAccess.VOLUME_COPY,
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      bundlingFileAccess: BundlingFileAccess.VOLUME_COPY,
    }),
  }));
});

test('Do not build docker image when the stack does not require bundling', () => {
  const app = new App({ context: { [cxapi.BUNDLING_STACKS]: [] } });
  new PythonFunction(new Stack(app, 'Stack'), 'Function', {
    entry: path.join(__dirname, 'lambda-handler'),
    runtime: Runtime.PYTHON_3_12,
  });

  expect(buildImage).not.toHaveBeenCalled();
});

test('Functions and layers that skip bundling are separate assets', () => {
  const app = new App({ context: { [cxapi.BUNDLING_STACKS]: [] } });
  const stack = new Stack(app, 'Stack');
  const entry = path.join(__dirname, 'lambda-handler');
  for (const runtime of [Runtime.PYTHON_3_12, Runtime.PYTHON_3_13]) {
    new PythonFunction(stack, `Function${runtime.name}`, { entry, runtime });
    new PythonLayerVersion(stack, `Layer${runtime.name}`, { entry, compatibleRuntimes: [runtime] });
  }

  const template = Template.fromStack(stack);
  const keys = [
    ...Object.values(template.findResources('AWS::Lambda::Function')).map((r) => r.Properties.Code.S3Key),
    ...Object.values(template.findResources('AWS::Lambda::LayerVersion')).map((r) => r.Properties.Content.S3Key),
  ];
  expect(keys).toHaveLength(4);
  expect(new Set(keys).size).toEqual(4);
});

test('Does not build the docker image when the bundling options are created', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
  });

  expect(DockerImage.fromBuildV2).toHaveBeenCalled();
  expect(buildImage).not.toHaveBeenCalled();
});

test('Builds the docker image when the asset is bundled', () => {
  const run = jest.spyOn(DockerImage.prototype, 'run').mockImplementation((options) => {
    const output = options?.volumes?.find(v => v.containerPath === AssetStaging.BUNDLING_OUTPUT_DIR);
    if (!output) {
      throw new Error('Expected an output volume');
    }
    fs.writeFileSync(path.join(output.hostPath, 'index.py'), '');
  });

  const code = Bundling.bundle({
    entry: path.join(__dirname, 'lambda-handler'),
    runtime: Runtime.PYTHON_3_12,
  });
  code.bind(new Stack());

  expect(buildImage).toHaveBeenCalled();
  run.mockRestore();
});

test('with command hooks', () => {
  const entry = path.join(__dirname, 'lambda-handler');
  Bundling.bundle({
    entry: entry,
    runtime: Runtime.PYTHON_3_12,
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
    },
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        expect.stringMatching(/^echo hello > \/asset-input\/a.txt && cp \/asset-input\/a.txt \/asset-output && .+ && cp \/asset-input\/b.txt \/asset-output\/txt$/),
      ],
    }),
  }));
});

test('Bundling a function with uv dependencies', () => {
  const entry = path.join(__dirname, 'lambda-handler-uv');

  const assetCode = Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_13,
    outputPathSuffix: 'python',
  });

  expect(Code.fromAsset).toHaveBeenCalledWith(entry, expect.objectContaining({
    followSymlinks: SymlinkFollowMode.BLOCK_EXTERNAL,
    bundling: expect.objectContaining({
      command: [
        'bash', '-c',
        "rsync -rLv --exclude='.python-version' '/asset-input/' '/asset-output/python' && cd '/asset-output/python' && uv export --frozen --no-emit-workspace --no-dev --no-editable -o requirements.txt && uv pip install -r requirements.txt --target '/asset-output/python'",
      ],
    }),
  }));

  const files = fs.readdirSync(assetCode.path);
  expect(files).toContain('index.py');
  expect(files).toContain('pyproject.toml');
  expect(files).toContain('uv.lock');
  // Contains hidden files.
  expect(files).toContain('.ignorefile');
});

test('uv automatic assetExcludes does not mutate caller array', () => {
  const entry = path.join(__dirname, 'lambda-handler-uv');
  const assetExcludes = ['.ignorefile'];

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_13,
    outputPathSuffix: 'python',
    assetExcludes,
  });

  Bundling.bundle({
    entry: path.join(entry, '.'),
    runtime: Runtime.PYTHON_3_13,
    outputPathSuffix: 'python',
    assetExcludes,
  });

  expect(assetExcludes).toEqual(['.ignorefile']);
});
