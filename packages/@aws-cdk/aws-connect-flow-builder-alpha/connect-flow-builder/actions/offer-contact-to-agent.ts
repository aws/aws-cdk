import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for an `OfferContactToAgent` action.
 */
export interface OfferContactToAgentProps extends ActionProps {
  /**
   * The agent to offer the contact to, as an agent id or a reference to one.
   */
  readonly agentId: ParameterValue;
}

/**
 * Offers a queued contact to one specific agent.
 *
 * Only valid in a customer queue flow, which runs while the contact waits in
 * queue, or in a flow module: Amazon Connect Customer rejects it in any other flow type.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const keepWaiting: connectflows.MessageParticipant;
 *
 * const offer = new connectflows.OfferContactToAgent(this, 'OfferToAccountManager', {
 *   agentId: connectflows.ParameterValue.fromJsonPath('$.Attributes.accountManagerAgentId'),
 * });
 * offer.next(keepWaiting);
 */
export class OfferContactToAgent extends NonTerminalAction {
  private readonly props: OfferContactToAgentProps;

  constructor(scope: Construct, id: string, props: OfferContactToAgentProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.OFFER_CONTACT_TO_AGENT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      AgentId: this.props.agentId.jsonValue,
    };
  }
}
