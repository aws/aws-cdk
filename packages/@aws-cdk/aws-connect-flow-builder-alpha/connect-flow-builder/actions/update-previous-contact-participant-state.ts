import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * What to do with the participants the contact had before this flow ran.
 *
 * Voice only. Amazon Connect Customer rejects a value resolved per contact here, so this
 * is a plain enum rather than an enum-like class with an escape hatch.
 */
export enum PreviousContactParticipantState {
  /**
   * Put the previous agent on hold, so they cannot hear the customer.
   *
   * The usual choice before collecting something sensitive — a card number — from
   * the customer, since the agent stays on the contact but stops observing it.
   */
  AGENT_ON_HOLD = 'AgentOnHold',

  /**
   * Put the customer on hold, so they cannot hear what happens next.
   */
  CUSTOMER_ON_HOLD = 'CustomerOnHold',

  /**
   * Take whoever is on hold back off hold.
   */
  OFF_HOLD = 'OffHold',
}

/**
 * Properties for an `UpdatePreviousContactParticipantState` action.
 */
export interface UpdatePreviousContactParticipantStateProps extends ActionProps {
  /**
   * What to do with the contact's previous participants.
   */
  readonly participantState: PreviousContactParticipantState;
}

/**
 * Stops the participants the contact had before this flow from observing it.
 *
 * The two cases this exists for are transferring to a secure destination, where
 * the agent who started the transfer should not hear what follows, and handing
 * the contact to a quick connect that collects something sensitive.
 *
 * Inbound contact flows and transfer flows only, and voice only.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const holdAgent = new connectflows.UpdatePreviousContactParticipantState(this, 'HoldAgent', {
 *   participantState: connectflows.PreviousContactParticipantState.AGENT_ON_HOLD,
 * });
 * holdAgent.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatepreviouscontactparticipantstate.html
 */
export class UpdatePreviousContactParticipantState extends NonTerminalAction {
  private readonly participantState: PreviousContactParticipantState;

  constructor(scope: Construct, id: string, props: UpdatePreviousContactParticipantStateProps) {
    super(scope, id, props);
    this.participantState = props.participantState;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_PREVIOUS_CONTACT_PARTICIPANT_STATE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return { PreviousContactParticipantState: this.participantState };
  }
}
