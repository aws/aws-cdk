import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `StartVoiceIdStream` action.
 */
export interface StartVoiceIdStreamProps extends ActionProps {}

/**
 * Starts streaming the call's audio to Amazon Connect Voice ID, so that a later
 * `CheckVoiceId` has a result to branch on.
 *
 * This action only opens the stream; it does not wait for a verdict and has no
 * branches of its own. Voice ID needs about ten seconds of the caller's speech
 * before it can authenticate, so put this as early in the flow as the audio
 * allows and leave the checking until something has given the caller a reason to
 * talk — a `CheckVoiceId` placed immediately afterwards answers
 * `whenInconclusive`.
 *
 * What Voice ID does with the stream — authenticate, look for fraudsters, or
 * both, and against which thresholds — is configuration on the contact rather
 * than a property of this action, which `UpdateContactData` sets.
 *
 * Only the voice channel is supported. On a chat or task contact the action takes
 * `ActionErrorType.NO_MATCHING_ERROR`. Amazon Connect Customer does not support it in hold
 * flows.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const greet: connectflows.MessageParticipant;
 *
 * const stream = new connectflows.StartVoiceIdStream(this, 'StartVoiceId');
 * stream.next(greet);
 * greet.next(end);
 *
 * @see UpdateContactData
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-startvoiceidstream.html
 */
export class StartVoiceIdStream extends NonTerminalAction {
  constructor(scope: Construct, id: string, props: StartVoiceIdStreamProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.START_VOICE_ID_STREAM;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {};
  }
}
