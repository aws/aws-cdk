import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { TerminalAction } from './base/terminal-action';

/**
 * Properties for an `EndFlowModuleExecution` action.
 */
export interface EndFlowModuleExecutionProps extends ActionProps {}

/**
 * Returns from a flow module to the flow that invoked it.
 *
 * This is how a flow module should end. `DisconnectParticipant` in a module
 * ends the *contact* rather than the module, so the invoking flow never resumes.
 *
 * Amazon Connect Customer only supports this action inside a flow module, and rejects a
 * contact flow that contains one.
 *
 * @example
 * const returnToCaller = new connectflows.EndFlowModuleExecution(this, 'Return');
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class EndFlowModuleExecution extends TerminalAction {
  constructor(scope: Construct, id: string, props: EndFlowModuleExecutionProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.END_FLOW_MODULE_EXECUTION;
  }

  public renderParameters(): object {
    return {};
  }
}
