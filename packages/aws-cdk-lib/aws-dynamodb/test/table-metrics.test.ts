import { Annotations, Match, Template } from '../../assertions';
import * as cloudwatch from '../../aws-cloudwatch';
import { App, Duration, Fn, Stack } from '../../core';
import type { ITableRef } from '../lib';
import { AttributeType, CfnTable, Table, TableMetrics, TableV2 } from '../lib';

const QUERY_PREFIX = 'SELECT SUM(ThrottledRequests) FROM SCHEMA("AWS/DynamoDB", Operation, TableName) WHERE TableName = \'';
const ERRORS_PREFIX = 'SELECT SUM(SystemErrors) FROM SCHEMA("AWS/DynamoDB", Operation, TableName) WHERE TableName = \'';
const QUERY_SUFFIX = '\' AND AWS.AccountId = CURRENT_ACCOUNT_ID()';
const schema = { partitionKey: { name: 'pk', type: AttributeType.STRING } };

function cfnTable(stack: Stack, id: string, tableName?: string): CfnTable {
  return new CfnTable(stack, id, {
    tableName,
    keySchema: [{ attributeName: 'pk', keyType: 'HASH' }],
    attributeDefinitions: [{ attributeName: 'pk', attributeType: 'S' }],
    billingMode: 'PAY_PER_REQUEST',
  });
}

function alarmOn(stack: Stack, metric: cloudwatch.IMetric, id = 'Alarm'): cloudwatch.Alarm {
  return new cloudwatch.Alarm(stack, id, { metric, evaluationPeriods: 1, threshold: 1 });
}

describe('TableMetrics', () => {
  describe.each<[string, (stack: Stack) => ITableRef]>([
    ['Table', (stack) => new Table(stack, 'Table', schema)],
    ['TableV2', (stack) => new TableV2(stack, 'Table', schema)],
    ['CfnTable', (stack) => cfnTable(stack, 'Table')],
  ])('on a %s', (_name, createTable) => {
    test.each<[string, (metrics: TableMetrics) => cloudwatch.MathExpression, string, string]>([
      ['throttledRequestsForAllOperations', (m) => m.throttledRequestsForAllOperations(), QUERY_PREFIX, 'Sum of throttled requests across all operations'],
      ['systemErrorsForAllOperations', (m) => m.systemErrorsForAllOperations(), ERRORS_PREFIX, 'Sum of errors across all operations'],
    ])('an alarm on %s renders one Metrics Insights query', (_method, getMetric, prefix, label) => {
      // GIVEN
      const stack = new Stack();
      const table = createTable(stack);

      // WHEN
      alarmOn(stack, getMetric(TableMetrics.fromTable(table)));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [{
          Expression: { 'Fn::Join': ['', [prefix, { Ref: Match.stringLikeRegexp('^Table') }, QUERY_SUFFIX]] },
          Id: 'expr_1',
          Label: label,
          Period: 300,
          ReturnData: true,
        }],
      });
    });
  });

  test('renders the name of an imported table in the query', () => {
    // GIVEN
    const stack = new Stack();
    const table = TableV2.fromTableName(stack, 'Table', 'my-table');

    // WHEN
    const throttled = TableMetrics.fromTable(table).throttledRequestsForAllOperations();
    const errors = TableMetrics.fromTable(table).systemErrorsForAllOperations();

    // THEN
    expect(throttled.expression).toEqual(`${QUERY_PREFIX}my-table${QUERY_SUFFIX}`);
    expect(errors.expression).toEqual(`${ERRORS_PREFIX}my-table${QUERY_SUFFIX}`);
    expect(throttled.period.toSeconds()).toEqual(300);
    expect(throttled.usingMetrics).toEqual({});
  });

  describe('the table property', () => {
    test.each<[string, (stack: Stack) => { metrics: TableMetrics; tableName: string }]>([
      ['Table', (stack) => new Table(stack, 'T', schema)],
      ['TableV2', (stack) => new TableV2(stack, 'T', schema)],
      ['TableV2.fromTableName', (stack) => TableV2.fromTableName(stack, 'T', 'property-table')],
    ])('%s returns the metrics of the table', (_name, createTable) => {
      // GIVEN
      const stack = new Stack();
      const table = createTable(stack);

      // WHEN
      const throttled = table.metrics.throttledRequestsForAllOperations();
      const errors = table.metrics.systemErrorsForAllOperations();

      // THEN
      expect(throttled.expression).toEqual(`${QUERY_PREFIX}${table.tableName}${QUERY_SUFFIX}`);
      expect(errors.expression).toEqual(`${ERRORS_PREFIX}${table.tableName}${QUERY_SUFFIX}`);
    });

    test('a replica returns the metrics of the replica', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = new TableV2(stack, 'Table', { ...schema, replicas: [{ region: 'us-east-1' }] });
      const replica = table.replica('us-east-1');

      // WHEN
      const query = replica.metrics.throttledRequestsForAllOperations();

      // THEN
      expect(query.expression).toEqual(`${QUERY_PREFIX}${replica.tableName}${QUERY_SUFFIX}`);
      expect(query.searchRegion).toEqual('us-east-1');
      expect(query.searchAccount).toEqual('111111111111');
    });
  });

  describe('account and Region', () => {
    test('a stack with a known account and Region sets them on the query, and an alarm in that stack synthesizes', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = new TableV2(stack, 'Table', schema);

      // WHEN
      const query = table.metrics.throttledRequestsForAllOperations();
      alarmOn(stack, query);

      // THEN
      expect(query.searchAccount).toEqual('111111111111');
      expect(query.searchRegion).toEqual('us-west-2');
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [Match.objectLike({
          Expression: { 'Fn::Join': ['', [QUERY_PREFIX, { Ref: Match.stringLikeRegexp('^Table') }, QUERY_SUFFIX]] },
          Period: 300,
          ReturnData: true,
          AccountId: Match.absent(),
        })],
      });
    });

    test('an alarm on a math expression that wraps the query synthesizes', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = new TableV2(stack, 'Table', schema);

      // WHEN
      alarmOn(stack, new cloudwatch.MathExpression({
        expression: 'q * 2',
        usingMetrics: { q: table.metrics.throttledRequestsForAllOperations() },
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: Match.arrayWith([Match.objectLike({
          Expression: { 'Fn::Join': ['', [QUERY_PREFIX, { Ref: Match.stringLikeRegexp('^Table') }, QUERY_SUFFIX]] },
          Id: 'q',
          Period: 300,
          ReturnData: false,
          AccountId: Match.absent(),
        })]),
      });
    });

    test('an alarm in an environment-agnostic stack synthesizes for a table imported from an ARN', () => {
      // GIVEN
      const stack = new Stack();
      const table = TableV2.fromTableArn(stack, 'T', 'arn:aws:dynamodb:us-east-1:111111111111:table/other');

      // WHEN
      const query = table.metrics.throttledRequestsForAllOperations();
      alarmOn(stack, query);

      // THEN
      expect(query.searchAccount).toEqual('111111111111');
      expect(query.searchRegion).toEqual('us-east-1');
      Template.fromStack(stack).resourceCountIs('AWS::CloudWatch::Alarm', 1);
      Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp(
        'CDK cannot check at synth that searchAccount "111111111111" and searchRegion "us-east-1"'));
    });

    test('a Region-agnostic stack sets no account or Region on the query', () => {
      // GIVEN
      const stack = new Stack();
      const table = new TableV2(stack, 'Table', schema);

      // WHEN
      const query = table.metrics.systemErrorsForAllOperations();

      // THEN
      expect(query.searchAccount).toBeUndefined();
      expect(query.searchRegion).toBeUndefined();
    });

    test('fails for an alarm in another Region', () => {
      // GIVEN
      const app = new App();
      const tableStack = new Stack(app, 'TableStack', { env: { account: '111111111111', region: 'us-west-2' } });
      const alarmStack = new Stack(app, 'AlarmStack', { env: { account: '111111111111', region: 'us-east-1' } });
      const table = new TableV2(tableStack, 'Table', schema);

      // THEN
      expect(() => alarmOn(alarmStack, table.metrics.throttledRequestsForAllOperations()))
        .toThrow('Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion, except a ' +
          'Metrics Insights query whose searchAccount and searchRegion are the account and region of the alarm; got ' +
          'searchAccount "111111111111" and searchRegion "us-west-2" for an alarm in account "111111111111" and region "us-east-1"');
    });

    test('fails for an alarm in another account', () => {
      // GIVEN
      const app = new App();
      const tableStack = new Stack(app, 'TableStack', { env: { account: '111111111111', region: 'us-west-2' } });
      const alarmStack = new Stack(app, 'AlarmStack', { env: { account: '222222222222', region: 'us-west-2' } });
      const table = new TableV2(tableStack, 'Table', schema);

      // THEN
      expect(() => alarmOn(alarmStack, table.metrics.systemErrorsForAllOperations()))
        .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
    });

    test('an alarm on a replica synthesizes in the Region of the replica and fails in the Region of the primary table', () => {
      // GIVEN
      const app = new App();
      const primary = new Stack(app, 'Primary', { env: { account: '111111111111', region: 'us-west-2' } });
      const replicaStack = new Stack(app, 'ReplicaStack', { env: { account: '111111111111', region: 'us-east-1' } });
      const table = new TableV2(primary, 'Table', { ...schema, replicas: [{ region: 'us-east-1' }] });
      const replica = table.replica('us-east-1');

      // WHEN
      alarmOn(replicaStack, replica.metrics.throttledRequestsForAllOperations());

      // THEN
      Template.fromStack(replicaStack).resourceCountIs('AWS::CloudWatch::Alarm', 1);
      expect(() => alarmOn(primary, replica.metrics.throttledRequestsForAllOperations(), 'PrimaryAlarm'))
        .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
    });

    test.each<[string, (stack: Stack) => ITableRef, string, string]>([
      ['TableV2.fromTableArn', (stack) => TableV2.fromTableArn(stack, 'T', 'arn:aws:dynamodb:us-east-1:222222222222:table/other'), '222222222222', 'us-east-1'],
      ['CfnTable.fromTableArn', (stack) => CfnTable.fromTableArn(stack, 'T', 'arn:aws:dynamodb:us-east-1:222222222222:table/other'), '222222222222', 'us-east-1'],
      ['Table.fromTableArn', (stack) => Table.fromTableArn(stack, 'T', 'arn:aws:dynamodb:us-east-1:222222222222:table/other'), '111111111111', 'us-west-2'],
      ['Table.fromTableName', (stack) => Table.fromTableName(stack, 'T', 'other'), '111111111111', 'us-west-2'],
    ])('%s uses the environment of the table reference', (_name, importTable, account, region) => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });

      // WHEN
      const query = TableMetrics.fromTable(importTable(stack)).throttledRequestsForAllOperations();

      // THEN
      expect(query.searchAccount).toEqual(account);
      expect(query.searchRegion).toEqual(region);
    });

    test('a table imported from a token ARN sets no account or Region on the query', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = TableV2.fromTableArn(stack, 'T', Fn.importValue('TableArn'));

      // WHEN
      const query = table.metrics.throttledRequestsForAllOperations();
      alarmOn(stack, query);

      // THEN
      expect(query.searchAccount).toBeUndefined();
      expect(query.searchRegion).toBeUndefined();
    });
  });

  test('options replace the defaults', () => {
    // GIVEN
    const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
    const table = new TableV2(stack, 'Table', schema);

    // WHEN
    const query = table.metrics.throttledRequestsForAllOperations({
      period: Duration.minutes(1),
      label: 'Throttles',
      color: '#ff0000',
      visible: false,
      searchRegion: 'us-east-1',
    });

    // THEN
    expect(query.period.toSeconds()).toEqual(60);
    expect(query.label).toEqual('Throttles');
    expect(query.color).toEqual('#ff0000');
    expect(query.visible).toEqual(false);
    expect(query.searchRegion).toEqual('us-east-1');
    expect(query.searchAccount).toEqual('111111111111');
  });

  describe('graphs', () => {
    test('a graph in the stack of the table renders the query with no account or Region', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = new TableV2(stack, 'Table', { ...schema, tableName: 'graph-table' });

      // WHEN
      const widget = new cloudwatch.GraphWidget({ left: [table.metrics.throttledRequestsForAllOperations()] });

      // THEN
      expect(stack.resolve(widget.toJson())[0].properties.metrics).toEqual([[{
        label: 'Sum of throttled requests across all operations',
        expression: { 'Fn::Join': ['', [QUERY_PREFIX, stack.resolve(table.tableName), QUERY_SUFFIX]] },
      }]]);
    });

    test('a graph in a stack of another Region names the Region of the table', () => {
      // GIVEN
      const app = new App();
      const tableStack = new Stack(app, 'TableStack', { env: { account: '111111111111', region: 'us-west-2' } });
      const dashboardStack = new Stack(app, 'DashboardStack', { env: { account: '111111111111', region: 'us-east-1' } });
      const table = new TableV2(tableStack, 'Table', { ...schema, tableName: 'graph-table' });

      // WHEN
      const widget = new cloudwatch.GraphWidget({ left: [table.metrics.throttledRequestsForAllOperations()] });

      // THEN
      expect(dashboardStack.resolve(widget.toJson())[0].properties.metrics).toEqual([[{
        label: 'Sum of throttled requests across all operations',
        expression: `${QUERY_PREFIX}graph-table${QUERY_SUFFIX}`,
        region: 'us-west-2',
      }]]);
    });
  });

  describe('metric', () => {
    test('returns a metric with the namespace and the table name', () => {
      // GIVEN
      const stack = new Stack();
      const table = cfnTable(stack, 'Table', 'metric-table');

      // WHEN
      const metric = TableMetrics.fromTable(table).metric('ConsumedReadCapacityUnits');

      // THEN
      expect(stack.resolve(metric)).toEqual({
        dimensions: { TableName: { Ref: 'Table' } },
        namespace: 'AWS/DynamoDB',
        metricName: 'ConsumedReadCapacityUnits',
        period: Duration.minutes(5),
        statistic: 'Average',
      });
    });

    test('has the account and Region of the stack for a table imported from a token ARN', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = TableV2.fromTableArn(stack, 'T', Fn.importValue('TableArn'));

      // WHEN
      const metric = TableMetrics.fromTable(table).metric('ConsumedReadCapacityUnits');

      // THEN
      expect(metric.account).toEqual('111111111111');
      expect(metric.region).toEqual('us-west-2');
    });

    test('has the account and Region of a table imported from another Region', () => {
      // GIVEN
      const stack = new Stack(new App(), 'Stack', { env: { account: '111111111111', region: 'us-west-2' } });
      const table = TableV2.fromTableArn(stack, 'T', 'arn:aws:dynamodb:us-east-1:222222222222:table/other');

      // WHEN
      const metric = TableMetrics.fromTable(table).metric('ConsumedReadCapacityUnits');

      // THEN
      expect(metric.account).toEqual('222222222222');
      expect(metric.region).toEqual('us-east-1');
    });

    test('props replace the defaults', () => {
      // GIVEN
      const stack = new Stack();
      const table = cfnTable(stack, 'Table', 'metric-table');

      // WHEN
      const metric = TableMetrics.fromTable(table).metric('ConsumedReadCapacityUnits', {
        statistic: 'Sum',
        period: Duration.minutes(1),
        region: 'eu-west-1',
        dimensionsMap: { TableName: 'other-table' },
      });

      // THEN
      expect(stack.resolve(metric)).toEqual({
        dimensions: { TableName: 'other-table' },
        namespace: 'AWS/DynamoDB',
        metricName: 'ConsumedReadCapacityUnits',
        period: Duration.minutes(1),
        region: 'eu-west-1',
        statistic: 'Sum',
      });
    });
  });
});
