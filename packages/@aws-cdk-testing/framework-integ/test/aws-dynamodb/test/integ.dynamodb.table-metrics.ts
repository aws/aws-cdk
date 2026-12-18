import * as cdk from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';

/*
 * Alarms on the Metrics Insights queries of TableMetrics: throttled requests and system errors summed over all
 * operations of a table. The stack has a known Region, so the `searchRegion` of each query is that Region, and
 * the alarm in the same stack accepts it. The assertions read each alarm back and expect the query.
 */
const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-dynamodb-table-metrics', { env: { region: 'us-east-1' } });

const table = new dynamodb.TableV2(stack, 'Table', {
  partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const cfnTable = new dynamodb.CfnTable(stack, 'CfnTable', {
  keySchema: [{ attributeName: 'pk', keyType: 'HASH' }],
  attributeDefinitions: [{ attributeName: 'pk', attributeType: 'S' }],
  billingMode: 'PAY_PER_REQUEST',
});
cfnTable.applyRemovalPolicy(cdk.RemovalPolicy.DESTROY);

const throttled = table.metrics.throttledRequestsForAllOperations();
const errors = table.metrics.systemErrorsForAllOperations();
const cfnThrottled = dynamodb.TableMetrics.fromTable(cfnTable).throttledRequestsForAllOperations();

const throttleAlarm = new cloudwatch.Alarm(stack, 'ThrottleAlarm', {
  metric: throttled,
  evaluationPeriods: 1,
  threshold: 1,
  treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
});
const errorAlarm = new cloudwatch.Alarm(stack, 'ErrorAlarm', {
  metric: errors,
  evaluationPeriods: 1,
  threshold: 1,
  treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
});
const cfnThrottleAlarm = new cloudwatch.Alarm(stack, 'CfnTableThrottleAlarm', {
  metric: cfnThrottled,
  evaluationPeriods: 1,
  threshold: 1,
  treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
});

// A graph can hold one Metrics Insights query, so each query has its own graph.
new cloudwatch.Dashboard(stack, 'Dashboard', {
  widgets: [[
    new cloudwatch.GraphWidget({ title: 'Throttled requests', left: [throttled] }),
    new cloudwatch.GraphWidget({ title: 'System errors', left: [errors] }),
  ]],
});

// The assertions read the alarm names and the table names of the test stack, so they need a stack in the same
// environment.
const assertionStack = new cdk.Stack(app, 'aws-cdk-dynamodb-table-metrics-assertions', { env: { region: 'us-east-1' } });

const integ = new IntegTest(app, 'DynamoDBTableMetricsTest', {
  testCases: [stack],
  assertionStack,
  regions: ['us-east-1'],
  stackUpdateWorkflow: false,
});

for (const [alarm, query] of [[throttleAlarm, throttled], [errorAlarm, errors], [cfnThrottleAlarm, cfnThrottled]] as const) {
  integ.assertions
    .awsApiCall('CloudWatch', 'describeAlarms', { AlarmNames: [alarm.alarmName] })
    .expect(ExpectedResult.objectLike({
      MetricAlarms: Match.arrayWith([
        Match.objectLike({
          Metrics: [Match.objectLike({ Expression: query.expression, Period: 300, ReturnData: true })],
        }),
      ]),
    }));
}

app.synth();
