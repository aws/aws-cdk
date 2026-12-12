import type { ITableRef } from './dynamodb.generated';
import * as cloudwatch from '../../aws-cloudwatch';
import { Token } from '../../core';

/**
 * CloudWatch metrics for a DynamoDB table.
 *
 * Works with any reference to a table: a `Table`, a `TableV2`, a replica, an imported table or a `CfnTable`.
 */
export class TableMetrics {
  /**
   * Creates the metrics for the given table.
   *
   * @param table The table to create the metrics for
   */
  public static fromTable(table: ITableRef): TableMetrics {
    return new TableMetrics(table);
  }

  private constructor(private readonly table: ITableRef) {}

  /**
   * Return the given named metric for this table.
   *
   * The metric is in the `AWS/DynamoDB` namespace and has the `TableName` dimension. It has the account and
   * Region of the table when CDK knows them at synth. Otherwise, it has the account and Region of the stack of
   * the table when CDK knows them. For a table imported with `Table.fromTableArn` or `Table.fromTableAttributes`,
   * the metric has the account and Region of the importing stack. When the account in the ARN of an imported `TableV2`
   * is not a token, this method uses that account. `TableV2.metric()` uses the account of the importing stack. When the
   * Region in the ARN is a token, `TableV2.metric()` uses the Region from the ARN, and this method uses the Region of
   * the importing stack.
   *
   * @param metricName The name of the metric in the `AWS/DynamoDB` namespace
   * @param props Properties to override on the metric
   */
  public metric(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return new cloudwatch.Metric({
      namespace: 'AWS/DynamoDB',
      metricName,
      dimensionsMap: { TableName: this.table.tableRef.tableName },
      account: knownValue(this.table.env.account),
      region: knownValue(this.table.env.region),
      ...props,
    }).attachTo(this.table);
  }

  /**
   * The number of requests to this table that DynamoDB throttled, summed over all operations.
   *
   * The metric is one CloudWatch Metrics Insights query, so an alarm can use it. An alarm on
   * `metricThrottledRequestsForOperations()` without `operations` fails at synth. That method returns a math
   * expression with one metric for each of the 14 operations. An alarm on a math expression can use at most 10 metrics.
   *
   * The query reads the metrics of the account and Region where CloudWatch evaluates the alarm or graph. The
   * condition `AWS.AccountId = CURRENT_ACCOUNT_ID()` keeps the query to that account. Without it, a query in a
   * monitoring account of CloudWatch cross-account observability also reads the linked source accounts.
   *
   * Each of the account and Region of the table that CDK knows at synth becomes `searchAccount` or `searchRegion`
   * of the query. An alarm then fails at synth when CDK knows the account or Region of the alarm stack and it is
   * different. A graph in another account or Region fails when CloudWatch renders it. Set `searchAccount` and
   * `searchRegion` only to the account and Region of the alarm or graph. For a table imported with
   * `Table.fromTableArn` or `Table.fromTableAttributes`, the query uses the account and Region of the importing
   * stack. Import a table in another Region with `TableV2.fromTableArn` or `CfnTable.fromTableArn` and an ARN that
   * is not a token. Then the query has the Region of the table, and an alarm in a stack with another known Region
   * fails at synth. When CDK does not know the account or the Region of the alarm stack, a search value for it
   * passes. The alarm then gets the warning `aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked`. Deployed to
   * another account or Region than the table, the alarm reads the table with the same name there. When there is no
   * such table, it has no data.
   *
   * A graph can hold one Metrics Insights query and shows at most two weeks of it, and an alarm evaluates the most
   * recent three hours. When no operation of the table published the metric in a period, the query has no value for
   * that period, so set `treatMissingData` on the alarm.
   *
   * @default - sum over 5 minutes
   */
  public throttledRequestsForAllOperations(props?: cloudwatch.MathExpressionOptions): cloudwatch.MathExpression {
    return this.sumForAllOperations('ThrottledRequests', 'Sum of throttled requests across all operations', props);
  }

  /**
   * The number of requests to this table that failed with an HTTP 500 status code, summed over all operations.
   *
   * The metric is one CloudWatch Metrics Insights query, so an alarm can use it. An alarm on
   * `metricSystemErrorsForOperations()` without `operations` fails at synth. That method returns a math
   * expression with one metric for each of the 14 operations. An alarm on a math expression can use at most 10 metrics.
   *
   * The query reads the metrics of the account and Region where CloudWatch evaluates the alarm or graph. The
   * condition `AWS.AccountId = CURRENT_ACCOUNT_ID()` keeps the query to that account. Without it, a query in a
   * monitoring account of CloudWatch cross-account observability also reads the linked source accounts.
   *
   * Each of the account and Region of the table that CDK knows at synth becomes `searchAccount` or `searchRegion`
   * of the query. An alarm then fails at synth when CDK knows the account or Region of the alarm stack and it is
   * different. A graph in another account or Region fails when CloudWatch renders it. Set `searchAccount` and
   * `searchRegion` only to the account and Region of the alarm or graph. For a table imported with
   * `Table.fromTableArn` or `Table.fromTableAttributes`, the query uses the account and Region of the importing
   * stack. Import a table in another Region with `TableV2.fromTableArn` or `CfnTable.fromTableArn` and an ARN that
   * is not a token. Then the query has the Region of the table, and an alarm in a stack with another known Region
   * fails at synth. When CDK does not know the account or the Region of the alarm stack, a search value for it
   * passes. The alarm then gets the warning `aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked`. Deployed to
   * another account or Region than the table, the alarm reads the table with the same name there. When there is no
   * such table, it has no data.
   *
   * A graph can hold one Metrics Insights query and shows at most two weeks of it, and an alarm evaluates the most
   * recent three hours. When no operation of the table published the metric in a period, the query has no value for
   * that period, so set `treatMissingData` on the alarm.
   *
   * @default - sum over 5 minutes
   */
  public systemErrorsForAllOperations(props?: cloudwatch.MathExpressionOptions): cloudwatch.MathExpression {
    return this.sumForAllOperations('SystemErrors', 'Sum of errors across all operations', props);
  }

  private sumForAllOperations(metricName: string, label: string, props?: cloudwatch.MathExpressionOptions): cloudwatch.MathExpression {
    return new cloudwatch.MathExpression({
      expression: `SELECT SUM(${metricName}) FROM SCHEMA("AWS/DynamoDB", Operation, TableName)`
        + ` WHERE TableName = '${this.table.tableRef.tableName}' AND AWS.AccountId = CURRENT_ACCOUNT_ID()`,
      label,
      searchAccount: knownValue(this.table.env.account),
      searchRegion: knownValue(this.table.env.region),
      ...props,
    });
  }
}

/**
 * The value, or undefined when it is a token, as `Metric.attachTo` treats the account and Region of a stack.
 */
function knownValue(value: string): string | undefined {
  return Token.isUnresolved(value) ? undefined : value;
}
