import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { Media } from './parameters/media';
import { omitUndefined, renderMedia } from '../private/render';
import type { PromptValue } from '../resource-values';

/**
 * Properties for a `MessageParticipant` action.
 *
 * Exactly one of `promptId`, `text`, `ssml` or `media` must be set — it is the
 * message to deliver.
 */
export interface MessageParticipantProps extends ActionProps {
  /**
   * Play a prompt from the instance's prompt library.
   *
   * @default - no prompt is played; set one of the other message properties
   */
  readonly promptId?: PromptValue;

  /**
   * Deliver plain text, spoken by Amazon Polly on a voice contact.
   *
   * @default - no text is delivered; set one of the other message properties
   */
  readonly text?: ParameterValue;

  /**
   * Deliver text marked up with Speech Synthesis Markup Language, giving
   * control over pronunciation, pauses and emphasis.
   *
   * @default - no SSML is delivered; set one of the other message properties
   */
  readonly ssml?: ParameterValue;

  /**
   * Play a media file from an external location.
   *
   * @default - no media is played; set one of the other message properties
   */
  readonly media?: Media;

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
 *   text: connectflows.ParameterValue.fromString('Thanks for calling.'),
 * });
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class MessageParticipant extends NonTerminalAction {
  private readonly props: MessageParticipantProps;

  constructor(scope: Construct, id: string, props: MessageParticipantProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.MESSAGE_PARTICIPANT;
  }

  public renderParameters(): object {
    return omitUndefined({
      PromptId: this.props.promptId?.jsonValue,
      Text: this.props.text?.jsonValue,
      SSML: this.props.ssml?.jsonValue,
      Media: this.props.media !== undefined ? renderMedia(this.props.media) : undefined,
      SkipWhenDTMFBufferEnabled: this.props.skipWhenDtmfBufferEnabled !== undefined
        ? `${this.props.skipWhenDtmfBufferEnabled}`
        : undefined,
    });
  }
}
