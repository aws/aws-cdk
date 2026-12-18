import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { TerminalAction } from './base/terminal-action';

/**
 * Properties for a `DisconnectParticipant` action.
 */
export interface DisconnectParticipantProps extends ActionProps {}

/**
 * Ends the contact.
 *
 * @example
 * const end = new connectflows.DisconnectParticipant(this, 'End');
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class DisconnectParticipant extends TerminalAction {
  constructor(scope: Construct, id: string, props: DisconnectParticipantProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.DISCONNECT_PARTICIPANT;
  }

  public renderParameters(): object {
    return {};
  }
}
