import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `DistributeByPercentage` action.
 */
export interface DistributeByPercentageProps extends ActionProps {}

/**
 * Sends a share of contacts down each of several branches.
 *
 * Amazon Connect Customer draws a number for every contact that reaches the action and
 * takes the branch that number falls in, so the split is random per contact
 * rather than a strict round robin — over a few contacts the shares will not
 * match, over many they will. Use it to trial a new flow on a slice of traffic,
 * or to spread contacts across queues.
 *
 * Each `addBranch` call takes its percentage out of what is left, and whatever
 * is not claimed by a branch follows the transition set with `next`. Because the
 * branches are compared against a draw that stops at 100, they can claim at most
 * 99% between them: the remaining 1% is the smallest share `next` can be left
 * with.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const newFlow: connectflows.TransferToFlow;
 *
 * const split = new connectflows.DistributeByPercentage(this, 'Split');
 * split.addBranch(10, newFlow);
 * split.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-distributebypercentage.html
 */
export class DistributeByPercentage extends NonTerminalAction {
  private allocated = 0;

  constructor(scope: Construct, id: string, props: DistributeByPercentageProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.DISTRIBUTE_BY_PERCENTAGE;
  }

  /**
   * Send `percentage` per cent of the contacts that reach this action to
   * `action`.
   *
   * Percentages accumulate: two 10% branches take a tenth of the contacts each,
   * not a tenth and then a tenth of the rest. They must total at most 99%, so
   * that some share is always left for `next`.
   *
   * @param percentage the share of contacts to send to `action`, as a whole number of per cent
   * @param action the action to run for that share
   */
  public addBranch(percentage: number, action: Action): void {
    const allocated = this.allocated + percentage;

    // The service draws from 1 to 100 and takes the first matching condition, so
    // each branch is bounded by everything before it plus its own share.
    this.addConditionTransition(Condition.numberLessThan(allocated + 1), action);
    this.allocated = allocated;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderParameters(): object {
    return {};
  }
}
