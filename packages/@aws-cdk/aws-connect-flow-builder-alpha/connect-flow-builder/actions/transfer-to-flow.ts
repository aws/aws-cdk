import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `TransferToFlow` action.
 */
export interface TransferToFlowProps extends ActionProps {
  /**
   * The flow to hand the contact over to.
   *
   * A `.../contact-flow/<id>` ARN or a bare flow id. The flow must exist on the
   * same instance, and must be of a type that can accept the contact at this
   * point in its lifecycle; Amazon Connect Customer only finds out at run time, so a
   * wrong target shows up as `ActionErrorType.NO_MATCHING_ERROR` rather than as
   * a failed deployment.
   */
  readonly contactFlow: ParameterValue;
}

/**
 * Hands the contact over to another flow, which runs the rest of the contact.
 *
 * Control does not come back: the actions after this one run only if the
 * transfer fails. Use `InvokeFlowModule` instead when you want the current flow
 * to carry on afterwards.
 *
 * @example
 * declare const couldNotTransfer: connectflows.MessageParticipant;
 * declare const flow: connect.CfnContactFlow;
 *
 * const transfer = new connectflows.TransferToFlow(this, 'ToSalesFlow', {
 *   contactFlow: connectflows.ParameterValue.fromString(flow.attrContactFlowArn),
 * });
 * transfer.next(couldNotTransfer);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-transfertoflow.html
 */
export class TransferToFlow extends NonTerminalAction {
  private readonly contactFlow: ParameterValue;

  constructor(scope: Construct, id: string, props: TransferToFlowProps) {
    super(scope, id, props);
    this.contactFlow = props.contactFlow;
  }

  public get actionType(): ActionType {
    return ActionType.TRANSFER_TO_FLOW;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      ContactFlowId: this.contactFlow.jsonValue,
    };
  }
}
