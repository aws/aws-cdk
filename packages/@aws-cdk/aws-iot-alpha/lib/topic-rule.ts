import { CfnTopicRule } from 'aws-cdk-lib/aws-iot';
import type { IResource } from 'aws-cdk-lib/core';
import { ArnFormat, Resource, Stack, Validations } from 'aws-cdk-lib/core';
import type { IArrayBox } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Box, memoizedGetter, noBoxStackTraces } from 'aws-cdk-lib/core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from 'aws-cdk-lib/core/lib/metadata-resource';
import { propertyInjectable } from 'aws-cdk-lib/core/lib/prop-injectable';
import type { Construct } from 'constructs';
import type { IAction } from './action';
import type { IotSql } from './iot-sql';

/**
 * Represents an AWS IoT Rule
 */
export interface ITopicRule extends IResource {
  /**
   * The value of the topic rule Amazon Resource Name (ARN), such as
   * arn:aws:iot:us-east-2:123456789012:rule/rule_name
   *
   * @attribute
   */
  readonly topicRuleArn: string;

  /**
   * The name topic rule
   *
   * @attribute
   */
  readonly topicRuleName: string;
}

/**
 * Properties for defining an AWS IoT Rule
 */
export interface TopicRuleProps {
  /**
   * The name of the topic rule.
   * @default None
   */
  readonly topicRuleName?: string;

  /**
   * The actions associated with the topic rule.
   *
   * @default No actions will be perform
   */
  readonly actions?: IAction[];

  /**
   * A textual description of the topic rule.
   *
   * @default None
   */
  readonly description?: string;

  /**
   * The action AWS IoT performs when it is unable to perform a rule's action.
   *
   * @default - no action will be performed
   */
  readonly errorAction?: IAction;

  /**
   * Specifies whether the rule is enabled.
   *
   * @default true
   */
  readonly enabled?: boolean;

  /**
   * A simplified SQL syntax to filter messages received on an MQTT topic and push the data elsewhere.
   *
   * @see https://docs.aws.amazon.com/iot/latest/developerguide/iot-sql-reference.html
   */
  readonly sql: IotSql;
}

/**
 * Defines an AWS IoT Rule in this stack.
 */
@propertyInjectable
@noBoxStackTraces
export class TopicRule extends Resource implements ITopicRule {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = '@aws-cdk.aws-iot-alpha.TopicRule';

  /**
   * Import an existing AWS IoT Rule provided an ARN
   *
   * @param scope - The parent creating construct (usually `this`).
   * @param id - The construct's name.
   * @param topicRuleArn - AWS IoT Rule ARN (i.e. arn:aws:iot:<region>:<account-id>:rule/MyRule).
   */
  public static fromTopicRuleArn(scope: Construct, id: string, topicRuleArn: string): ITopicRule {
    const parts = Stack.of(scope).splitArn(topicRuleArn, ArnFormat.SLASH_RESOURCE_NAME);
    if (!parts.resourceName) {
      throw new Error(`Missing topic rule name in ARN: '${topicRuleArn}'`);
    }
    const resourceName = parts.resourceName;

    class Import extends Resource implements ITopicRule {
      public readonly topicRuleArn = topicRuleArn;
      public readonly topicRuleName = resourceName;
    }
    return new Import(scope, id, {
      environmentFromArn: topicRuleArn,
    });
  }

  private readonly actions: IArrayBox<CfnTopicRule.ActionProperty>;
  private readonly resource: CfnTopicRule;

  constructor(scope: Construct, id: string, props: TopicRuleProps) {
    super(scope, id, {
      physicalName: props.topicRuleName,
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.actions = Box.fromArray([], { omitEmpty: false });
    const sqlConfig = props.sql.bind(this);

    this.resource = new CfnTopicRule(this, 'Resource', {
      ruleName: this.physicalName,
      topicRulePayload: {
        actions: this.actions,
        awsIotSqlVersion: sqlConfig.awsIotSqlVersion,
        description: props.description,
        errorAction: props.errorAction?._bind(this).configuration,
        ruleDisabled: props.enabled === undefined ? undefined : !props.enabled,
        sql: sqlConfig.sql,
      },
    });
    Validations.of(this).acknowledge({
      id: 'CloudFormation-Validate::W9009',
      reason: 'topicRulePayload is deprecated, but we are using it for historical reasons',
    });

    props.actions?.forEach(action => {
      this.addAction(action);
    });
  }

  /**
   * Arn of this topic rule
   * @attribute
   */
  @memoizedGetter
  public get topicRuleArn(): string {
    return this.getResourceArnAttribute(this.resource.attrArn, {
      service: 'iot',
      resource: 'rule',
      resourceName: this.physicalName,
    });
  }

  /**
   * Name of this topic rule
   * @attribute
   */
  @memoizedGetter
  public get topicRuleName(): string {
    return this.getResourceNameAttribute(this.resource.ref);
  }

  /**
   * Add a action to the topic rule.
   *
   * @param action - the action to associate with the topic rule.
   */
  @MethodMetadata()
  public addAction(action: IAction): void {
    const { configuration } = action._bind(this);

    const keys = Object.keys(configuration);
    if (keys.length === 0) {
      throw new Error('An action property cannot be an empty object.');
    }
    if (keys.length > 1) {
      throw new Error(`An action property cannot have multiple keys, received: ${keys}`);
    }

    this.actions.push(configuration);
  }
}
