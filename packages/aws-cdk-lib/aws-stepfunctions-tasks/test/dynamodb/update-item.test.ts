import * as ddb from '../../../aws-dynamodb';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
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

test('UpdateItem task with a String Set from an intrinsic function', () => {
  // WHEN
  const task = new tasks.DynamoUpdateItem(stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('slots') },
    table,
    updateExpression: 'DELETE workflows :ids',
    expressionAttributeValues: {
      ':ids': tasks.DynamoAttributeValue.stringSetFromJsonPath(sfn.JsonPath.array(sfn.JsonPath.executionId)),
    },
  });

  // THEN
  expect(stack.resolve(task.toStateJson())).toEqual({
    Type: 'Task',
    Resource: {
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':states:::dynamodb:updateItem']],
    },
    End: true,
    Parameters: {
      Key: { SOME_KEY: { S: 'slots' } },
      TableName: { Ref: 'mytable0324D45C' },
      ExpressionAttributeValues: { ':ids': { 'SS.$': 'States.Array($$.Execution.Id)' } },
      UpdateExpression: 'DELETE workflows :ids',
    },
  });
});

test('UpdateItem task - using JSONata with a String Set', () => {
  // WHEN
  const task = tasks.DynamoUpdateItem.jsonata(stack, 'UpdateItem', {
    key: { SOME_KEY: tasks.DynamoAttributeValue.fromString('slots') },
    table,
    updateExpression: 'DELETE workflows :ids',
    expressionAttributeValues: {
      ':ids': tasks.DynamoAttributeValue.stringSetFromJsonata('{% $states.input.ids %}'),
    },
  });

  // THEN
  expect(stack.resolve(task.toStateJson())).toEqual({
    Type: 'Task',
    QueryLanguage: 'JSONata',
    Resource: {
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':states:::dynamodb:updateItem']],
    },
    End: true,
    Arguments: {
      Key: { SOME_KEY: { S: 'slots' } },
      TableName: { Ref: 'mytable0324D45C' },
      ExpressionAttributeValues: { ':ids': { SS: '{% $states.input.ids %}' } },
      UpdateExpression: 'DELETE workflows :ids',
    },
  });
});
