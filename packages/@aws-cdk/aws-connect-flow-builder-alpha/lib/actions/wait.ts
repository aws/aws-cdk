import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';

/**
 * An event that can end a wait before its time limit does.
 *
 * The enum member values are verbatim the strings emitted in the flow language
 * JSON, both as the `Events` parameter and as the operand of the branch that
 * handles them.
 */
enum WaitEvent {
  /** The time limit ran out without anything else happening. */
  WAIT_COMPLETED = 'WaitCompleted',
  /** The customer came back to a contact they had stepped away from. */
  CUSTOMER_RETURNED = 'CustomerReturned',
  /** The bot handling the contact disconnected from it. */
  BOT_PARTICIPANT_DISCONNECTED = 'BotParticipantDisconnected',
}

/**
 * Properties for a `Wait` action.
 */
export interface WaitProps extends ActionProps {
  /**
   * How long to pause the flow for.
   *
   * The wait ends early if the event being waited for happens first. Must be
   * less than 7 days.
   *
   * A reference must resolve to a number of seconds.
   */
  readonly timeLimit: DurationValue;
}

/**
 * Pauses the flow, until either its time limit runs out or the event it is
 * waiting for happens.
 *
 * On its own the action is a timer: it waits, then follows the transition set
 * with `next`, or `whenWaitCompleted` if you would rather handle the timer
 * expiring separately from anything going wrong.
 *
 * It becomes a wait *for something* by adding one of the event branches.
 * `whenCustomerReturned` waits for a customer who has stepped away from a chat;
 * `whenBotParticipantDisconnected` waits for a bot to hand the contact back.
 * Only one of the two can be waited for at a time, because the flow language
 * carries a single event to wait on.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const resume: connectflows.MessageParticipant;
 *
 * const pause = new connectflows.Wait(this, 'WaitForCustomer', {
 *   timeLimit: connectflows.DurationValue.of(Duration.minutes(5)),
 * });
 * pause.whenCustomerReturned(resume);
 * pause.whenWaitCompleted(end);
 * pause.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/flow-control-actions-wait.html
 */
export class Wait extends NonTerminalAction {
  private readonly timeLimit: DurationValue;
  private waitedForEvent?: WaitEvent;

  constructor(scope: Construct, id: string, props: WaitProps) {
    super(scope, id, ActionType.of('Wait'), props);

    this.timeLimit = props.timeLimit;
  }

  /**
   * Continue the flow with `action` when the time limit runs out with nothing
   * else having happened.
   *
   * Without this branch the flow follows `next` instead, which is also where
   * anything unhandled goes — add it when you want the two told apart.
   *
   * @param action the action to run once the wait is over
   */
  public whenWaitCompleted(action: Action): void {
    this.routeBranchOnce('WaitCompleted', 'a wait-completed branch', 'whenWaitCompleted()');
    this.addConditionTransition(Condition.isEqualTo(WaitEvent.WAIT_COMPLETED), action);
  }

  /**
   * Wait for the customer to come back, and continue the flow with `action`
   * when they do.
   *
   * Used on a chat contact the customer has stepped away from.
   *
   * @param action the action to run when the customer returns
   */
  public whenCustomerReturned(action: Action): void {
    this.routeBranchOnce('CustomerReturned', 'a customer-returned branch', 'whenCustomerReturned()');
    this.waitForEvent(WaitEvent.CUSTOMER_RETURNED);
    this.addConditionTransition(Condition.isEqualTo(WaitEvent.CUSTOMER_RETURNED), action);
  }

  /**
   * Wait for the bot handling the contact to disconnect from it, and continue
   * the flow with `action` when it does.
   *
   * This action raises `ActionErrorType.PARTICIPANT_NOT_FOUND` when there is no
   * bot on the contact to wait for, which is worth routing somewhere.
   *
   * @param action the action to run when the bot disconnects
   */
  public whenBotParticipantDisconnected(action: Action): void {
    this.routeBranchOnce('BotParticipantDisconnected', 'a bot-disconnected branch', 'whenBotParticipantDisconnected()');
    this.waitForEvent(WaitEvent.BOT_PARTICIPANT_DISCONNECTED);
    this.addConditionTransition(Condition.isEqualTo(WaitEvent.BOT_PARTICIPANT_DISCONNECTED), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      TimeLimitSeconds: renderDurationString(this.timeLimit, 'seconds', 'timeLimit'),
      Events: this.waitedForEvent !== undefined ? [this.waitedForEvent] : undefined,
    });
  }

  /**
   * Record the event this action waits for, rejecting a second, different one.
   */
  private waitForEvent(event: WaitEvent): void {
    if (this.waitedForEvent !== undefined && this.waitedForEvent !== event) {
      throw new ValidationError(
        lit`WaitForMultipleEvents`,
        `action ${JSON.stringify(this.identifier)} already waits for ${JSON.stringify(this.waitedForEvent)}, ` +
          `so it cannot also wait for ${JSON.stringify(event)}; use a second Wait action for the other event`,
        this,
      );
    }
    this.waitedForEvent = event;
  }
}
