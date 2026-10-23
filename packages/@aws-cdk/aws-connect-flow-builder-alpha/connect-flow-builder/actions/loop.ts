import { Tokenization, ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { requireWholeNumber } from '../private/checks';

/**
 * The branch taken while the loop still has iterations left.
 */
const CONTINUE_LOOPING = 'ContinueLooping';

/**
 * The branch taken once the loop has run its course.
 */
const DONE_LOOPING = 'DoneLooping';

/**
 * Properties for a `Loop` action.
 */
export interface LoopProps extends ActionProps {
  /**
   * How many times to take the looping branch before giving up and taking the
   * done branch.
   *
   * Must be between 0 and 100. The count is per contact, and it is what stops
   * the loop — nothing else does.
   */
  readonly loopCount: number;
}

/**
 * Repeats part of a flow a fixed number of times, then moves on.
 *
 * The action counts how often the contact has passed through it. For the first
 * `loopCount` passes it takes the `whenLooping` branch, and after that the
 * `whenDoneLooping` branch. Both branches are required, because Amazon Connect Customer
 * rejects a `Loop` that only routes one of them.
 *
 * Point `whenLooping` at the start of the section to repeat, and have that
 * section come back here. Because the count bounds it, this is the safe way to
 * retry a prompt — unlike a bare transition back to an earlier action, which
 * repeats until the service ends the contact.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const menu: connectflows.GetParticipantInput;
 * declare const giveUp: connectflows.MessageParticipant;
 *
 * const retry = new connectflows.Loop(this, 'RetryMenu', { loopCount: 3 });
 * retry.whenLooping(menu);
 * retry.whenDoneLooping(giveUp);
 * retry.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/flow-control-actions-loop.html
 */
export class Loop extends NonTerminalAction {
  private readonly loopCount: number;
  private routesLooping = false;
  private routesDoneLooping = false;

  constructor(scope: Construct, id: string, props: LoopProps) {
    super(scope, id, props);

    requireWholeNumber(lit`InvalidLoopCount`, props.loopCount, 0, 'loopCount', this);
    this.loopCount = props.loopCount;
  }

  public get actionType(): ActionType {
    return ActionType.LOOP;
  }

  /**
   * Continue the flow with `action` while the loop has iterations left.
   *
   * This is the branch that goes round again, so it usually points back at the
   * first action of the section being repeated.
   *
   * @param action the action to run on each iteration
   */
  public whenLooping(action: Action): void {
    if (this.routesLooping) {
      throw new ValidationError(
        lit`DuplicateLoopBranch`,
        `action ${JSON.stringify(this.identifier)} already has a looping branch; call whenLooping() only once`,
        this,
      );
    }
    this.routesLooping = true;
    this.addConditionTransition(Condition.isEqualTo(CONTINUE_LOOPING), action);
  }

  /**
   * Continue the flow with `action` once the loop has run `loopCount` times.
   *
   * @param action the action to run when the loop is finished
   */
  public whenDoneLooping(action: Action): void {
    if (this.routesDoneLooping) {
      throw new ValidationError(
        lit`DuplicateLoopBranch`,
        `action ${JSON.stringify(this.identifier)} already has a done branch; call whenDoneLooping() only once`,
        this,
      );
    }
    this.routesDoneLooping = true;
    this.addConditionTransition(Condition.isEqualTo(DONE_LOOPING), action);
  }

  public renderTransitions(): object {
    const missing = [
      ...this.routesLooping ? [] : ['whenLooping()'],
      ...this.routesDoneLooping ? [] : ['whenDoneLooping()'],
    ];
    if (missing.length > 0) {
      throw new ValidationError(
        lit`LoopMissingBranch`,
        `action ${JSON.stringify(this.identifier)} must route both of its branches, but ${missing.join(' and ')} ` +
          'was not called; Amazon Connect rejects a Loop with only one',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      LoopCount: Tokenization.stringifyNumber(this.loopCount),
    };
  }
}
