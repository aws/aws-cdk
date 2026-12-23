import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `CheckSegmentMembershipForCustomerProfile` action.
 */
export interface CheckSegmentMembershipForCustomerProfileProps extends ActionProps {
  /**
   * The customer profile to check, as a profile id or a reference to one, such
   * as `$.Customer.ProfileId` after a `GetCustomerProfile`.
   */
  readonly profileId: ParameterValue;

  /**
   * The name of the Customer Profiles segment to check membership of.
   */
  readonly segmentName: ParameterValue;
}

/**
 * Branches on whether a customer profile belongs to an Amazon Connect Customer
 * Profiles segment.
 *
 * Amazon Connect Customer requires both branches to be routed, so call `whenInSegment`
 * and `whenNotInSegment` once each. It also requires exactly one error
 * transition, `ActionErrorType.NO_MATCHING_ERROR`, which this library falls
 * through to `next` when it is not handled explicitly.
 *
 * @example
 * declare const vipQueue: connectflows.UpdateContactTargetQueue;
 * declare const standardQueue: connectflows.UpdateContactTargetQueue;
 *
 * const check = new connectflows.CheckSegmentMembershipForCustomerProfile(this, 'IsVip', {
 *   profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
 *   segmentName: connectflows.ParameterValue.fromString('vip-customers'),
 * });
 * check.whenInSegment(vipQueue);
 * check.whenNotInSegment(standardQueue);
 * check.next(standardQueue);
 */
export class CheckSegmentMembershipForCustomerProfile extends NonTerminalAction {
  private readonly props: CheckSegmentMembershipForCustomerProfileProps;
  private routesInSegment = false;
  private routesNotInSegment = false;

  constructor(scope: Construct, id: string, props: CheckSegmentMembershipForCustomerProfileProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CHECK_SEGMENT_MEMBERSHIP_FOR_CUSTOMER_PROFILE;
  }

  /**
   * Continue the flow with `action` when the profile is in the segment.
   *
   * @param action the action to run for a member of the segment
   */
  public whenInSegment(action: Action): void {
    this.routesInSegment = this.claimBranch(this.routesInSegment, 'whenInSegment');
    this.addConditionTransition(Condition.isEqualTo('True'), action);
  }

  /**
   * Continue the flow with `action` when the profile is not in the segment.
   *
   * @param action the action to run for a profile outside the segment
   */
  public whenNotInSegment(action: Action): void {
    this.routesNotInSegment = this.claimBranch(this.routesNotInSegment, 'whenNotInSegment');
    this.addConditionTransition(Condition.isEqualTo('False'), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderTransitions(): object {
    const missing = [
      ...this.routesInSegment ? [] : ['whenInSegment()'],
      ...this.routesNotInSegment ? [] : ['whenNotInSegment()'],
    ];
    if (missing.length > 0) {
      throw new ValidationError(
        lit`SegmentMembershipMissingBranch`,
        `action ${JSON.stringify(this.identifier)} must route both of its branches, but ${missing.join(', ')} ` +
          'was not called; Amazon Connect rejects a CheckSegmentMembershipForCustomerProfile without both',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      ProfileRequestData: {
        ProfileId: this.props.profileId.jsonValue,
        SegmentName: this.props.segmentName.jsonValue,
      },
    };
  }

  /**
   * Record that a branch has been routed, refusing a second call that would
   * render the same condition twice.
   */
  private claimBranch(alreadyRouted: boolean, methodName: string): boolean {
    if (alreadyRouted) {
      throw new ValidationError(
        lit`DuplicateSegmentMembershipBranch`,
        `action ${JSON.stringify(this.identifier)} already has that branch; call ${methodName}() only once`,
        this,
      );
    }
    return true;
  }
}
