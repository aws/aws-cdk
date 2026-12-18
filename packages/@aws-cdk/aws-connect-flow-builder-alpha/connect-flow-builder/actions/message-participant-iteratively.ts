import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { Action, ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import type { IterativeMessage } from './parameters/iterative-message';
import { requireNonEmpty } from '../private/checks';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';

/**
 * The operand of the branch taken when the loop was interrupted to let the flow
 * carry on.
 */
const MESSAGES_INTERRUPTED = 'MessagesInterrupted';

/**
 * Properties for a `MessageParticipantIteratively` action.
 */
export interface MessageParticipantIterativelyProps extends ActionProps {
  /**
   * The messages to play, in order, over and over until the contact leaves the
   * flow.
   *
   * Build each one with `IterativeMessage.prompt()`, `text()`, `ssml()` or
   * `media()`. Amazon Connect Customer rejects an action with no messages, so at least one
   * is required.
   */
  readonly messages: IterativeMessage[];
}

/**
 * Plays a series of messages over and over while the contact waits.
 *
 * This is the queue and hold loop: the messages play in order, then start again,
 * for as long as the contact stays in the flow. Only a customer queue flow, a
 * customer hold flow or an agent hold flow can run it — Amazon Connect Customer rejects a
 * contact flow that contains one.
 *
 * On its own the loop never gives the flow back, so the actions after it are
 * unreachable. Call `whenInterrupted` to have Connect Customer break out of the
 * loop at a fixed interval and continue the flow, which is how a queue flow
 * checks the queue and comes back to the music.
 *
 * @example
 * declare const end: connectflows.EndFlowExecution;
 * declare const checkQueue: connectflows.CheckMetricData;
 *
 * const holdMusic = new connectflows.MessageParticipantIteratively(this, 'HoldMusic', {
 *   messages: [
 *     connectflows.IterativeMessage.text(connectflows.ParameterValue.fromString('Thanks for waiting.')),
 *     connectflows.IterativeMessage.prompt(connectflows.PromptValue.fromString('CustomerHold.wav')),
 *   ],
 * });
 * holdMusic.whenInterrupted(connectflows.DurationValue.of(Duration.seconds(30)), checkQueue);
 * holdMusic.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-messageparticipantiteratively.html
 */
export class MessageParticipantIteratively extends NonTerminalAction {
  private readonly messages: IterativeMessage[];
  private interruptFrequency?: DurationValue;

  constructor(scope: Construct, id: string, props: MessageParticipantIterativelyProps) {
    super(scope, id, props);

    requireNonEmpty(lit`IterativeMessagesEmpty`, props.messages, 'messages', this);
    this.messages = props.messages;
  }

  public get actionType(): ActionType {
    return ActionType.MESSAGE_PARTICIPANT_ITERATIVELY;
  }

  /**
   * Break out of the loop every `frequency` and continue the flow with `action`.
   *
   * The messages keep playing until the interval elapses, at which point the
   * flow moves on — usually to check whether an agent is free and come back to
   * this action if not. Must be at least a second, and cannot be resolved per
   * contact: Amazon Connect Customer rejects a reference here.
   *
   * The interval and the branch only mean anything together, so they are set in
   * one call; Connect Customer rejects either one on its own. Call this at most
   * once, since the action carries a single interval.
   *
   * @param frequency how long to play the messages for before breaking out.
   * Connect Customer currently rejects a reference here, so use a fixed `Duration`.
   * @param action the action to run when the loop is interrupted
   */
  public whenInterrupted(frequency: DurationValue, action: Action): void {
    if (this.interruptFrequency !== undefined) {
      throw new ValidationError(
        lit`DuplicateMessageInterruption`,
        `action ${JSON.stringify(this.identifier)} is already interrupted every ` +
          `${this.interruptFrequency.jsonPath ?? `${this.interruptFrequency.duration!.toSeconds()} seconds`}; ` +
          'call whenInterrupted() only once',
        this,
      );
    }

    this.interruptFrequency = frequency;
    this.addConditionTransition(Condition.isEqualTo(MESSAGES_INTERRUPTED), action);
  }

  public renderTransitions(): object {
    // Every other branching action in this library falls NoMatchingCondition
    // through to the default transition; this one rejects it outright:
    // "Invalid Action error. Error: NoMatchingCondition".

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return omitUndefined({
      Messages: this.messages.map((message) => message.renderIterativeMessage()),
      InterruptFrequencySeconds: this.interruptFrequency !== undefined
        ? renderDurationString(this.interruptFrequency, 'seconds', 'whenInterrupted')
        : undefined,
    });
  }
}
