import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';
import type { HoursOfOperationValue } from '../resource-values';

/**
 * The operand of the branch taken inside the configured hours.
 */
const WITHIN_HOURS = 'True';

/**
 * The operand of the branch taken outside the configured hours.
 */
const OUTSIDE_HOURS = 'False';

/**
 * Properties for a `CheckHoursOfOperation` action.
 */
export interface CheckHoursOfOperationProps extends ActionProps {
  /**
   * The hours of operation to check the current time against.
   *
   * An `.../operating-hours/<id>` ARN or a bare hours of operation id.
   *
   * @default - the hours of operation of the queue the contact is currently targeting
   */
  readonly hoursOfOperation?: HoursOfOperationValue;
}

/**
 * Branches the flow on whether the contact has arrived inside a set of hours of
 * operation.
 *
 * Left without `hoursOfOperation` the action checks the hours of whichever queue
 * the contact is currently targeting, so put it after an
 * `UpdateContactTargetQueue` — with no target queue there are no hours to check
 * and the action raises `ActionErrorType.NO_MATCHING_ERROR`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const toQueue: connectflows.TransferContactToQueue;
 * declare const closedMessage: connectflows.MessageParticipant;
 *
 * const hours = new connectflows.CheckHoursOfOperation(this, 'CheckHours');
 * hours.whenWithinHours(toQueue);
 * hours.whenOutsideHours(closedMessage);
 * hours.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-checkhoursofoperation.html
 */
export class CheckHoursOfOperation extends NonTerminalAction {
  private readonly hoursOfOperation?: HoursOfOperationValue;

  constructor(scope: Construct, id: string, props: CheckHoursOfOperationProps = {}) {
    super(scope, id, ActionType.of('CheckHoursOfOperation'), props);
    this.hoursOfOperation = props.hoursOfOperation;
  }

  /**
   * Continue the flow with `action` when the contact arrived inside the hours of
   * operation.
   *
   * @param action the action to run when the hours are open
   */
  public whenWithinHours(action: Action): void {
    this.routeBranchOnce('WithinHours', 'a within-hours branch', 'whenWithinHours()');
    this.addConditionTransition(Condition.isEqualTo(WITHIN_HOURS), action);
  }

  /**
   * Continue the flow with `action` when the contact arrived outside the hours
   * of operation.
   *
   * @param action the action to run when the hours are closed
   */
  public whenOutsideHours(action: Action): void {
    this.routeBranchOnce('OutsideHours', 'an outside-hours branch', 'whenOutsideHours()');
    this.addConditionTransition(Condition.isEqualTo(OUTSIDE_HOURS), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      HoursOfOperationId: this.hoursOfOperation?.jsonValue,
    });
  }
}
