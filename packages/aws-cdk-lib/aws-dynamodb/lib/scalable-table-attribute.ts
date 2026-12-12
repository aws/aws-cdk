import type { Construct } from 'constructs';
import type { UtilizationScalingProps } from './scalable-attribute-api';
import * as appscaling from '../../aws-applicationautoscaling';
import { Annotations, Stack } from '../../core';

/**
 * Properties for a ScalableTableAttribute
 */
export interface ScalableTableAttributeProps extends appscaling.BaseScalableAttributeProps {
  /**
   * The resource ID with the literal name of the table, when the app sets `tableName` to a value that is not a token
   *
   * @default - only `resourceId` identifies the scalable target
   */
  readonly literalResourceId?: string;
}

/**
 * A scalable table attribute
 */
export class ScalableTableAttribute extends appscaling.BaseScalableAttribute {
  private scalingPolicyCreated = false;
  private readonly literalResourceId?: string;

  constructor(scope: Construct, id: string, props: ScalableTableAttributeProps) {
    super(scope, id, props);
    this.literalResourceId = props.literalResourceId;
    // A validation, because the app can add the policy after it calls the autoScale*Capacity() method.
    this.node.addValidation({
      validate: () => {
        if (!this.scalingPolicyCreated && !this.hasScalingPolicyInApp()) {
          Annotations.of(this).addWarningV2('@aws-cdk/aws-dynamodb:autoScalingWithoutPolicy',
            `CDK found no scaling policy and no scheduled action for auto scaling of ${props.dimension}. Without one, ` +
            'the capacity does not change when the load changes. Call scaleOnUtilization() or scaleOnSchedule() on ' +
            'the object that the autoScale*Capacity() method returned. If this scalable target has a scaling policy ' +
            'or a scheduled action that CDK does not detect, acknowledge this warning.');
        }
        return [];
      },
    });
  }

  /**
   * Scale out or in based on time
   */
  public scaleOnSchedule(id: string, action: appscaling.ScalingSchedule) {
    this.scalingPolicyCreated = true;
    super.doScaleOnSchedule(id, action);
  }

  /**
   * Scale out or in to keep utilization at a given level
   */
  public scaleOnUtilization(props: UtilizationScalingProps) {
    if (props.targetUtilizationPercent < 10 || props.targetUtilizationPercent > 90) {
      throw new RangeError(`targetUtilizationPercent for DynamoDB scaling must be between 10 and 90 percent, got: ${props.targetUtilizationPercent}`);
    }
    this.scalingPolicyCreated = true;
    const predefinedMetric = this.props.dimension.indexOf('ReadCapacity') === -1
      ? appscaling.PredefinedMetric.DYNAMODB_WRITE_CAPACITY_UTILIZATION
      : appscaling.PredefinedMetric.DYNAMODB_READ_CAPACITY_UTILIZATION;

    super.doScaleToTrackMetric('Tracking', {
      policyName: props.policyName,
      disableScaleIn: props.disableScaleIn,
      scaleInCooldown: props.scaleInCooldown,
      scaleOutCooldown: props.scaleOutCooldown,
      targetValue: props.targetUtilizationPercent,
      predefinedMetric,
    });
  }

  /** @internal */
  public get _scalingPolicyCreated(): boolean {
    return this.scalingPolicyCreated;
  }

  /**
   * Whether a `CfnScalingPolicy` in the app uses this scalable target. A `StepScalingPolicy` or a
   * `TargetTrackingScalingPolicy` creates one. The `CfnScalingPolicy` must be in a stack whose `account` and `region`
   * are equal to those of the stack of this attribute. Its `scalingTargetId` must be the target, or its `resourceId`
   * and `scalableDimension` must be those of the target. The method checks the account and Region because a policy
   * applies only to a scalable target registered in its own account and Region.
   */
  private hasScalingPolicyInApp(): boolean {
    const scalableTargetId = this.scalableTargetRef.resourceId;
    return this.node.root.node.findAll().some((c) => appscaling.CfnScalingPolicy.isCfnScalingPolicy(c)
      && this.isInSameEnvironment(c)
      && (c.scalingTargetId === scalableTargetId ||
        ((c.resourceId === this.props.resourceId || this.isLiteralResourceId(c.resourceId))
          && c.scalableDimension === this.props.dimension)));
  }

  /**
   * Whether the resource ID is the resource ID of the target with the literal table name
   */
  private isLiteralResourceId(resourceId: string | undefined): boolean {
    return this.literalResourceId !== undefined && resourceId === this.literalResourceId;
  }

  /**
   * Whether the construct is in a stack whose `account` and `region` are equal to those of the stack of this attribute
   */
  private isInSameEnvironment(construct: Construct): boolean {
    const otherStack = Stack.of(construct);
    const stack = Stack.of(this);
    return otherStack.account === stack.account && otherStack.region === stack.region;
  }
}

/**
 * Properties for enabling DynamoDB capacity scaling
 */
export interface EnableScalingProps {
  /**
   * Minimum capacity to scale to
   */
  minCapacity: number;

  /**
   * Maximum capacity to scale to
   */
  maxCapacity: number;
}
