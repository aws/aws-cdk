import * as cdk from 'aws-cdk-lib';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { IntegTest, ExpectedResult, Match } from '@aws-cdk/integ-tests-alpha';

/*
 * Two state machines in one stack, each with a CallAwsServiceCrossRegion task. With the
 * `@aws-cdk/aws-stepfunctions-tasks:callAwsServiceCrossRegionDedicatedFunction` feature flag
 * each task has its own function and role, and the function only makes the call its task defines.
 */
const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-stepfunctions-tasks:callAwsServiceCrossRegionDedicatedFunction': true,
  },
});
const stack = new cdk.Stack(app, 'aws-cdk-sfn-call-aws-service-cross-region-isolation-integ');
const targetRegion = 'eu-west-1';

const getCallerIdentity = new tasks.CallAwsServiceCrossRegion(stack, 'GetCallerIdentity', {
  service: 'sts',
  action: 'getCallerIdentity',
  iamResources: ['*'],
  region: targetRegion,
  resultPath: '$.identity',
});
const low = new sfn.StateMachine(stack, 'LowStateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(getCallerIdentity),
});

const getParameter = new tasks.CallAwsServiceCrossRegion(stack, 'GetParameter', {
  service: 'ssm',
  action: 'getParameter',
  parameters: { Name: '/integ/cross-region-isolation' },
  iamResources: [stack.formatArn({
    service: 'ssm',
    region: targetRegion,
    resource: 'parameter',
    resourceName: 'integ/cross-region-isolation',
  })],
  region: targetRegion,
});
new sfn.StateMachine(stack, 'HighStateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(getParameter),
});

const lowFunction = getCallerIdentity.node.findChild('Handler') as lambda.IFunction;
const highFunction = getParameter.node.findChild('Handler') as lambda.IFunction;

const integ = new IntegTest(app, 'CallAwsServiceCrossRegionIsolationTest', {
  testCases: [stack],
});

// The low state machine does not reference the high function
const lowDefinition = integ.assertions.awsApiCall('StepFunctions', 'describeStateMachine', {
  stateMachineArn: low.stateMachineArn,
}).expect(ExpectedResult.objectLike({
  definition: Match.stringLikeRegexp(`^(?![\\s\\S]*${highFunction.functionArn})`),
}));

// The low function refuses the call that only the high task defines
const forbiddenCall = integ.assertions.invokeFunction({
  functionName: lowFunction.functionName,
  payload: JSON.stringify({
    region: targetRegion,
    service: 'ssm',
    action: 'getParameter',
    parameters: { Name: '/integ/cross-region-isolation' },
  }),
}).expect(ExpectedResult.objectLike({
  FunctionError: 'Unhandled',
  Payload: Match.serializedJson(Match.objectLike({
    errorMessage: 'Service "ssm" is not allowed, this function only calls "sts"',
  })),
}));

const lowExecution = integ.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: low.stateMachineArn,
  input: JSON.stringify({}),
});

const lowResult = integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn: lowExecution.getAttString('executionArn'),
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
  output: Match.serializedJson(Match.objectLike({ identity: Match.objectLike({ Account: stack.account }) })),
})).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(2),
  interval: cdk.Duration.seconds(5),
});

lowDefinition.next(forbiddenCall).next(lowExecution).next(lowResult);

app.synth();
