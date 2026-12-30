import { Code, Function } from 'aws-cdk-lib/aws-lambda';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as cdk from 'aws-cdk-lib';
import { LambdaInvoke } from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { STANDARD_NODEJS_RUNTIME } from '../../../config';

/*
 * Invokes a Lambda function with `payloadResponseOnly` and a JSONPath as the payload.
 *
 * The function returns the event it receives, so the execution output shows whether the path
 * was evaluated, and that `resultPath` still adds the result to the complete state input.
 */
const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const stack = new cdk.Stack(app, 'aws-stepfunctions-tasks-lambda-invoke-payload-json-path-integ');

const echo = new Function(stack, 'Echo', {
  code: Code.fromInline('exports.handler = async (event) => ({ received: event });'),
  runtime: STANDARD_NODEJS_RUNTIME,
  handler: 'index.handler',
});

const stateMachine = new sfn.StateMachine(stack, 'StateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(new LambdaInvoke(stack, 'Invoke', {
    lambdaFunction: echo,
    payload: sfn.TaskInput.fromJsonPathAt('$.order'),
    payloadResponseOnly: true,
    resultPath: '$.fn',
  })),
  timeout: cdk.Duration.seconds(30),
});

const test = new IntegTest(app, 'LambdaInvokePayloadJsonPath', {
  testCases: [stack],
});

const order = { id: 'order-1', items: ['a', 'b'] };
const execution = test.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: stateMachine.stateMachineArn,
  input: JSON.stringify({ order, customer: 'customer-1' }),
});

test.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn: execution.getAttString('executionArn'),
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
  output: Match.serializedJson({ order, customer: 'customer-1', fn: { received: order } }),
})).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(2),
});

app.synth();
