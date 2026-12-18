import type { Construct } from 'constructs';
import type { IAlarmAction } from './alarm-action';
import type { IAlarm } from './alarm-base';
import { AlarmBase } from './alarm-base';
import type { CfnAlarmProps } from './cloudwatch.generated';
import { CfnAlarm } from './cloudwatch.generated';
import type { HorizontalAnnotation } from './graph';
import type { CreateAlarmOptions } from './metric';
import { Metric } from './metric';
import type { IMetric, MetricExpressionConfig, MetricStatConfig } from './metric-types';
import type { CreateAlarmOptionsBase } from './private/alarm-options';
import { renderAlarmWarmUpConfiguration } from './private/alarm-options';
import { isAnomalyDetectionOperator } from './private/anomaly-detection';
import { dispatchMetric, metricPeriod } from './private/metric-util';
import { dropUndefined } from './private/object';
import { MetricSet } from './private/rendering';
import { parseStatisticToFields } from './private/statistic';
import type { Duration } from '../../core';
import { ArnFormat, Stack, Token, Annotations, ValidationError, AssumptionError } from '../../core';
import { memoizedGetter } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * Properties for Alarms
 */
export interface AlarmProps extends CreateAlarmOptions {
  /**
   * The metric to add the alarm on
   *
   * Metric objects can be obtained from most resources, or you can construct
   * custom Metric objects by instantiating one.
   */
  readonly metric: IMetric;
}

/**
 * Properties for Anomaly Detection Alarms
 */
export interface AnomalyDetectionAlarmProps extends CreateAlarmOptionsBase {
  /**
   * The metric to add the alarm on
   *
   * Metric objects can be obtained from most resources, or you can construct
   * custom Metric objects by instantiating one.
   */
  readonly metric: IMetric;

  /**
   * The period over which the specified statistic is applied.
   *
   * Cannot be used with `MathExpression` objects.
   *
   * @default - The period from the metric
   * @deprecated Use `metric.with({ period: ... })` to encode the period into the Metric object
   */
  readonly period?: Duration;

  /**
   * What function to use for aggregating.
   *
   * Can be one of the following:
   *
   * - "Minimum" | "min"
   * - "Maximum" | "max"
   * - "Average" | "avg"
   * - "Sum" | "sum"
   * - "SampleCount | "n"
   * - "pNN.NN"
   *
   * Cannot be used with `MathExpression` objects.
   *
   * @default - The statistic from the metric
   * @deprecated Use `metric.with({ statistic: ... })` to encode the period into the Metric object
   */
  readonly statistic?: string;

  /**
   * The number of standard deviations to use for the anomaly detection band. The higher the value, the wider the band.
   *
   * - Must be greater than 0. A value of 0 or negative values would not make sense in the context of calculating standard deviations.
   * - There is no strict maximum value defined, as standard deviations can theoretically extend infinitely. However, in practice, values beyond 5 or 6 standard deviations are rarely used, as they would result in an extremely wide anomaly detection band, potentially missing significant anomalies.
   *
   * @default 2
   */
  readonly stdDevs?: number;

  /**
   * Comparison operator to use to check if metric is breaching.
   * Must be one of the anomaly detection operators:
   * - LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD
   * - GREATER_THAN_UPPER_THRESHOLD
   * - LESS_THAN_LOWER_THRESHOLD
   *
   * @default LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD
   */
  readonly comparisonOperator?: ComparisonOperator;
}

/**
 * Comparison operator for evaluating alarms
 */
export enum ComparisonOperator {
  /**
   * Specified statistic is greater than or equal to the threshold
   */
  GREATER_THAN_OR_EQUAL_TO_THRESHOLD = 'GreaterThanOrEqualToThreshold',

  /**
   * Specified statistic is strictly greater than the threshold
   */
  GREATER_THAN_THRESHOLD = 'GreaterThanThreshold',

  /**
   * Specified statistic is strictly less than the threshold
   */
  LESS_THAN_THRESHOLD = 'LessThanThreshold',

  /**
   * Specified statistic is less than or equal to the threshold.
   */
  LESS_THAN_OR_EQUAL_TO_THRESHOLD = 'LessThanOrEqualToThreshold',

  /**
   * Specified statistic is lower than or greater than the anomaly model band.
   * Used only for alarms based on anomaly detection models
   */
  LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD = 'LessThanLowerOrGreaterThanUpperThreshold',

  /**
   * Specified statistic is greater than the anomaly model band.
   * Used only for alarms based on anomaly detection models
   */
  GREATER_THAN_UPPER_THRESHOLD = 'GreaterThanUpperThreshold',

  /**
   * Specified statistic is lower than the anomaly model band.
   * Used only for alarms based on anomaly detection models
   */
  LESS_THAN_LOWER_THRESHOLD = 'LessThanLowerThreshold',
}

const OPERATOR_SYMBOLS: { [key: string]: string } = {
  GreaterThanOrEqualToThreshold: '>=',
  GreaterThanThreshold: '>',
  LessThanThreshold: '<',
  LessThanOrEqualToThreshold: '<=',
};

/**
 * Specify how missing data points are treated during alarm evaluation
 */
export enum TreatMissingData {
  /**
   * Missing data points are treated as breaching the threshold
   */
  BREACHING = 'breaching',

  /**
   * Missing data points are treated as being within the threshold
   */
  NOT_BREACHING = 'notBreaching',

  /**
   * The current alarm state is maintained
   */
  IGNORE = 'ignore',

  /**
   * The alarm does not consider missing data points when evaluating whether to change state
   */
  MISSING = 'missing',
}

/**
 * An alarm on a CloudWatch metric
 */
@propertyInjectable
export class Alarm extends AlarmBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.Alarm';

  /**
   * Conventional value for the threshold property when creating anomaly detection alarms.
   *
   * Anomaly detection alarms don't have numbered threshold. Instead, they have a dynamically
   * calculated threshold based on the metric math expression that contains a metric expression.
   *
   * The `threshold` property is required, but the value is ignored. This
   * constant has the value 0, and has a symbolic name to indicate why the
   * threshold is 0. You can use `new AnomalyDetectionAlarm()` to avoid having to pass
   * the `threshold` property at all.
   */
  public static readonly ANOMALY_DETECTION_NO_THRESHOLD = 0;

  /**
   * Import an existing CloudWatch alarm provided an Name.
   *
   * @param scope The parent creating construct (usually `this`)
   * @param id The construct's name
   * @param alarmName Alarm Name
   */
  public static fromAlarmName(scope: Construct, id: string, alarmName: string): IAlarm {
    const stack = Stack.of(scope);

    return this.fromAlarmArn(scope, id, stack.formatArn({
      service: 'cloudwatch',
      resource: 'alarm',
      resourceName: alarmName,
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    }));
  }

  /**
   * Import an existing CloudWatch alarm provided an ARN
   *
   * @param scope The parent creating construct (usually `this`).
   * @param id The construct's name
   * @param alarmArn Alarm ARN (i.e. arn:aws:cloudwatch:<region>:<account-id>:alarm:Foo)
   */
  public static fromAlarmArn(scope: Construct, id: string, alarmArn: string): IAlarm {
    class Import extends AlarmBase implements IAlarm {
      public readonly alarmArn = alarmArn;
      public readonly alarmName = Stack.of(scope).splitArn(alarmArn, ArnFormat.COLON_RESOURCE_NAME).resourceName!;
    }
    return new Import(scope, id);
  }

  /**
   * The metric object this alarm was based on
   */
  public readonly metric: IMetric;

  /**
   * This metric as an annotation
   */
  private readonly annotation: HorizontalAnnotation;

  private readonly alarm: CfnAlarm;

  constructor(scope: Construct, id: string, props: AlarmProps) {
    super(scope, id, {
      physicalName: props.alarmName,
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const comparisonOperator = props.comparisonOperator || ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD;
    const isAnomalyDetection = isAnomalyDetectionOperator(comparisonOperator);

    let threshold: number | undefined; // For a literal threshold value
    let thresholdMetricId: string | undefined; // For anomaly detection
    if (isAnomalyDetection) {
      if (!isAnomalyDetectionMetric(props.metric)) {
        throw new ValidationError(
          lit`AnomalyDetectionOperatorRequiresBandMetric`,
          `Anomaly detection operator ${comparisonOperator} requires an ANOMALY_DETECTION_BAND() metric. Use the construct AnomalyDetectionAlarm or wrap your metric in an ANOMALY_DETECTION_BAND expression.`,
          this,
        );
      }

      // For now the property `threshold` is required, so checking it against 'undefined' is a bit of a stretch, but reasonable.
      if (props.threshold !== undefined && props.threshold !== Alarm.ANOMALY_DETECTION_NO_THRESHOLD) {
        Annotations.of(this).addWarningV2(
          'aws-cdk-lib/aws-cloudwatch:thresholdIgnoredForAnomalyDetection',
          'threshold is unused for anomaly detection alarms. Use \'Alarm.ANOMALY_DETECTION_NO_THRESHOLD\' or use the AnomalyDetectionAlarm construct.',
        );
      }

      // thresholdMetricId will be assigned below (only becomes available after rendering)
    } else {
      if (isAnomalyDetectionMetric(props.metric)) {
        throw new ValidationError(
          lit`FixedThresholdOperatorCannotUseAnomalyBand`,
          `Fixed threshold operator ${props.comparisonOperator} can not be used with an ANOMALY_DETECTION_BAND() math expression; use an anomaly threshold operator instead.`,
          this,
        );
      }

      // For standard alarms, we need a threshold
      if (props.threshold === undefined) {
        throw new ValidationError(lit`ThresholdRequiredForStandardAlarms`, 'threshold must be specified for standard alarms', this);
      }

      threshold = props.threshold;
    }

    const warmUpConfiguration = renderAlarmWarmUpConfiguration(this, props.warmUpConfiguration);

    // Render metric, process potential overrides from the alarm
    // (It would be preferable if the statistic etc. was worked into the metric,
    // but hey we're allowing overrides...)
    const rendered = this.renderMetric(props.metric, isAnomalyDetection);
    const metricProps: Writeable<Partial<CfnAlarmProps>> = rendered.props;
    // Only `AnomalyDetectionAlarm` still passes these deprecated overrides
    const overrides = props as Pick<AnomalyDetectionAlarmProps, 'period' | 'statistic'>;
    if (overrides.period) {
      metricProps.period = overrides.period.toSeconds();
    }
    if (overrides.statistic) {
      // Will overwrite both fields if present
      Object.assign(metricProps, parseStatisticToFields(overrides.statistic));
    }

    if (isAnomalyDetection) {
      // Only available after rendering
      thresholdMetricId = rendered.primaryId;
    }

    this.validateEvaluationWindow(props, metricProps);

    this.alarm = new CfnAlarm(this, 'Resource', {
      // Meta
      alarmDescription: props.alarmDescription,
      alarmName: this.physicalName,

      // Evaluation
      comparisonOperator,
      threshold,
      thresholdMetricId,
      datapointsToAlarm: props.datapointsToAlarm,
      evaluateLowSampleCountPercentile: props.evaluateLowSampleCountPercentile,
      evaluationPeriods: props.evaluationPeriods,
      treatMissingData: props.treatMissingData,
      warmUpConfiguration: warmUpConfiguration,
      evaluationWindow: props.evaluationWindow?._render(),

      // Actions
      actionsEnabled: props.actionsEnabled,
      alarmActions: Token.asList(this._alarmActionArns),
      insufficientDataActions: Token.asList(this._insufficientDataActionArns),
      okActions: Token.asList(this._okActionArns),

      // Metric
      ...metricProps,
    });

    this.metric = props.metric;

    if (isAnomalyDetection) {
      // We made it required to be able to convert an Alarms to an Annotation, but there is no useful annotation for us to use here.
      this.annotation = {
        value: Alarm.ANOMALY_DETECTION_NO_THRESHOLD,
        label: 'Anomaly Detection Band',
        visible: false,
      };
    } else {
      const datapoints = props.datapointsToAlarm || props.evaluationPeriods;
      this.annotation = {

        label: `${props.metric} ${OPERATOR_SYMBOLS[comparisonOperator]} ${props.threshold} for ${datapoints} datapoints within ${describePeriod(props.evaluationPeriods * metricPeriod(props.metric).toSeconds())}`,
        value: props.threshold,
      };
    }

    for (const [i, message] of Object.entries(this.metric.warningsV2 ?? {})) {
      Annotations.of(this).addWarningV2(i, message);
    }
  }

  /**
   * ARN of this alarm
   *
   * @attribute
   */
  @memoizedGetter
  public get alarmArn(): string {
    return this.getResourceArnAttribute(this.alarm.attrArn, {
      service: 'cloudwatch',
      resource: 'alarm',
      resourceName: this.physicalName,
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    });
  }

  /**
   * Name of this alarm.
   *
   * @attribute
   */
  @memoizedGetter
  public get alarmName(): string {
    return this.getResourceNameAttribute(this.alarm.ref);
  }

  /**
   * Turn this alarm into a horizontal annotation
   *
   * This is useful if you want to represent an Alarm in a non-AlarmWidget.
   * An `AlarmWidget` can directly show an alarm, but it can only show a
   * single alarm and no other metrics. Instead, you can convert the alarm to
   * a HorizontalAnnotation and add it as an annotation to another graph.
   *
   * This might be useful if:
   *
   * - You want to show multiple alarms inside a single graph, for example if
   *   you have both a "small margin/long period" alarm as well as a
   *   "large margin/short period" alarm.
   *
   * - You want to show an Alarm line in a graph with multiple metrics in it.
   */
  @MethodMetadata()
  public toAnnotation(): HorizontalAnnotation {
    return this.annotation;
  }

  /**
   * Trigger this action if the alarm fires
   *
   * Typically SnsAction or AutoScalingAction.
   */
  @MethodMetadata()
  public addAlarmAction(...actions: IAlarmAction[]) {
    this._alarmActionArns.push(...actions.map(a =>
      this.validateActionArn(a.bind(this, this).alarmActionArn),
    ));
  }

  private validateActionArn(actionArn: string): string {
    const ec2ActionsRegexp: RegExp = /arn:aws[a-z0-9-]*:automate:[a-z|\d|-]+:ec2:[a-z]+/;
    if (ec2ActionsRegexp.test(actionArn)) {
      // Check per-instance metric
      const metricConfig = this.metric.toMetricConfig();
      if (metricConfig.metricStat?.dimensions?.length != 1 || !metricConfig.metricStat?.dimensions?.some(dimension => dimension.name === 'InstanceId')) {
        throw new ValidationError(lit`Ec2AlarmActionsRequireInstanceMetric`, `EC2 alarm actions requires an EC2 Per-Instance Metric. (${JSON.stringify(metricConfig)} does not have an 'InstanceId' dimension)`, this);
      }
    }
    return actionArn;
  }

  /**
   * Render the given metric to properties of CfnAlarmProps
   *
   * - Tries to render to the legacy fields if possible (to not unduly change
   *   existing templates from before the modern fields were added).
   * - If the metric is a math expression that depends on other metrics, recursively
   *   render all of them to the `metrics[]` array.
   *
   * Returns the alarm fields, as well as the 'id' that was assigned to the primary metric
   * (if rendering to the modern fields, because the legacy fields don't have an id).
   *
   * The metric we are trying to render (potentially) forms a tree that looks like this
   * (the example doesn't make sense but it shows the data structures)
   *
   * ```
   *    +-- MathExpression('m1 + m2')
   *          |
   *          +--- m1: MetricStat('AWS/DynamoDB', 'Errors', 'SUM')
   *          +--- m2: MathExpression('m3 * m4')
   *                     |
   *                     +--- m3: MetricStat('AWS/DynamoDB', 'BytesWritten', 'AVG')
   *                     +--- m4: MetricStat('AWS/SQS', 'MessagesReceived', 'MIN')
   * ```
   *
   * `metric` is the root of this metric tree, and we need to render this to a
   * flat list of 5 `MetricData` objects where we make sure that all metrics
   * have a (unique) identifier assigned and only the root one has `ReturnData:
   * true` set.
   *
   * ## doubleReturnData
   *
   * Normally, exactly one metric in the list needs to have `ReturnData: true` set, and it's
   * the "primary" metric, i.e., the metric that the actual alarm should trigger on. There is
   * an exception to this rule: for anomaly detection alarms, both the anomaly detection
   * math expression *AND* the metric that the expression is based on must have `ReturnData: true`
   * set.
   *
   * This flag controls whether we set `ReturnData: true` only on the top-level math expression, or
   * on both the top-level and the second-level expression.
   */
  private renderMetric(metric: IMetric, doubleReturnData: boolean): { props: AlarmMetricFields; primaryId?: string } {
    const returnDataLevel = doubleReturnData ? 2 : 1;

    const self = this;
    return dispatchMetric(metric, {
      withStat(stat, conf) {
        self.validateMetricStat(stat, metric);
        const canRenderAsLegacyMetric = conf.renderingProperties?.label == undefined && !self.requiresAccountId(stat);
        // Do this to disturb existing templates as little as possible
        if (canRenderAsLegacyMetric) {
          return {
            props: dropUndefined({
              dimensions: stat.dimensions,
              namespace: stat.namespace,
              metricName: stat.metricName,
              period: stat.period?.toSeconds(),
              ...parseStatisticToFields(stat.statistic),
              unit: stat.unitFilter,
            } satisfies AlarmMetricFields),
            primaryId: undefined,
          };
        }

        return {
          props: {
            metrics: [
              {
                metricStat: {
                  metric: {
                    metricName: stat.metricName,
                    namespace: stat.namespace,
                    dimensions: stat.dimensions,
                  },
                  period: stat.period.toSeconds(),
                  stat: stat.statistic,
                  unit: stat.unitFilter,
                },
                id: 'm1',
                accountId: self.requiresAccountId(stat) ? stat.account : undefined,
                label: conf.renderingProperties?.label as string,
                returnData: true,
              } as CfnAlarm.MetricDataQueryProperty,
            ],
          } satisfies AlarmMetricFields,
          primaryId: 'm1',
        };
      },

      withMathExpression: () => {
        // Expand the math expression metric into a set
        const mset = new MetricSet<boolean>();
        mset.addTopLevel(true, metric);

        let eid = 0;
        function uniqueMetricId() {
          return `expr_${++eid}`;
        }

        let primaryId: string | undefined;
        const props = {
          metrics: mset.entries.map(entry => {
            const id = entry.id || uniqueMetricId();

            if (entry.tag) {
              primaryId = id;
            }

            const returnData = entry.level <= returnDataLevel;

            return dispatchMetric(entry.metric, {
              withStat(stat, conf) {
                self.validateMetricStat(stat, entry.metric);

                return {
                  metricStat: {
                    metric: {
                      metricName: stat.metricName,
                      namespace: stat.namespace,
                      dimensions: stat.dimensions,
                    },
                    period: stat.period.toSeconds(),
                    stat: stat.statistic,
                    unit: stat.unitFilter,
                  },
                  id,
                  accountId: self.requiresAccountId(stat) ? stat.account : undefined,
                  label: conf.renderingProperties?.label as string,
                  returnData,
                };
              },
              withMathExpression(mathExpr, conf) {
                const hasSubmetrics = mathExprHasSubmetrics(mathExpr);

                if (hasSubmetrics) {
                  assertSubmetricsCount(self, mathExpr);
                }

                self.validateMetricExpression(mathExpr);

                return {
                  expression: mathExpr.expression,
                  id,
                  label: conf.renderingProperties?.label as string,
                  period: hasSubmetrics ? undefined : mathExpr.period,
                  returnData,
                };
              },
              withSearchExpression: (_searchExpr, _conf) => {
                throw new ValidationError(lit`SearchExpressionsNotSupportedInAlarms`, 'Search expressions are not supported in CloudWatch Alarms. Use search expressions only in dashboard graphs.', this);
              },
            });
          }),
        } satisfies AlarmMetricFields;

        if (!primaryId) {
          throw new AssumptionError(lit`ExpectedLeastMetricPrimary`, 'Expected at least one metric to be the primary');
        }

        return { props, primaryId };
      },
      withSearchExpression: () => {
        throw new ValidationError(lit`SearchExpressionsNotSupportedInAlarms`, 'Search expressions are not supported in CloudWatch Alarms. Use search expressions only in dashboard graphs.', this);
      },
    });
  }

  /**
   * Validate that if a region is in the given stat config, they match the Alarm
   */
  private validateMetricStat(stat: MetricStatConfig, metric: IMetric) {
    const stack = Stack.of(this);

    if (definitelyDifferent(stat.region, stack.region)) {
      throw new ValidationError(lit`AlarmRegionMismatch`, `Cannot create an Alarm in region '${stack.region}' based on metric '${metric}' in '${stat.region}'`, this);
    }
  }

  /**
   * Checks that the expression config sets no searchAccount or searchRegion, because alarms do not
   * support search expressions.
   *
   * A Metrics Insights query may set them to the account and region of the alarm. Each value passes
   * when the matching value of the alarm stack is a token, as for the region of a metric. CDK cannot
   * compare such a value at synth, so the alarm then gets a warning, unless the value is the token
   * of the alarm stack. The alarm template has no field for these values, so they do not change
   * which metrics the alarm reads.
   */
  private validateMetricExpression(expr: MetricExpressionConfig) {
    if (expr.searchAccount === undefined && expr.searchRegion === undefined) {
      return;
    }
    const stack = Stack.of(this);
    if (isMetricsInsightsQuery(expr.expression)
      && !definitelyDifferent(expr.searchAccount, stack.account)
      && !definitelyDifferent(expr.searchRegion, stack.region)) {
      const account = notCheckable(expr.searchAccount, stack.account);
      const region = notCheckable(expr.searchRegion, stack.region);
      if (account || region) {
        Annotations.of(this).addWarningV2('aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked',
          notCheckedMessage(expr, account, region));
      }
      return;
    }
    throw new ValidationError(lit`MathExpressionSearchNotSupportedInAlarms`, `Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion, except a Metrics Insights query whose searchAccount and searchRegion are the account and region of the alarm; got searchAccount ${JSON.stringify(expr.searchAccount)} and searchRegion ${JSON.stringify(expr.searchRegion)} for an alarm in account ${JSON.stringify(stack.account)} and region ${JSON.stringify(stack.region)}`, this);
  }

  /**
   * Determine if the accountId property should be included in the metric.
   */
  private requiresAccountId(stat: MetricStatConfig): boolean {
    const stackAccount = Stack.of(this).account;

    // if stat.account is undefined, it's by definition in the same account
    if (stat.account === undefined) {
      return false;
    }

    // Return true if they're different. The ACCOUNT_ID token is interned
    // so will always have the same string value (and even if we guess wrong
    // it will still work).
    return stackAccount !== stat.account;
  }

  /**
   * Validate the evaluation window configuration
   *
   * When a wall clock window is used:
   * - a concrete time zone must be 1 to 50 characters long and have a form the service accepts,
   *   and a fixed UTC offset must be a multiple of 5 minutes;
   * - every concrete metric period must be one of the periods supported by wall clock evaluation;
   * - for a Metrics Insights query, `period * (evaluationPeriods + 1)` must not exceed 3 hours,
   *   because CloudWatch reserves one extra period to align the window.
   *
   * Unresolved tokens are skipped; the service validates them at deploy time.
   */
  private validateEvaluationWindow(props: CreateAlarmOptionsBase, metricProps: AlarmMetricFields) {
    if (!props.evaluationWindow?._isWallClockWindow) {
      return;
    }

    const timeZoneName = props.evaluationWindow._timeZoneName;
    if (timeZoneName !== undefined && !Token.isUnresolved(timeZoneName)) {
      if (timeZoneName.length < 1 || timeZoneName.length > WALL_CLOCK_TIME_ZONE_MAX_LENGTH) {
        throw new ValidationError(
          lit`WallClockWindowInvalidTimeZoneLength`,
          `The time zone of a wall clock window must be between 1 and ${WALL_CLOCK_TIME_ZONE_MAX_LENGTH} characters long, got ${timeZoneName.length} characters`,
          this,
        );
      }
      const offsetSeconds = resolveTimeZoneOffsetSeconds(timeZoneName);
      if (offsetSeconds === 'invalid') {
        throw new ValidationError(
          lit`WallClockWindowInvalidTimeZone`,
          `The time zone of a wall clock window must be an IANA time zone name, a UTC offset between -18:00 and +18:00 such as '+05:30', or such an offset prefixed with 'UTC', 'GMT' or 'UT', got '${timeZoneName}'`,
          this,
        );
      }
      if (offsetSeconds !== undefined && offsetSeconds % WALL_CLOCK_TIME_ZONE_OFFSET_ALIGNMENT_SECONDS !== 0) {
        throw new ValidationError(
          lit`WallClockWindowTimeZoneOffsetNotMultipleOfFiveMinutes`,
          `The UTC offset of a wall clock window time zone must be a multiple of 5 minutes, got '${timeZoneName}'`,
          this,
        );
      }
    }

    for (const period of collectMetricPeriods(metricProps)) {
      if (!WALL_CLOCK_SUPPORTED_PERIODS.includes(period)) {
        throw new ValidationError(
          lit`WallClockWindowUnsupportedPeriod`,
          `When a wall clock window is used, all metric periods must be one of ${WALL_CLOCK_SUPPORTED_PERIODS.join(', ')} seconds, got ${period}`,
          this,
        );
      }
    }

    const evaluationPeriods = props.evaluationPeriods;
    if (Token.isUnresolved(evaluationPeriods)) {
      return;
    }
    for (const period of collectMetricsInsightsPeriods(metricProps)) {
      const timeRange = period * (evaluationPeriods + 1);
      if (timeRange > METRICS_INSIGHTS_MAX_TIME_RANGE_SECONDS) {
        throw new ValidationError(
          lit`WallClockWindowMetricsInsightsTimeRangeExceeded`,
          `A Metrics Insights alarm with a wall clock window must have period * (evaluationPeriods + 1) of at most ${METRICS_INSIGHTS_MAX_TIME_RANGE_SECONDS} seconds (3 hours), got ${period} * (${evaluationPeriods} + 1) = ${timeRange}`,
          this,
        );
      }
    }
  }
}

/**
 * The fields an CfnAlarm that represent a Metric
 *
 * "Legacy" metrics are represented with a set of fields at the top level
 * of the Alarm. "Modern" metrics are in a `metrics[]` array in the alarm
 * and have more features, like metric math.
 */
type AlarmMetricFields = Pick<CfnAlarmProps, 'dimensions' | 'namespace' | 'metricName' | 'period' | 'statistic' | 'extendedStatistic' | 'unit' | 'metrics'>;

/**
 * The metric periods (in seconds) supported by wall clock evaluation windows
 *
 * 1 minute, 5 minutes, 1 hour, 1 day, 1 week.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html
 */
const WALL_CLOCK_SUPPORTED_PERIODS = [60, 300, 3_600, 86_400, 604_800];

/**
 * The maximum length of a wall clock window time zone
 *
 * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-cloudwatch-alarm-wallclockwindow.html
 */
const WALL_CLOCK_TIME_ZONE_MAX_LENGTH = 50;

/**
 * The UTC offset of a wall clock window time zone must be a multiple of this many seconds (5 minutes)
 */
const WALL_CLOCK_TIME_ZONE_OFFSET_ALIGNMENT_SECONDS = 300;

/**
 * The prefixes a fixed UTC offset may carry, longest first
 */
const TIME_ZONE_OFFSET_PREFIXES = ['UTC', 'GMT', 'UT'];

/**
 * The form of a region-based time zone ID, such as `America/New_York`
 */
const TIME_ZONE_REGION_ID = /^[A-Za-z][A-Za-z0-9~/._+-]+$/;

/**
 * The UTC offset, in seconds, that a wall clock window time zone resolves to
 *
 * Applies the rules CloudWatch uses for the forms that do not need a time zone database:
 *
 * - `Z`, `UTC`, `GMT` and `UT` are UTC;
 * - a value that starts with `+` or `-`, optionally after `UTC`, `GMT` or `UT`, is a fixed
 *   offset (see `parseTimeZoneOffsetSeconds`);
 * - any other value is a region ID such as `America/New_York`, which must start with a letter
 *   and contain only letters, digits and `~/._+-`.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html#wall-clock-timezone
 *
 * @returns the size of the offset in seconds for a fixed offset, `undefined` for a region ID
 * (the service decides whether the region exists), or `'invalid'` for any other value.
 */
function resolveTimeZoneOffsetSeconds(timeZoneName: string): number | 'invalid' | undefined {
  if (timeZoneName.length <= 1 || timeZoneName.startsWith('+') || timeZoneName.startsWith('-')) {
    return parseTimeZoneOffsetSeconds(timeZoneName) ?? 'invalid';
  }

  const prefix = TIME_ZONE_OFFSET_PREFIXES.find((candidate) => timeZoneName.startsWith(candidate));
  if (prefix !== undefined) {
    if (timeZoneName.length === prefix.length) {
      return 0;
    }
    if (['+', '-'].includes(timeZoneName.charAt(prefix.length))) {
      return parseTimeZoneOffsetSeconds(timeZoneName.substring(prefix.length)) ?? 'invalid';
    }
  }

  return TIME_ZONE_REGION_ID.test(timeZoneName) ? undefined : 'invalid';
}

/**
 * Parse a fixed UTC offset
 *
 * Accepts `Z`, `+h`, `+hh`, `+hh:mm`, `+hhmm`, `+hh:mm:ss` and `+hhmmss` (with `+` or `-`),
 * between -18:00 and +18:00.
 *
 * @returns the size of the offset in seconds, or `undefined` if the value is not a valid offset.
 */
function parseTimeZoneOffsetSeconds(offsetId: string): number | undefined {
  if (offsetId === 'Z') {
    return 0;
  }

  const match = /^[+-](\d{1,2})$/.exec(offsetId)
    ?? /^[+-](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offsetId)
    ?? /^[+-](\d{2})(\d{2})(\d{2})?$/.exec(offsetId);
  if (!match) {
    return undefined;
  }

  const [hours, minutes, seconds] = [match[1], match[2] ?? '0', match[3] ?? '0'].map(Number);
  if (hours > 18 || minutes > 59 || seconds > 59 || (hours === 18 && (minutes > 0 || seconds > 0))) {
    return undefined;
  }
  return hours * 3_600 + minutes * 60 + seconds;
}

/**
 * The longest time range (period * evaluation periods) a Metrics Insights alarm may evaluate
 *
 * With a wall clock window the service reserves one extra period, so the check uses
 * `period * (evaluationPeriods + 1)`.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html#wall-clock-supported-periods
 */
const METRICS_INSIGHTS_MAX_TIME_RANGE_SECONDS = 3 * 3_600;

/**
 * Collect all concrete (non-token) metric periods from the rendered alarm metric fields
 *
 * Covers both the legacy top-level `period` field and the modern `metrics[]` array,
 * where a period can live on the metric stat or on a math expression entry.
 */
function collectMetricPeriods(metricProps: AlarmMetricFields): number[] {
  const periods = new Array<number>();
  const addIfConcrete = (period?: number) => {
    if (period !== undefined && !Token.isUnresolved(period)) {
      periods.push(period);
    }
  };

  addIfConcrete(metricProps.period);

  const metrics = metricProps.metrics;
  if (metrics !== undefined && !Token.isUnresolved(metrics) && Array.isArray(metrics)) {
    for (const entry of metrics) {
      if (Token.isUnresolved(entry)) {
        continue;
      }
      const query = entry as CfnAlarm.MetricDataQueryProperty;
      addIfConcrete(query.period);
      if (query.metricStat !== undefined && !Token.isUnresolved(query.metricStat)) {
        addIfConcrete((query.metricStat as CfnAlarm.MetricStatProperty).period);
      }
    }
  }

  return periods;
}

/**
 * Collect the concrete (non-token) periods of Metrics Insights queries in the rendered alarm metrics
 *
 * A Metrics Insights query is a `metrics[]` entry whose expression starts with `SELECT`;
 * ordinary metric math expressions and metric stats are not included.
 */
function collectMetricsInsightsPeriods(metricProps: AlarmMetricFields): number[] {
  const periods = new Array<number>();
  const metrics = metricProps.metrics;
  if (metrics === undefined || Token.isUnresolved(metrics) || !Array.isArray(metrics)) {
    return periods;
  }
  for (const entry of metrics) {
    if (Token.isUnresolved(entry)) {
      continue;
    }
    const query = entry as CfnAlarm.MetricDataQueryProperty;
    if (query.expression === undefined || Token.isUnresolved(query.expression) || !isMetricsInsightsQuery(query.expression)) {
      continue;
    }
    if (query.period !== undefined && !Token.isUnresolved(query.period)) {
      periods.push(query.period);
    }
  }
  return periods;
}

/**
 * Check if a metric is already an anomaly detection metric
 *
 * This checks if the metric is a MathExpression with an ANOMALY_DETECTION_BAND expression
 */
function isAnomalyDetectionMetric(metric: IMetric): boolean {
  let isAnomalyDetection = false;

  dispatchMetric(metric, {
    withStat() {
      // Not an anomaly detection metric
      isAnomalyDetection = false;
    },
    withMathExpression(mathExpr) {
      // Check if the expression is an anomaly detection band
      isAnomalyDetection = mathExpr.expression.includes('ANOMALY_DETECTION_BAND');
    },
    withSearchExpression() {
      // Search expressions return multiple metrics; anomaly is only applicable for a single metric
      isAnomalyDetection = false;
    },
  });

  return isAnomalyDetection;
}

/**
 * CloudWatch Alarm that uses anomaly detection to trigger alarms
 *
 * This alarm type is specifically designed for use with anomaly detection operators
 * like LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD.
 */
@propertyInjectable
export class AnomalyDetectionAlarm extends Alarm {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.AnomalyDetectionAlarm';

  constructor(scope: Construct, id: string, props: AnomalyDetectionAlarmProps) {
    super(scope, id, {
      ...props,
      comparisonOperator: props.comparisonOperator ?? ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD,
      metric: Metric.anomalyDetectionFor({
        ...props,
        period: metricPeriod(props.metric), // AnomalyDetectionAlarmProps.period is deprecated - the guidance recommends encoding the period in the metric itself.
      }),
      threshold: Alarm.ANOMALY_DETECTION_NO_THRESHOLD,
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    if (props.comparisonOperator && !isAnomalyDetectionOperator(props.comparisonOperator)) {
      throw new ValidationError(lit`AnomalyDetectionOperatorRequired`, `Must use one of the anomaly detection operators, got ${props.comparisonOperator}`, this);
    }
  }
}

function definitelyDifferent(x: string | undefined, y: string) {
  return x && !Token.isUnresolved(y) && x !== y;
}

/**
 * Whether there is a search value, the value of the alarm stack is a token, and the search value is not that token
 *
 * CDK cannot compare such a search value with the value of the alarm stack at synth.
 */
function notCheckable(searchValue: string | undefined, stackValue: string): boolean {
  return searchValue !== undefined && Token.isUnresolved(stackValue) && searchValue !== stackValue;
}

/**
 * The warning for the search values that CDK cannot compare with the alarm stack at synth
 *
 * It names only those values: the account, the region, or both.
 */
function notCheckedMessage(expr: MetricExpressionConfig, account: boolean, region: boolean): string {
  const searchAccount = `searchAccount ${JSON.stringify(expr.searchAccount)}`;
  const searchRegion = `searchRegion ${JSON.stringify(expr.searchRegion)}`;
  if (account && region) {
    return `CDK cannot check at synth that ${searchAccount} and ${searchRegion} are the account and region of the alarm. `
      + 'The account and region of the alarm stack are tokens. These values do not change which metrics the alarm reads, '
      + 'because the alarm template has no field for them.';
  }
  const [value, name] = account ? [searchAccount, 'account'] : [searchRegion, 'region'];
  return `CDK cannot check at synth that ${value} is the ${name} of the alarm. The ${name} of the alarm stack is a token. `
    + 'This value does not change which metrics the alarm reads, because the alarm template has no field for it.';
}

/**
 * Whether the expression is a Metrics Insights query, which starts with `SELECT`
 */
function isMetricsInsightsQuery(expression: string): boolean {
  return /^\s*SELECT\b/i.test(expression);
}

/**
 * Return a human readable string for this period
 *
 * We know the seconds are always one of a handful of allowed values.
 */
function describePeriod(seconds: number) {
  if (seconds === 60) { return '1 minute'; }
  if (seconds === 1) { return '1 second'; }
  if (seconds > 60) { return (seconds / 60) + ' minutes'; }
  return seconds + ' seconds';
}

function mathExprHasSubmetrics(expr: MetricExpressionConfig) {
  return Object.keys(expr.usingMetrics).length > 0;
}

function assertSubmetricsCount(scope: Construct, expr: MetricExpressionConfig) {
  if (Object.keys(expr.usingMetrics).length > 10) {
    // https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html#alarms-on-metric-math-expressions
    throw new ValidationError(lit`TooManyMetricsInMathExpression`, 'Alarms on math expressions cannot contain more than 10 individual metrics', scope);
  }
}

type Writeable<T> = { -readonly [P in keyof T]: T[P] };
