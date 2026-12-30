import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';
import type { Message } from './parameters/message';

/**
 * Properties for a `MessageParticipant` action.
 */
export interface MessageParticipantProps extends ActionProps {
  /**
   * What to say to the participant.
   */
  readonly message: Message;

  /**
   * Skip the message when the participant has already pressed a key that the
   * flow has not consumed yet.
   *
   * Set this on a message that only introduces a menu, so a participant who
   * already knows the option they want is not made to listen to it.
   *
   * @default false
   */
  readonly skipWhenDtmfBufferEnabled?: boolean;
}

/**
 * Plays or sends a message to a participant.
 *
 * @example
 * const greeting = new connectflows.MessageParticipant(this, 'Greeting', {
 *   message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling.')),
 * });
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class MessageParticipant extends NonTerminalAction {
  private readonly props: MessageParticipantProps;

  constructor(scope: Construct, id: string, props: MessageParticipantProps) {
    super(scope, id, ActionType.of('MessageParticipant'), props);

    this.props = props;
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.message.renderMessage(),
      SkipWhenDTMFBufferEnabled: this.props.skipWhenDtmfBufferEnabled !== undefined
        ? `${this.props.skipWhenDtmfBufferEnabled}`
        : undefined,
    });
  }
}
