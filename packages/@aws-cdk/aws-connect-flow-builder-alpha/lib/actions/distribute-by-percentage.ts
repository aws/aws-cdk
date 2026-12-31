import { Token, ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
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
    super(scope, id, ActionType.of('DistributeByPercentage'), props);
  }

  /**
   * Send `percentage` per cent of the contacts that reach this action to
   * `action`.
   *
   * Percentages accumulate: two 10% branches take a tenth of the contacts each,
   * not a tenth and then a tenth of the rest. They must total at most 99%, so
   * that some share is always left for `next`.
   *
   * @param percentage the share of contacts to send to `action`, as a whole number of per cent known at
   * synthesis; a value that resolves later is rejected
   * @param action the action to run for that share
   */
  public addBranch(percentage: number, action: Action): void {
    // The branches are rendered as running totals, which have to be computed here.
    if (Token.isUnresolved(percentage)) {
      throw new ValidationError(
        lit`InvalidDistributionPercentage`,
        `a branch of action ${JSON.stringify(this.identifier)} was given a percentage that resolves later; ` +
          'DistributeByPercentage needs every percentage as a number known at synthesis',
        this,
      );
    }
    if (percentage < 0) {
      throw new ValidationError(
        lit`InvalidDistributionPercentage`,
        `a branch of action ${JSON.stringify(this.identifier)} gets ${percentage}%; a percentage can't be negative`,
        this,
      );
    }
    const allocated = this.allocated + percentage;
    // Each branch renders as "less than the running total + 1", and Connect
    // Customer rejects a comparison above 100, so at most 99% can be assigned;
    // the rest goes to next().
    if (allocated > 99) {
      throw new ValidationError(
        lit`InvalidDistributionPercentage`,
        `the branches of action ${JSON.stringify(this.identifier)} add up to ${allocated}%, more than the 99% ` +
          'that can be assigned; at least 1% has to be left for next()',
        this,
      );
    }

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
