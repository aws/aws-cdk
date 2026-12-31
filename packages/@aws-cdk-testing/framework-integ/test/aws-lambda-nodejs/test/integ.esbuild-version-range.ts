import * as path from 'path';
import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { STANDARD_NODEJS_RUNTIME } from '../../config';

const app = new App();
const stack = new Stack(app, 'cdk-integ-lambda-nodejs-esbuild-version-range');

// Bundles in the image that CDK builds, with esbuild installed from a range that contains spaces
const fn = new NodejsFunction(stack, 'Function', {
  entry: path.join(__dirname, 'integ-handlers/ts-handler.ts'),
  runtime: STANDARD_NODEJS_RUNTIME,
  bundling: {
    forceDockerBundling: true,
    esbuildVersion: '>=0.21.0 <0.22.0',
  },
  // Deleted with the stack, unlike the group Lambda creates on the first invoke
  logGroup: new LogGroup(stack, 'LogGroup', {
    retention: RetentionDays.ONE_DAY,
    removalPolicy: RemovalPolicy.DESTROY,
  }),
});

const integ = new IntegTest(app, 'EsbuildVersionRangeTest', { testCases: [stack] });
integ.assertions.invokeFunction({ functionName: fn.functionName })
  .expect(ExpectedResult.objectLike({ StatusCode: 200, ExecutedVersion: '$LATEST', Payload: 'null' }));

app.synth();
