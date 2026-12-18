import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `CreateWisdomSession` action.
 */
export interface CreateWisdomSessionProps extends ActionProps {
  /**
   * The Amazon Q in Connect assistant to open a session with.
   *
   * An `arn:aws:wisdom:...:assistant/<id>` ARN. Amazon Q in Connect was called
   * Amazon Connect Wisdom, which is why both the action and the ARN still say
   * wisdom.
   */
  readonly assistant: ParameterValue;
}

/**
 * Starts an Amazon Q in Connect session for the contact.
 *
 * The session is what puts recommendations and article search in front of the
 * agent for this contact, so the action belongs before the contact is handed to
 * one.
 *
 * Voice contacts only. A chat contact reaching this action fails to
 * `ActionErrorType.NO_MATCHING_ERROR`.
 *
 * `UpdateContactData`'s `wisdomSession` points a contact at a session that
 * already exists, for the case where the session was opened somewhere else.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const startAssistant = new connectflows.CreateWisdomSession(this, 'StartAssistant', {
 *   assistant: connectflows.ParameterValue.fromString('arn:aws:wisdom:us-east-1:123456789012:assistant/11111111-1111-1111-1111-111111111111'),
 * });
 * startAssistant.next(end);
 *
 * @see UpdateContactData
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createwisdomsession.html
 */
export class CreateWisdomSession extends NonTerminalAction {
  private readonly props: CreateWisdomSessionProps;

  constructor(scope: Construct, id: string, props: CreateWisdomSessionProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_WISDOM_SESSION;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return { WisdomAssistantArn: this.props.assistant.jsonValue };
  }
}
