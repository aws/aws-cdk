import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { TerminalAction } from './base/terminal-action';

/**
 * Properties for an `EndFlowExecution` action.
 */
export interface EndFlowExecutionProps extends ActionProps {}

/**
 * Stops running the flow, leaving the contact connected.
 *
 * Use this rather than `DisconnectParticipant` at the end of a flow whose work
 * is done but whose contact should live on — a flow that has queued the contact
 * for an agent, for instance, or one that only sets attributes for a later flow
 * to read. `DisconnectParticipant` would hang up on the participant instead.
 *
 * @example
 * const stop = new connectflows.EndFlowExecution(this, 'Stop');
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class EndFlowExecution extends TerminalAction {
  constructor(scope: Construct, id: string, props: EndFlowExecutionProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.END_FLOW_EXECUTION;
  }

  public renderParameters(): object {
    return {};
  }
}
