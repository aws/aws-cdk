import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Whether an `InvokeExternalTool` action waits for the tool to finish.
 */
export enum ExternalToolInvocationType {
  /**
   * Wait for the tool's result before continuing.
   */
  SYNCHRONOUS = 'SYNCHRONOUS',

  /**
   * Start the tool and continue at once; load the result later with
   * `LoadExternalToolResult`.
   */
  ASYNCHRONOUS = 'ASYNCHRONOUS',
}

/**
 * Properties for an `InvokeExternalTool` action.
 */
export interface InvokeExternalToolProps extends ActionProps {
  /**
   * The name of the application integration that provides the tool.
   */
  readonly applicationName: ParameterValue;

  /**
   * The name of the tool to invoke.
   */
  readonly toolName: ParameterValue;

  /**
   * The input to pass to the tool, keyed by input name.
   *
   * @default - no input
   */
  readonly input?: { [name: string]: ParameterValue };

  /**
   * How long to wait for the tool.
   *
   * Amazon Connect Customer requires this parameter. Documented as between 1 and 8
   * seconds for a synchronous invocation, and between 1 and 60 seconds for an
   * asynchronous one.
   *
   * Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   */
  readonly invocationTimeLimit: DurationValue;

  /**
   * Whether to wait for the tool to finish.
   *
   * @default - the service default of `ExternalToolInvocationType.SYNCHRONOUS`
   */
  readonly invocationType?: ExternalToolInvocationType;
}

/**
 * Invokes a tool from an external application integration, such as an MCP
 * server, and makes its result available to the flow.
 *
 * An asynchronous invocation stores its id at `$.ExternalTool.InvocationId`, to
 * be passed to a later `LoadExternalToolResult`.
 *
 * Feature-gated: Amazon Connect Customer rejects it with `Invalid Action type` unless the
 * account has external tools enabled and the instance has the `MAX_PACKAGE`
 * attribute.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const next: connectflows.MessageParticipant;
 *
 * const lookup = new connectflows.InvokeExternalTool(this, 'LookUpOrder', {
 *   applicationName: connectflows.ParameterValue.fromString('order-service'),
 *   toolName: connectflows.ParameterValue.fromString('getOrderStatus'),
 *   input: { orderId: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId') },
 *   invocationTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
 * });
 * lookup.next(next);
 */
export class InvokeExternalTool extends NonTerminalAction {
  private readonly props: InvokeExternalToolProps;

  constructor(scope: Construct, id: string, props: InvokeExternalToolProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.INVOKE_EXTERNAL_TOOL;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ApplicationName: this.props.applicationName.jsonValue,
      ToolName: this.props.toolName.jsonValue,
      Input: this.props.input !== undefined ? renderParameterValueMap(this.props.input) : undefined,
      InvocationTimeLimitSeconds: renderDurationString(this.props.invocationTimeLimit, 'seconds', 'invocationTimeLimit'),
      InvocationType: this.props.invocationType,
    });
  }
}
