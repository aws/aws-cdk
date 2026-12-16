import type { Construct } from 'constructs';
import type { IAlertRef } from './cloudwatch.generated';
import type { AlertState } from './omni-alert-rule';

/**
 * When and where a CloudWatch Omni alert sends a notification.
 */
export interface AlertNotificationRule {
  /**
   * Up to 4 states that trigger the rule.
   *
   * @default - every state
   */
  readonly states?: AlertState[];

  /**
   * Where the notification goes.
   */
  readonly target: IAlertTarget;
}

/**
 * The kind of a CloudWatch Omni alert notification target.
 */
export class AlertTargetType {
  /**
   * An Amazon SNS topic.
   */
  public static readonly SNS = new AlertTargetType('sns');

  /**
   * A Slack integration.
   */
  public static readonly SLACK = new AlertTargetType('slack');

  /**
   * A PagerDuty integration.
   */
  public static readonly PAGERDUTY = new AlertTargetType('pagerduty');

  /**
   * An external agent integration in the alert's account and Region, which the alert asks for an investigation.
   *
   * A rule with this target must list one or more of `WARNING`, `CRITICAL` and `NODATA` in its states.
   */
  public static readonly INVESTIGATION = new AlertTargetType('investigation');

  /**
   * A target type without a static member, for types the service adds later.
   *
   * @param value the CloudFormation `Type` value
   */
  public static of(value: string): AlertTargetType {
    return new AlertTargetType(value);
  }

  private constructor(
    /**
     * The CloudFormation `Type` value.
     */
    public readonly value: string,
  ) {}
}

/**
 * The CloudFormation `Target` of a notification rule.
 */
export interface AlertTargetConfig {
  /**
   * The kind of target.
   */
  readonly type: AlertTargetType;

  /**
   * The ARN of the SNS topic or the integration.
   */
  readonly arn: string;

  /**
   * Up to 20 target-specific values, each up to 1,024 characters.
   *
   * @default - none
   */
  readonly metadata?: { [key: string]: string };
}

/**
 * Where a CloudWatch Omni alert sends a notification.
 */
export interface IAlertTarget {
  /**
   * Returns the target of a notification rule. Called once for each notification rule that uses the target.
   *
   * @param scope the alert itself; a construct the target creates under it is a child of the alert
   * @param alert the alert that sends to the target
   */
  bind(scope: Construct, alert: IAlertRef): AlertTargetConfig;
}

/**
 * Options for a notification target.
 */
export interface AlertTargetOptions {
  /**
   * Up to 20 target-specific values, each up to 1,024 characters.
   *
   * @default - none
   */
  readonly metadata?: { [key: string]: string };
}

/**
 * The notification targets that a CloudWatch Omni alert can send to.
 *
 * Slack and PagerDuty integrations are connected in the CloudWatch console; an alert takes them by ARN.
 */
export class AlertTarget implements IAlertTarget {
  /**
   * A Slack integration, by ARN.
   *
   * The alert's access profile needs `cloudwatch:InvokeIntegration` on the integration for the channel.
   *
   * @param integrationArn the ARN of the integration
   * @param channel the name of the Slack channel to post to, rendered as the `channel` metadata value
   * @param options other target metadata; a `channel` key in it is replaced by `channel`
   */
  public static slack(integrationArn: string, channel: string, options: AlertTargetOptions = {}): AlertTarget {
    return new AlertTarget(AlertTargetType.SLACK, integrationArn, { ...options.metadata, channel });
  }

  /**
   * A PagerDuty integration, by ARN.
   *
   * The alert's access profile needs `cloudwatch:InvokeIntegration` on the integration.
   *
   * @param integrationArn the ARN of the integration
   * @param options the target metadata
   */
  public static pagerDuty(integrationArn: string, options: AlertTargetOptions = {}): AlertTarget {
    return new AlertTarget(AlertTargetType.PAGERDUTY, integrationArn, options.metadata);
  }

  /**
   * Any target type and ARN, for types without a factory.
   *
   * For an SNS topic, `SnsAlertTarget` in `aws-cdk-lib/aws-cloudwatch-actions` also lets the alert publish to the topic.
   *
   * @param type the kind of target
   * @param arn the ARN of the target
   * @param options the target metadata
   */
  public static of(type: AlertTargetType, arn: string, options: AlertTargetOptions = {}): AlertTarget {
    return new AlertTarget(type, arn, options.metadata);
  }

  private constructor(
    private readonly type: AlertTargetType,
    private readonly arn: string,
    private readonly metadata?: { [key: string]: string },
  ) {}

  public bind(_scope: Construct, _alert: IAlertRef): AlertTargetConfig {
    return { type: this.type, arn: this.arn, metadata: this.metadata };
  }
}
