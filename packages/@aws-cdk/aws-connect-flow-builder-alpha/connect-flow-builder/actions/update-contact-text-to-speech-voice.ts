import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { TextToSpeechEngine, TextToSpeechStyle } from './parameters/text-to-speech';
import { omitUndefined } from '../private/render';

/**
 * Properties for an `UpdateContactTextToSpeechVoice` action.
 */
export interface UpdateContactTextToSpeechVoiceProps extends ActionProps {
  /**
   * The Amazon Polly voice to speak with, by name — for example `Matthew`.
   *
   * An unrecognised voice does not fail the deployment: text-to-speech simply
   * stops working for the contact, so route
   * `ActionErrorType.NO_MATCHING_ERROR` somewhere if the voice is chosen at
   * contact time.
   *
   * @see https://docs.aws.amazon.com/polly/latest/dg/available-voices.html
   */
  readonly voice: ParameterValue;

  /**
   * The Polly engine to speak with.
   *
   * A voice that does not support the engine raises
   * `ActionErrorType.NO_MATCHING_ERROR`.
   *
   * @default - the service default for the voice
   */
  readonly engine?: TextToSpeechEngine;

  /**
   * The speaking style to apply to the voice.
   *
   * @default - the service default for the voice
   */
  readonly style?: TextToSpeechStyle;
}

/**
 * Chooses the Amazon Polly voice that speaks to the customer.
 *
 * The choice applies to everything spoken for the rest of the contact — the
 * `text` and `ssml` of later `MessageParticipant` and `GetParticipantInput`
 * actions, and any Amazon Lex bot — so this action belongs near the start of a
 * flow. Left unused, Amazon Connect Customer speaks with `Joanna`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const voice = new connectflows.UpdateContactTextToSpeechVoice(this, 'SetVoice', {
 *   voice: connectflows.ParameterValue.fromString('Matthew'),
 *   engine: connectflows.TextToSpeechEngine.NEURAL,
 * });
 * voice.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontacttexttospeechvoice.html
 */
export class UpdateContactTextToSpeechVoice extends NonTerminalAction {
  private readonly props: UpdateContactTextToSpeechVoiceProps;

  constructor(scope: Construct, id: string, props: UpdateContactTextToSpeechVoiceProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_TEXT_TO_SPEECH_VOICE;
  }

  // No requiredErrorTypes: the action can raise NoMatchingError, but unlike
  // UpdateFlowAttributes the service accepts a flow that leaves it unrouted, so
  // routing it stays the user's choice. The devguide says the error "must always
  // be defined"; a live CreateContactFlow says otherwise.

  public renderParameters(): object {
    return omitUndefined({
      TextToSpeechVoice: this.props.voice.jsonValue,
      TextToSpeechEngine: this.props.engine?.jsonValue,
      TextToSpeechStyle: this.props.style?.jsonValue,
    });
  }
}
