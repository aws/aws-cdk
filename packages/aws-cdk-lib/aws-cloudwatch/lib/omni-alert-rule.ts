import type { IConstruct } from 'constructs';
import type { CfnAlert } from './cloudwatch.generated';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';

const ALLOWED_INTERVAL_SECONDS = [30, 60, 120, 300, 600, 900, 1800, 3600];

/**
 * The language of a CloudWatch Omni alert query.
 */
export class AlertQueryLanguage {
  /**
   * SQL, for logs and traces.
   */
  public static readonly SQL = new AlertQueryLanguage('SQL');

  /**
   * PromQL, for metrics.
   */
  public static readonly PROMQL = new AlertQueryLanguage('PROMQL');

  /**
   * A language without a static member, for languages the service adds later.
   *
   * @param value the CloudFormation `Language` value
   */
  public static of(value: string): AlertQueryLanguage {
    return new AlertQueryLanguage(value);
  }

  private constructor(
    /**
     * The CloudFormation `Language` value.
     */
    public readonly value: string,
  ) {}
}

/**
 * How a CloudWatch Omni alert result is compared with a threshold.
 */
export class AlertComparator {
  /**
   * The result is greater than the threshold.
   */
  public static readonly GREATER_THAN = new AlertComparator('GT');

  /**
   * The result is greater than or equal to the threshold.
   */
  public static readonly GREATER_THAN_OR_EQUAL = new AlertComparator('GTE');

  /**
   * The result is less than the threshold.
   */
  public static readonly LESS_THAN = new AlertComparator('LT');

  /**
   * The result is less than or equal to the threshold.
   */
  public static readonly LESS_THAN_OR_EQUAL = new AlertComparator('LTE');

  /**
   * A comparator without a static member, for comparators the service adds later.
   *
   * @param value the CloudFormation `Comparator` value
   */
  public static of(value: string): AlertComparator {
    return new AlertComparator(value);
  }

  private constructor(
    /**
     * The CloudFormation `Comparator` value.
     */
    public readonly value: string,
  ) {}
}

/**
 * A state of a CloudWatch Omni alert.
 */
export class AlertState {
  /**
   * The result is within every threshold.
   */
  public static readonly OK = new AlertState('OK');

  /**
   * The result is past the warning threshold.
   */
  public static readonly WARNING = new AlertState('WARNING');

  /**
   * The result is past the critical threshold.
   */
  public static readonly CRITICAL = new AlertState('CRITICAL');

  /**
   * The query returned nothing to evaluate.
   */
  public static readonly NODATA = new AlertState('NODATA');

  /**
   * A state without a static member, for states the service adds later.
   *
   * @param value the CloudFormation state value
   */
  public static of(value: string): AlertState {
    return new AlertState(value);
  }

  private constructor(
    /**
     * The CloudFormation state value.
     */
    public readonly value: string,
  ) {}
}

/**
 * The comparison and the thresholds of a CloudWatch Omni alert condition.
 *
 * Give at least one threshold.
 */
export interface AlertThresholdOptions {
  /**
   * How a result is compared with the thresholds.
   */
  readonly comparator: AlertComparator;

  /**
   * The value past which the alert enters `WARNING`.
   *
   * @default - no warning tier
   */
  readonly warningThreshold?: number;

  /**
   * The value past which the alert enters `CRITICAL`.
   *
   * @default - no critical tier
   */
  readonly criticalThreshold?: number;
}

/**
 * What a CloudWatch Omni alert compares with its thresholds.
 */
export class AlertCondition {
  /**
   * The number of rows the query returns. Renders `ThresholdMode` `COUNT_OF_RESULTS`.
   *
   * @param options the comparator and the thresholds
   */
  public static rowCount(options: AlertThresholdOptions): AlertCondition {
    return new AlertCondition({
      thresholdMode: 'COUNT_OF_RESULTS',
      ...renderThresholds(options),
    });
  }

  /**
   * The value of a field in each row, each row tracked as a contributor. Renders `ThresholdMode`
   * `FIELD_VALUE`.
   *
   * For a PromQL query, the series value is in the field `value`.
   *
   * @param field the name of the field, up to 256 characters
   * @param options the comparator and the thresholds
   */
  public static fieldValue(field: string, options: AlertThresholdOptions): AlertCondition {
    return new AlertCondition({
      thresholdMode: 'FIELD_VALUE',
      thresholdField: field,
      ...renderThresholds(options),
    });
  }

  /**
   * The CloudFormation `Condition` value.
   *
   * @internal
   */
  public readonly _condition: CfnAlert.ConditionProperty;

  private constructor(condition: CfnAlert.ConditionProperty) {
    this._condition = condition;
  }
}

/**
 * Options for a telemetry rule of a CloudWatch Omni alert.
 */
export interface TelemetryRuleOptions {
  /**
   * The query, 1 to 10,000 characters.
   */
  readonly query: string;

  /**
   * The language of the query.
   */
  readonly language: AlertQueryLanguage;

  /**
   * What is compared with the thresholds.
   */
  readonly condition: AlertCondition;

  /**
   * How often the query runs: 30 seconds, 1, 2, 5, 10, 15 or 30 minutes, or 1 hour.
   */
  readonly evaluationInterval: cdk.Duration;

  /**
   * How long results must stay past a threshold before the alert changes state.
   *
   * A whole multiple of `evaluationInterval`. Zero changes the state at once.
   *
   * @default - no pending duration
   */
  readonly pendingDuration?: cdk.Duration;

  /**
   * How long results must stay clear of the thresholds before the alert returns to `OK`.
   *
   * A whole multiple of `evaluationInterval`. Zero returns to `OK` at once.
   *
   * @default - no recovery duration
   */
  readonly recoveryDuration?: cdk.Duration;

  /**
   * The state the alert reports when the query returns nothing to evaluate.
   *
   * @default AlertState.NODATA
   */
  readonly treatNoDataAs?: AlertState;
}

/**
 * What a CloudWatch Omni alert evaluates.
 */
export class AlertRule {
  /**
   * A rule that runs a telemetry query and compares its result with thresholds.
   *
   * @param options the query, the condition and the evaluation schedule
   */
  public static telemetry(options: TelemetryRuleOptions): AlertRule {
    return new AlertRule(scope => {
      const interval = wholeSeconds(scope, 'evaluationInterval', options.evaluationInterval);
      if (!cdk.Token.isUnresolved(interval) && !ALLOWED_INTERVAL_SECONDS.includes(interval)) {
        throw new cdk.ValidationError(lit`AlertEvaluationIntervalInvalid`,
          `evaluationInterval must be one of ${ALLOWED_INTERVAL_SECONDS.join(', ')} seconds, got ${interval} seconds`, scope);
      }
      return {
        telemetryRule: {
          query: {
            expression: options.query,
            language: options.language.value,
          },
          condition: options.condition._condition,
          evaluation: {
            intervalSeconds: interval,
            pendingDurationSeconds: options.pendingDuration
              && multipleOfInterval(scope, 'pendingDuration', options.pendingDuration, interval),
            recoveryDurationSeconds: options.recoveryDuration
              && multipleOfInterval(scope, 'recoveryDuration', options.recoveryDuration, interval),
          },
          noData: options.treatNoDataAs ? { treatAs: options.treatNoDataAs.value } : undefined,
        },
      };
    });
  }

  private constructor(private readonly render: (scope: IConstruct) => CfnAlert.RuleProperty) {}

  /**
   * The CloudFormation `Rule` value.
   *
   * @param scope the alert that the rule belongs to
   * @internal
   */
  public _render(scope: IConstruct): CfnAlert.RuleProperty {
    return this.render(scope);
  }
}

function renderThresholds(options: AlertThresholdOptions): CfnAlert.ConditionProperty {
  return {
    comparator: options.comparator.value,
    warningThreshold: options.warningThreshold,
    criticalThreshold: options.criticalThreshold,
  };
}

function wholeSeconds(scope: IConstruct, prop: string, duration: cdk.Duration): number {
  const seconds = duration.toSeconds({ integral: false });
  if (!cdk.Token.isUnresolved(seconds) && !Number.isInteger(seconds)) {
    throw new cdk.ValidationError(lit`AlertDurationNotWholeSeconds`,
      `${prop} must be a whole number of seconds, got ${duration.toHumanString()}`, scope);
  }
  return seconds;
}

function multipleOfInterval(scope: IConstruct, prop: string, duration: cdk.Duration, interval: number): number {
  const seconds = wholeSeconds(scope, prop, duration);
  if (!cdk.Token.isUnresolved(seconds) && !cdk.Token.isUnresolved(interval) && seconds % interval !== 0) {
    throw new cdk.ValidationError(lit`AlertDurationNotMultipleOfInterval`,
      `${prop} must be a whole multiple of evaluationInterval (${interval} seconds), got ${seconds} seconds`, scope);
  }
  return seconds;
}
