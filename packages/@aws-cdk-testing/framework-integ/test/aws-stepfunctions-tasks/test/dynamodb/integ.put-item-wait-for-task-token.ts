import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as cdk from 'aws-cdk-lib';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';

/*
 * The DynamoDB tasks support only the Request Response integration pattern. This test deploys the
 * README alternative for waiting on a task token: CallAwsService with the AWS SDK integration for
 * DynamoDB, which puts an item with the task token and waits. A DynamoGetItem task with an explicit
 * REQUEST_RESPONSE pattern follows it.
 *
 * Stack verification steps:
 * 1. Start an execution with the input {"pk": "integ-33748"}.
 * 2. The item integ-33748 appears in the table, with the task token in its TaskToken attribute.
 * 3. The execution is still RUNNING: the CallAwsService task waits for the task token.
 * 4. SendTaskSuccess with that task token.
 * 5. The execution SUCCEEDED.
 */
class TestStack extends cdk.Stack {
  public readonly table: ddb.Table;
  public readonly stateMachine: sfn.StateMachine;

  constructor(scope: cdk.App, id: string, props: cdk.StackProps = {}) {
    super(scope, id, props);

    this.table = new ddb.Table(this, 'Table', {
      partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const putItemAndWait = new tasks.CallAwsService(this, 'PutItemAndWait', {
      service: 'dynamodb',
      action: 'putItem',
      parameters: {
        TableName: this.table.tableName,
        Item: {
          pk: { S: sfn.JsonPath.stringAt('$.pk') },
          TaskToken: { S: sfn.JsonPath.taskToken },
        },
      },
      iamResources: [this.table.tableArn],
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      resultPath: '$.Callback',
      taskTimeout: sfn.Timeout.duration(cdk.Duration.minutes(5)),
    });

    const getItem = new tasks.DynamoGetItem(this, 'GetItem', {
      table: this.table,
      key: { pk: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.pk')) },
      integrationPattern: sfn.IntegrationPattern.REQUEST_RESPONSE,
      resultPath: '$.GetItem',
    });

    this.stateMachine = new sfn.StateMachine(this, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(putItemAndWait.next(getItem)),
      timeout: cdk.Duration.minutes(10),
    });
  }
}

const app = new cdk.App();
const stack = new TestStack(app, 'aws-stepfunctions-tasks-dynamodb-put-item-wait-for-task-token-integ');

const integ = new IntegTest(app, 'PutItemWaitForTaskTokenInteg', {
  testCases: [stack],
});

const start = integ.assertions.awsApiCall('StepFunctions', 'startExecution', {
  stateMachineArn: stack.stateMachine.stateMachineArn,
  input: JSON.stringify({ pk: 'integ-33748' }),
});
const executionArn = start.getAttString('executionArn');

const itemWritten = integ.assertions.awsApiCall('DynamoDB', 'getItem', {
  TableName: stack.table.tableName,
  Key: { pk: { S: 'integ-33748' } },
  ConsistentRead: true,
}).expect(ExpectedResult.objectLike({
  Item: { pk: { S: 'integ-33748' } },
})).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(2),
  interval: cdk.Duration.seconds(5),
});

const stillRunning = integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn,
}).expect(ExpectedResult.objectLike({
  status: 'RUNNING',
}));

const readToken = integ.assertions.awsApiCall('DynamoDB', 'getItem', {
  TableName: stack.table.tableName,
  Key: { pk: { S: 'integ-33748' } },
  ConsistentRead: true,
});

const sendTaskSuccess = integ.assertions.awsApiCall('StepFunctions', 'sendTaskSuccess', {
  taskToken: readToken.getAttString('Item.TaskToken.S'),
  output: JSON.stringify({ ok: true }),
});

const succeeded = integ.assertions.awsApiCall('StepFunctions', 'describeExecution', {
  executionArn,
}).expect(ExpectedResult.objectLike({
  status: 'SUCCEEDED',
})).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(2),
  interval: cdk.Duration.seconds(5),
});

start.next(itemWritten).next(stillRunning).next(readToken).next(sendTaskSuccess).next(succeeded);

app.synth();
