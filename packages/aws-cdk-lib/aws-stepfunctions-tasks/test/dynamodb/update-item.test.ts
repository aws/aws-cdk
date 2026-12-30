import { Construct } from 'constructs';
import { Template } from '../../../assertions';
import * as ddb from '../../../aws-dynamodb';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as tasks from '../../lib';

let stack: cdk.Stack;
let table: ddb.Table;

beforeEach(() => {
  // GIVEN
  stack = new cdk.Stack();
  table = new ddb.Table(stack, 'my-table', {
    tableName: 'my-table',
    partitionKey: {
      name: 'name',
      type: ddb.AttributeType.STRING,
    },
  });
});

test('UpdateItem task', () => {
  // WHEN
  const task = new tasks.DynamoUpdateItem(stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('1234') },
    table,
    conditionExpression: 'ForumName <> :f and Subject <> :s',
    expressionAttributeNames: { OTHER_KEY: '#OK' },
    expressionAttributeValues: {
      ':val': tasks.DynamoAttributeValue.numberFromString(sfn.JsonPath.stringAt('$.Item.TotalCount.N')),
    },
    returnConsumedCapacity: tasks.DynamoConsumedCapacity.TOTAL,
    returnItemCollectionMetrics: tasks.DynamoItemCollectionMetrics.SIZE,
    returnValues: tasks.DynamoReturnValues.ALL_NEW,
    updateExpression: 'SET TotalCount = TotalCount + :val',
  });

  // THEN
  expect(stack.resolve(task.toStateJson())).toEqual({
    Type: 'Task',
    Resource: {
      'Fn::Join': [
        '',
        [
          'arn:',
          {
            Ref: 'AWS::Partition',
          },
          ':states:::dynamodb:updateItem',
        ],
      ],
    },
    End: true,
    Parameters: {
      Key: { SOME_KEY: { S: '1234' } },
      TableName: {
        Ref: 'mytable0324D45C',
      },
      ConditionExpression: 'ForumName <> :f and Subject <> :s',
      ExpressionAttributeNames: { OTHER_KEY: '#OK' },
      ExpressionAttributeValues: { ':val': { 'N.$': '$.Item.TotalCount.N' } },
      ReturnConsumedCapacity: 'TOTAL',
      ReturnItemCollectionMetrics: 'SIZE',
      ReturnValues: 'ALL_NEW',
      UpdateExpression: 'SET TotalCount = TotalCount + :val',
    },
  });
});

test('UpdateItem task with a number from a json path', () => {
  // WHEN
  const task = new tasks.DynamoUpdateItem(stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('1234') },
    table,
    expressionAttributeValues: {
      ':viewCount': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.viewCount')),
    },
    updateExpression: 'SET viewCount = :viewCount',
  });

  // THEN
  expect(stack.resolve(task.toStateJson())).toEqual({
    Type: 'Task',
    Resource: {
      'Fn::Join': [
        '',
        [
          'arn:',
          {
            Ref: 'AWS::Partition',
          },
          ':states:::dynamodb:updateItem',
        ],
      ],
    },
    End: true,
    Parameters: {
      Key: { SOME_KEY: { S: '1234' } },
      TableName: {
        Ref: 'mytable0324D45C',
      },
      ExpressionAttributeValues: { ':viewCount': { 'N.$': "States.Format('{}', $.viewCount)" } },
      UpdateExpression: 'SET viewCount = :viewCount',
    },
  });
});

test('UpdateItem task with a number from a json path and the feature flag disabled', () => {
  // GIVEN
  const app = new cdk.App({ context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: false } });
  const flagStack = new cdk.Stack(app, 'Stack');
  const flagTable = new ddb.Table(flagStack, 'my-table', {
    tableName: 'my-table',
    partitionKey: {
      name: 'name',
      type: ddb.AttributeType.STRING,
    },
  });

  // WHEN
  const task = new tasks.DynamoUpdateItem(flagStack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('1234') },
    table: flagTable,
    expressionAttributeValues: {
      ':viewCount': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.viewCount')),
    },
    updateExpression: 'SET viewCount = :viewCount',
  });

  // THEN
  expect(flagStack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
    Parameters: expect.objectContaining({
      ExpressionAttributeValues: { ':viewCount': { 'N.$': '$.viewCount' } },
    }),
  }));
});

test.each([
  ['the task', '{\\"N.$\\":\\"$.viewCount\\"}'],
  ['the state machine', '{\\"N.$\\":\\"States.Format(\'{}\', $.viewCount)\\"}'],
])('UpdateItem task with a number from a json path and the feature flag disabled on a construct that contains only %s', (inFlagOff, expected) => {
  // GIVEN
  const flagOff = new Construct(stack, 'FlagOff');
  flagOff.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING, false);
  const task = new tasks.DynamoUpdateItem(inFlagOff === 'the task' ? flagOff : stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('1234') },
    table,
    expressionAttributeValues: {
      ':viewCount': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.viewCount')),
    },
    updateExpression: 'SET viewCount = :viewCount',
  });

  // WHEN
  new sfn.StateMachine(inFlagOff === 'the state machine' ? flagOff : stack, 'StateMachine', {
    definitionBody: sfn.DefinitionBody.fromChainable(task),
  });

  // THEN
  const stateMachines = Template.fromStack(stack).findResources('AWS::StepFunctions::StateMachine');
  expect(JSON.stringify(Object.values(stateMachines)[0].Properties.DefinitionString)).toContain(expected);
});

test('UpdateItem task - using JSONata', () => {
  // WHEN
  const task = tasks.DynamoUpdateItem.jsonata(stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('1234') },
    table,
    conditionExpression: 'ForumName <> :f and Subject <> :s',
    expressionAttributeNames: { OTHER_KEY: '#OK' },
    expressionAttributeValues: {
      ':val': tasks.DynamoAttributeValue.numberFromString('{% $Item.TotalCount.N %}'),
    },
    returnConsumedCapacity: tasks.DynamoConsumedCapacity.TOTAL,
    returnItemCollectionMetrics: tasks.DynamoItemCollectionMetrics.SIZE,
    returnValues: tasks.DynamoReturnValues.ALL_NEW,
    updateExpression: 'SET TotalCount = TotalCount + :val',
  });

  // THEN
  expect(stack.resolve(task.toStateJson())).toEqual({
    Type: 'Task',
    QueryLanguage: 'JSONata',
    Resource: {
      'Fn::Join': [
        '',
        [
          'arn:',
          {
            Ref: 'AWS::Partition',
          },
          ':states:::dynamodb:updateItem',
        ],
      ],
    },
    End: true,
    Arguments: {
      Key: { SOME_KEY: { S: '1234' } },
      TableName: {
        Ref: 'mytable0324D45C',
      },
      ConditionExpression: 'ForumName <> :f and Subject <> :s',
      ExpressionAttributeNames: { OTHER_KEY: '#OK' },
      ExpressionAttributeValues: { ':val': { N: '{% $Item.TotalCount.N %}' } },
      ReturnConsumedCapacity: 'TOTAL',
      ReturnItemCollectionMetrics: 'SIZE',
      ReturnValues: 'ALL_NEW',
      UpdateExpression: 'SET TotalCount = TotalCount + :val',
    },
  });
});
