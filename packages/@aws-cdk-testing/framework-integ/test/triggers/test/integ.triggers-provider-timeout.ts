import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { App, Duration, Stack, Validations } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as triggers from 'aws-cdk-lib/triggers';
import { STANDARD_NODEJS_RUNTIME } from '../../config';

/*
 * The handler runs for 16 minutes, longer than the default 15-minute timeout of the
 * trigger provider. The deployment succeeds only if the provider waits for it.
 */

const app = new App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const stack = new Stack(app, 'TriggerProviderTimeoutStack');

// The bundled CloudFormation schema still caps Timeout at 900 seconds
// although AWS Lambda now accepts up to 1,800 seconds.
Validations.of(stack).acknowledge(
  { id: 'CloudFormation-Validate::E3717', reason: 'AWS Lambda supports a timeout of up to 30 minutes' },
);

const queue = new sqs.Queue(stack, 'Queue', {
  encryption: sqs.QueueEncryption.SQS_MANAGED,
});

const handler = new lambda.Function(stack, 'Handler', {
  runtime: STANDARD_NODEJS_RUNTIME,
  handler: 'index.handler',
  timeout: Duration.minutes(20),
  environment: {
    QUEUE_URL: queue.queueUrl,
  },
  code: lambda.Code.fromInline(`
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');
exports.handler = async () => {
  await new Promise((resolve) => setTimeout(resolve, 16 * 60 * 1000));
  await new SQSClient({}).send(new SendMessageCommand({ QueueUrl: process.env.QUEUE_URL, MessageBody: 'finished' }));
};
`),
});
queue.grantSendMessages(handler);

new triggers.Trigger(stack, 'Trigger', {
  handler,
  invocationType: triggers.InvocationType.REQUEST_RESPONSE,
  timeout: Duration.minutes(20),
  providerTimeout: Duration.minutes(20),
});

const integTest = new integ.IntegTest(app, 'TriggerProviderTimeoutTest', {
  testCases: [stack],
});

integTest.assertions.awsApiCall('SQS', 'receiveMessage', {
  QueueUrl: queue.queueUrl,
  WaitTimeSeconds: 20,
}).expect(integ.ExpectedResult.objectLike({
  Messages: [{ Body: 'finished' }],
}));

app.synth();
