import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `LoadExternalToolResult` action.
 */
export interface LoadExternalToolResultProps extends ActionProps {
  /**
   * The invocation whose result to load.
   *
   * An asynchronous `InvokeExternalTool` stores its id at
   * `$.ExternalTool.InvocationId`. Must be a reference: Amazon Connect Customer rejects
   * a literal id.
   */
  readonly invocationId: ParameterValue;
}

/**
 * Loads the result of an external tool that an earlier `InvokeExternalTool`
 * started asynchronously.
 *
 * Feature-gated in the same way as `InvokeExternalTool`.
 *
 * Amazon Connect Customer requires exactly two error transitions,
 * `ActionErrorType.NO_MATCHING_ERROR` and `ActionErrorType.IN_PROGRESS`, and
 * this library falls them through to `next` when they are not handled
 * explicitly. Route `IN_PROGRESS` to a `Wait` that loops back here to poll.
 *
 * @example
 * declare const waitABit: connectflows.Wait;
 * declare const useResult: connectflows.MessageParticipant;
 *
 * const load = new connectflows.LoadExternalToolResult(this, 'LoadOrder', {
 *   invocationId: connectflows.ParameterValue.fromJsonPath('$.ExternalTool.InvocationId'),
 * });
 * load.addErrorTransition(connectflows.ActionErrorType.IN_PROGRESS, waitABit);
 * load.next(useResult);
 */
export class LoadExternalToolResult extends NonTerminalAction {
  private readonly props: LoadExternalToolResultProps;

  constructor(scope: Construct, id: string, props: LoadExternalToolResultProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.LOAD_EXTERNAL_TOOL_RESULT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.IN_PROGRESS];
  }

  public renderParameters(): object {
    return {
      ExternalToolInvocationId: this.props.invocationId.jsonValue,
    };
  }
}
