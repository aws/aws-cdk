// disabling update workflow because we don't want to include the assets in the snapshot
// python bundling changes the asset hash pretty frequently
/// !cdk-integ pragma:disable-update-workflow
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { IApiCall } from '@aws-cdk/integ-tests-alpha';
import { IntegTest, ExpectedResult } from '@aws-cdk/integ-tests-alpha';
import type { StackProps } from 'aws-cdk-lib';
import { App, Stack } from 'aws-cdk-lib';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import * as lambda from '../lib';

/*
 * Exercises the local (Docker-less) bundling path across the two Lambda Python
 * base-image tiers and both architectures:
 *
 *   Amazon Linux 2: python3.10, python3.11
 *   Amazon Linux 2023: python3.12, python3.13, python3.14
 *
 * The requirements.txt cases import a native extension. The arm64 Python 3.12
 * cases verify that the default tags and an explicit override select distinct
 * wheels. The lockfile cases exercise actual dependency exports and imports.
 *
 * Host requirements: Python with pip, and a POSIX shell.
 *
 * Stack verification steps:
 * * aws lambda invoke --function-name <deployed fn name> --invocation-type Event --payload '"OK"' response.json
 */

interface MatrixEntry {
  readonly id: string;
  readonly runtime: Runtime;
  readonly architecture: Architecture;
  readonly platformTags?: lambda.PlatformTag[];
  readonly expectedWheelTag?: string;
  readonly fixture?: string;
}

class TestStack extends Stack {
  public readonly functionNames: string[] = [];

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const matrix: MatrixEntry[] = [
      // Amazon Linux 2
      { id: 'al2-py310-x86_64', runtime: Runtime.PYTHON_3_10, architecture: Architecture.X86_64 },
      { id: 'al2-py310-arm64', runtime: Runtime.PYTHON_3_10, architecture: Architecture.ARM_64 },
      { id: 'al2-py311-x86_64', runtime: Runtime.PYTHON_3_11, architecture: Architecture.X86_64 },
      { id: 'al2-py311-arm64', runtime: Runtime.PYTHON_3_11, architecture: Architecture.ARM_64 },

      // Amazon Linux 2023
      { id: 'al2023-py312-x86_64', runtime: Runtime.PYTHON_3_12, architecture: Architecture.X86_64 },
      {
        id: 'al2023-py312-arm64',
        runtime: Runtime.PYTHON_3_12,
        architecture: Architecture.ARM_64,
        expectedWheelTag: 'manylinux_2_28_aarch64',
      },
      { id: 'al2023-py313-x86_64', runtime: Runtime.PYTHON_3_13, architecture: Architecture.X86_64 },
      { id: 'al2023-py313-arm64', runtime: Runtime.PYTHON_3_13, architecture: Architecture.ARM_64 },
      { id: 'al2023-py314-x86_64', runtime: Runtime.PYTHON_3_14, architecture: Architecture.X86_64 },
      { id: 'al2023-py314-arm64', runtime: Runtime.PYTHON_3_14, architecture: Architecture.ARM_64 },

      {
        id: 'tags-override-manylinux2014',
        runtime: Runtime.PYTHON_3_12,
        architecture: Architecture.ARM_64,
        platformTags: [lambda.PlatformTag.MANYLINUX2014],
        expectedWheelTag: 'manylinux2014_aarch64',
      },
      ...['uv', 'poetry', 'pipenv'].map(tool => ({
        id: 'al2023-py312-x86_64-' + tool,
        fixture: 'lambda-handler-' + tool,
        runtime: Runtime.PYTHON_3_12,
        architecture: Architecture.X86_64,
      })),
    ];

    for (const { id: fnId, runtime, architecture, platformTags, expectedWheelTag, fixture = 'lambda-handler-native' } of matrix) {
      const fn = new lambda.PythonFunction(this, `local-${fnId}`, {
        entry: path.join(__dirname, fixture),
        runtime,
        architecture,
        environment: expectedWheelTag ? { EXPECTED_WHEEL_TAG: expectedWheelTag } : undefined,
        bundling: {
          localBundling: { platformTags },
        },
      });
      this.functionNames.push(fn.functionName);
    }

    const layer = new lambda.PythonLayerVersion(this, 'LocalNativeLayer', {
      entry: path.join(__dirname, 'lambda-handler-native'),
      compatibleRuntimes: [Runtime.PYTHON_3_12],
      bundling: { localBundling: {} },
    });
    const fn = new Function(this, 'ImportNativeLayer', {
      runtime: Runtime.PYTHON_3_12,
      handler: 'index.handler',
      layers: [layer],
      code: Code.fromInline([
        'import ujson',
        '',
        'def handler(event, context):',
        '    assert ujson.__file__.startswith("/opt/python/"), ujson.__file__',
        '    return ujson.loads("200")',
      ].join('\n')),
    });
    this.functionNames.push(fn.functionName);
  }
}

// Keep the lockfile exporters off the host Python installation and out of the Lambda assets.
const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-python-integ-'));
process.on('exit', () => fs.rmSync(toolsDir, { recursive: true, force: true }));
execFileSync('python3', ['-m', 'pip', 'install', '--target', toolsDir, 'uv==0.11.0'], { stdio: 'inherit' });
const uvBin = path.join(toolsDir, 'bin');
const envDir = path.join(toolsDir, 'venv');
const envBin = path.join(envDir, 'bin');
const uv = path.join(uvBin, 'uv');
execFileSync(uv, ['venv', '--python', '3.12', '--seed', envDir], { stdio: 'inherit' });
execFileSync(uv, [
  'pip', 'install', '--python', path.join(envBin, 'python'),
  'poetry==2.2.1', 'poetry-plugin-export==1.9.0', 'pipenv==2025.0.4',
], { stdio: 'inherit' });
process.env.PATH = [envBin, uvBin, process.env.PATH].join(path.delimiter);

const app = new App({
  postCliContext: {
    '@aws-cdk/core:defaultCrossStackReferences': 'weak',
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const testCase = new TestStack(app, 'integ-lambda-python-function-local');
const integ = new IntegTest(app, 'lambda-python-function-local', {
  testCases: [testCase],
  stackUpdateWorkflow: false,
});

// Invoke one function at a time to stay within the account's concurrency quota.
let previous: IApiCall | undefined;
for (const functionName of testCase.functionNames) {
  const invoke = integ.assertions.invokeFunction({ functionName });
  invoke.expect(ExpectedResult.objectLike({
    Payload: '200',
  }));
  previous?.next(invoke);
  previous = invoke;
}

app.synth();
