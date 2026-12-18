import * as cdk from 'aws-cdk-lib';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';

/*
 * Writes String Set attributes from the state input and from intrinsic functions. Deletes the
 * execution ID from a set with an UpdateItem `DELETE` action (the case in #25693), then reads the
 * item and asserts the stored sets. A second state machine writes and reads a set with JSONata.
 *
 * DynamoDB does not keep the order of the values in a set. The assertions compare one-element
 * sets, count the values of the other sets, and test that `tags` holds `green`.
 *
 * Input of the JSONPath state machine: { "pk": "item-1", "tags": ["red", "green", "blue"], "ownersCsv": "alice", "keep": "keep" }
 * Input of the JSONata state machine: { "pk": "item-2", "tags": ["red", "green", "blue"] }
 */
const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-sfn-tasks-dynamodb-string-set-from-json-path');

const table = new ddb.TableV2(stack, 'Table', {
  partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const key = { pk: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.pk')) };

const putItem = new tasks.DynamoPutItem(stack, 'PutItem', {
  table,
  item: {
    ...key,
    tags: tasks.DynamoAttributeValue.stringSetFromJsonPath('$.tags'),
    listAtTags: tasks.DynamoAttributeValue.fromStringSet(sfn.JsonPath.listAt('$.tags')),
    owners: tasks.DynamoAttributeValue.stringSetFromJsonPath(
      sfn.JsonPath.stringSplit(sfn.JsonPath.stringAt('$.ownersCsv'), ',')),
    workflows: tasks.DynamoAttributeValue.stringSetFromJsonPath(
      sfn.JsonPath.array(sfn.JsonPath.stringAt('$.keep'), sfn.JsonPath.executionId)),
  },
  resultPath: sfn.JsonPath.DISCARD,
});

const releaseSlot = new tasks.DynamoUpdateItem(stack, 'ReleaseSlot', {
  table,
  key,
  updateExpression: 'DELETE workflows :ids',
  expressionAttributeValues: {
    ':ids': tasks.DynamoAttributeValue.stringSetFromJsonPath(sfn.JsonPath.array(sfn.JsonPath.executionId)),
  },
  resultPath: sfn.JsonPath.DISCARD,
});

const getItem = new tasks.DynamoGetItem(stack, 'GetItem', {
  table,
  key,
  consistentRead: true,
  resultSelector: {
    'tagCount.$': 'States.ArrayLength($.Item.tags.SS)',
    'hasGreen.$': "States.ArrayContains($.Item.tags.SS, 'green')",
    'listAtTagCount.$': 'States.ArrayLength($.Item.listAtTags.SS)',
    'owners.$': '$.Item.owners.SS',
    'workflows.$': '$.Item.workflows.SS',
  },
  resultPath: '$.stored',
});

const stateMachine = new sfn.StateMachine(stack, 'StateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(putItem.next(releaseSlot).next(getItem)),
});

const putItemJsonata = tasks.DynamoPutItem.jsonata(stack, 'PutItemJsonata', {
  table,
  item: {
    pk: tasks.DynamoAttributeValue.fromString('{% $states.input.pk %}'),
    tags: tasks.DynamoAttributeValue.stringSetFromJsonata('{% $states.input.tags %}'),
  },
  outputs: '{% $states.input %}',
});

const getItemJsonata = tasks.DynamoGetItem.jsonata(stack, 'GetItemJsonata', {
  table,
  key: { pk: tasks.DynamoAttributeValue.fromString('{% $states.input.pk %}') },
  consistentRead: true,
  outputs: {
    tagCount: '{% $count($states.result.Item.tags.SS) %}',
    hasGreen: "{% 'green' in $states.result.Item.tags.SS %}",
  },
});

const jsonataStateMachine = new sfn.StateMachine(stack, 'JsonataStateMachine', {
  queryLanguage: sfn.QueryLanguage.JSONATA,
  definitionBody: sfn.DefinitionBody.fromChainable(putItemJsonata.next(getItemJsonata)),
});

const integ = new IntegTest(app, 'DynamoStringSetFromJsonPathTest', { testCases: [stack] });

const execution = integ.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: stateMachine.stateMachineArn,
  input: JSON.stringify({ pk: 'item-1', tags: ['red', 'green', 'blue'], ownersCsv: 'alice', keep: 'keep' }),
});
integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn: execution.getAttString('executionArn'),
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
  output: Match.serializedJson(Match.objectLike({
    stored: { tagCount: 3, hasGreen: true, listAtTagCount: 3, owners: ['alice'], workflows: ['keep'] },
  })),
})).waitForAssertions({ totalTimeout: cdk.Duration.minutes(2), interval: cdk.Duration.seconds(5) });

const jsonataExecution = integ.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: jsonataStateMachine.stateMachineArn,
  input: JSON.stringify({ pk: 'item-2', tags: ['red', 'green', 'blue'] }),
});
integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn: jsonataExecution.getAttString('executionArn'),
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
  output: Match.serializedJson(Match.objectLike({ tagCount: 3, hasGreen: true })),
})).waitForAssertions({ totalTimeout: cdk.Duration.minutes(2), interval: cdk.Duration.seconds(5) });

app.synth();
