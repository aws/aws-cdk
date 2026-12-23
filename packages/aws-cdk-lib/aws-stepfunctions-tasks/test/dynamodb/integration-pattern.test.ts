import { Construct } from 'constructs';
import { Annotations, Match } from '../../../assertions';
import * as ddb from '../../../aws-dynamodb';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as tasks from '../../lib';

const WARNING_ID = '@aws-cdk/aws-stepfunctions-tasks:dynamoIntegrationPatternIgnored';

type TaskFactory = (stack: cdk.Stack, integrationPattern?: sfn.IntegrationPattern) => sfn.TaskStateBase;

function tableIn(stack: cdk.Stack): ddb.Table {
  return new ddb.Table(stack, 'Table', {
    partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
  });
}

const key = () => ({ pk: tasks.DynamoAttributeValue.fromString('a') });

/** One row per way to create a task, with the method its resource ARN must name. */
const TASKS: Array<[string, string, TaskFactory]> = [
  ['DynamoGetItem', 'getItem', (stack, integrationPattern) =>
    new tasks.DynamoGetItem(stack, 'Task', { table: tableIn(stack), key: key(), integrationPattern })],
  ['DynamoPutItem', 'putItem', (stack, integrationPattern) =>
    new tasks.DynamoPutItem(stack, 'Task', { table: tableIn(stack), item: key(), integrationPattern })],
  ['DynamoUpdateItem', 'updateItem', (stack, integrationPattern) =>
    new tasks.DynamoUpdateItem(stack, 'Task', { table: tableIn(stack), key: key(), integrationPattern })],
  ['DynamoDeleteItem', 'deleteItem', (stack, integrationPattern) =>
    new tasks.DynamoDeleteItem(stack, 'Task', { table: tableIn(stack), key: key(), integrationPattern })],
  ['DynamoPutItem.jsonPath', 'putItem', (stack, integrationPattern) =>
    tasks.DynamoPutItem.jsonPath(stack, 'Task', { table: tableIn(stack), item: key(), integrationPattern })],
  ['DynamoUpdateItem.jsonata', 'updateItem', (stack, integrationPattern) =>
    tasks.DynamoUpdateItem.jsonata(stack, 'Task', { table: tableIn(stack), key: key(), integrationPattern })],
];

const UNSUPPORTED = [sfn.IntegrationPattern.RUN_JOB, sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN];
const SUPPORTED: Array<[string, sfn.IntegrationPattern | undefined]> = [
  ['no pattern', undefined],
  ['REQUEST_RESPONSE', sfn.IntegrationPattern.REQUEST_RESPONSE],
];

const unsupportedRows = TASKS.flatMap(([name, method, factory]) =>
  UNSUPPORTED.map((pattern) => [name, pattern, method, factory] as const));
const supportedRows = TASKS.flatMap(([name, method, factory]) =>
  SUPPORTED.map(([label, pattern]) => [name, label, pattern, method, factory] as const));

function stackWithFlag(): cdk.Stack {
  const app = new cdk.App({
    context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_REJECT_UNSUPPORTED_INTEGRATION_PATTERN]: true },
  });
  return new cdk.Stack(app, 'Default');
}

function requestResponseResource(method: string) {
  return { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:states:::dynamodb:${method}`]] };
}

function rendered(stack: cdk.Stack, task: sfn.TaskStateBase) {
  return stack.resolve(task.toStateJson());
}

/** The error that fn throws. Fails the test when fn returns. */
function thrownBy(fn: () => unknown): any {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected an error');
}

describe('with the feature flag enabled', () => {
  test.each(unsupportedRows)('fails for %s with %s when the task is created', (_name, pattern, _method, factory) => {
    const stack = stackWithFlag();
    const error = thrownBy(() => factory(stack, pattern));
    expect(error).toBeInstanceOf(cdk.ValidationError);
    expect(error.name).toEqual('DynamoUnsupportedIntegrationPattern');
    expect(error.message).toEqual(
      `integrationPattern "${pattern}" is not supported by the DynamoDB optimized integration, which only supports `
      + '"REQUEST_RESPONSE"; remove integrationPattern, or use CallAwsService with service \'dynamodb\' to wait for a task token',
    );
    expect(error.constructPath).toEqual('Default/Task');
  });

  test.each(supportedRows)('%s with %s renders the request response resource', (_name, _label, pattern, method, factory) => {
    const stack = stackWithFlag();
    const task = factory(stack, pattern);
    expect(rendered(stack, task).Resource).toEqual(requestResponseResource(method));
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('dynamoIntegrationPatternIgnored'));
  });
});

describe('with the feature flag not set', () => {
  test.each(unsupportedRows)('%s with %s adds a warning', (_name, pattern, _method, factory) => {
    const stack = new cdk.Stack();
    factory(stack, pattern);
    Annotations.fromStack(stack).hasWarning('/Default/Task', Match.stringLikeRegexp(
      `^integrationPattern "${pattern}" is ignored\\. The DynamoDB optimized integration only supports REQUEST_RESPONSE, `
      + 'so this task runs with the REQUEST_RESPONSE pattern\\. Remove integrationPattern, or use CallAwsService with '
      + 'service \'dynamodb\' to wait for a task token\\. Set the feature flag '
      + '\'@aws-cdk/aws-stepfunctions-tasks:dynamoRejectUnsupportedIntegrationPattern\' to true to make this an error\\. '
      + `\\[ack: ${WARNING_ID}\\]$`,
    ));
  });

  test.each(unsupportedRows)('%s with %s renders the same state as without a pattern', (_name, pattern, method, factory) => {
    const stack = new cdk.Stack();
    const task = factory(stack, pattern);
    const stackWithoutPattern = new cdk.Stack();
    const taskWithoutPattern = factory(stackWithoutPattern);

    const state = rendered(stack, task);
    expect(state.Resource).toEqual(requestResponseResource(method));
    expect(state).toEqual(rendered(stackWithoutPattern, taskWithoutPattern));
  });

  test.each(supportedRows)('%s with %s adds no warning', (_name, _label, pattern, method, factory) => {
    const stack = new cdk.Stack();
    const task = factory(stack, pattern);
    expect(rendered(stack, task).Resource).toEqual(requestResponseResource(method));
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('dynamoIntegrationPatternIgnored'));
  });

  test('acknowledging the warning removes it', () => {
    const stack = new cdk.Stack();
    new tasks.DynamoPutItem(stack, 'Task', {
      table: tableIn(stack),
      item: key(),
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
    });
    cdk.Annotations.of(stack).acknowledgeWarning(WARNING_ID);
    Annotations.fromStack(stack).hasNoWarning('*', Match.anyValue());
  });
});

test('fails when the feature flag is set on a construct between the stack and the task', () => {
  const stack = new cdk.Stack();
  const table = tableIn(stack);
  const parent = new Construct(stack, 'Parent');
  parent.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_REJECT_UNSUPPORTED_INTEGRATION_PATTERN, true);
  const error = thrownBy(() => new tasks.DynamoPutItem(parent, 'Task', {
    table,
    item: key(),
    integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
  }));
  expect(error).toBeInstanceOf(cdk.ValidationError);
  expect(error.constructPath).toEqual('Default/Parent/Task');
});

test('the feature flag set to false adds the warning and does not throw', () => {
  const app = new cdk.App({
    context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_REJECT_UNSUPPORTED_INTEGRATION_PATTERN]: false },
  });
  const stack = new cdk.Stack(app, 'Default');
  new tasks.DynamoDeleteItem(stack, 'Task', {
    table: tableIn(stack),
    key: key(),
    integrationPattern: sfn.IntegrationPattern.RUN_JOB,
  });
  Annotations.fromStack(stack).hasWarning('/Default/Task', Match.stringLikeRegexp('^integrationPattern "RUN_JOB" is ignored\\.'));
});
