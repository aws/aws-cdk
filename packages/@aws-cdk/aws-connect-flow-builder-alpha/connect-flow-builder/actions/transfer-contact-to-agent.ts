import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { TerminalAction } from './base/terminal-action';

/**
 * Properties for a `TransferContactToAgent` action.
 */
export interface TransferContactToAgentProps extends ActionProps {}

/**
 * Ends the flow and hands the customer straight to the agent, without queueing.
 *
 * Only voice contacts can be transferred this way, and only from a transfer to
 * agent or transfer to queue flow — the flow an agent's own transfer starts, not
 * the one that answers the customer. If the agent is already on another contact
 * the customer is disconnected, so this action is nothing to fall back on.
 *
 * The action takes no parameters and raises no errors: it ends the flow either
 * way, so there is nothing after it to transition to.
 *
 * @example
 * const toAgent = new connectflows.TransferContactToAgent(this, 'ToAgent');
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-transfercontacttoagent.html
 */
export class TransferContactToAgent extends TerminalAction {
  constructor(scope: Construct, id: string, props: TransferContactToAgentProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.TRANSFER_CONTACT_TO_AGENT;
  }

  public renderParameters(): object {
    return {};
  }
}
