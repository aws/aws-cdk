import * as cdk from 'aws-cdk-lib';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';

/*
 * Stores numbers from the state input with DynamoAttributeValue.fromNumber(JsonPath.numberAt(...))
 * in a PutItem item and in UpdateItem expression attribute values, reads the item back with GetItem,
 * and asserts the stored number attributes. countText is a string at the path, unit-count uses
 * bracket notation, and $.meta.unit-id is a path that fromNumber renders as the path itself, which
 * works for a string at the path.
 *
 * Input: { "pk": "item-1", "count": 1234, "price": 19.99, "ratio": 1.5e-7, "countText": "42",
 *          "unit-count": 5, "meta": { "unit-id": "77" }, "viewCount": 7 }
 */
const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-sfn-tasks-dynamodb-number-from-json-path');

const table = new ddb.TableV2(stack, 'Table', {
  partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const key = { pk: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.pk')) };

const putItem = new tasks.DynamoPutItem(stack, 'PutItem', {
  table,
  item: {
    ...key,
    count: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.count')),
    price: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.price')),
    ratio: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.ratio')),
    countText: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.countText')),
    unitCount: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt("$['unit-count']")),
    unitId: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.meta.unit-id')),
  },
  resultPath: sfn.JsonPath.DISCARD,
});

const updateItem = new tasks.DynamoUpdateItem(stack, 'UpdateItem', {
  table,
  key,
  updateExpression: 'SET viewCount = :viewCount',
  expressionAttributeValues: {
    ':viewCount': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.viewCount')),
  },
  resultPath: sfn.JsonPath.DISCARD,
});

const getItem = new tasks.DynamoGetItem(stack, 'GetItem', {
  table,
  key,
  consistentRead: true,
  resultSelector: { 'item.$': '$.Item' },
  resultPath: '$.stored',
});

const stateMachine = new sfn.StateMachine(stack, 'StateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(putItem.next(updateItem).next(getItem)),
});

const integ = new IntegTest(app, 'DynamoNumberFromJsonPathTest', {
  testCases: [stack],
});

const execution = integ.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: stateMachine.stateMachineArn,
  input: JSON.stringify({
    'pk': 'item-1',
    'count': 1234,
    'price': 19.99,
    'ratio': 1.5e-7,
    'countText': '42',
    'unit-count': 5,
    'meta': { 'unit-id': '77' },
    'viewCount': 7,
  }),
});

integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn: execution.getAttString('executionArn'),
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
  output: Match.serializedJson(Match.objectLike({
    stored: {
      item: {
        pk: { S: 'item-1' },
        count: { N: '1234' },
        price: { N: '19.99' },
        ratio: { N: '0.00000015' },
        countText: { N: '42' },
        unitCount: { N: '5' },
        unitId: { N: '77' },
        viewCount: { N: '7' },
      },
    },
  })),
})).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(2),
  interval: cdk.Duration.seconds(5),
});

app.synth();
