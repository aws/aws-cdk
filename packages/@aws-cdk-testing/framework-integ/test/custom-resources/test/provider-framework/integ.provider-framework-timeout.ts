import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { App, CustomResource, Duration, Stack, Validations } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cr from 'aws-cdk-lib/custom-resources';
import { STANDARD_NODEJS_RUNTIME } from '../../../config';

/*
 * The onEvent handler of a synchronous provider runs for 16 minutes on create,
 * longer than the default 15-minute timeout of the framework functions. The
 * custom resource is created only if the framework function waits for it.
 */

const app = new App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const stack = new Stack(app, 'ProviderFrameworkTimeoutStack');

// The bundled CloudFormation schema still caps Timeout at 900 seconds
// although AWS Lambda now accepts up to 1,800 seconds.
Validations.of(stack).acknowledge(
  { id: 'CloudFormation-Validate::E3717', reason: 'AWS Lambda supports a timeout of up to 30 minutes' },
);

const onEvent = new lambda.Function(stack, 'OnEvent', {
  runtime: STANDARD_NODEJS_RUNTIME,
  handler: 'index.handler',
  timeout: Duration.minutes(20),
  code: lambda.Code.fromInline(`
exports.handler = async (event) => {
  if (event.RequestType === 'Create') {
    await new Promise((resolve) => setTimeout(resolve, 16 * 60 * 1000));
  }
  return { Data: { Result: 'finished' } };
};
`),
});

const provider = new cr.Provider(stack, 'Provider', {
  onEventHandler: onEvent,
  frameworkLambdaTimeout: Duration.minutes(20),
});

const resource = new CustomResource(stack, 'Resource', {
  serviceToken: provider.serviceToken,
});

const parameter = new ssm.StringParameter(stack, 'Result', {
  stringValue: resource.getAttString('Result'),
});

const integTest = new integ.IntegTest(app, 'ProviderFrameworkTimeoutTest', {
  testCases: [stack],
});

integTest.assertions.awsApiCall('SSM', 'getParameter', {
  Name: parameter.parameterName,
}).expect(integ.ExpectedResult.objectLike({
  Parameter: { Value: 'finished' },
}));

app.synth();
