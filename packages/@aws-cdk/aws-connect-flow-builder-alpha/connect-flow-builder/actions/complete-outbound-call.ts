import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import type { ActionErrorType } from './base/action-type';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `CompleteOutboundCall` action.
 */
export interface CompleteOutboundCallProps extends ActionProps {
  /**
   * The number to present to the person being called.
   *
   * Must be a phone number claimed on the Amazon Connect Customer instance the flow
   * belongs to; the service only finds out when it places the call.
   *
   * Unlike `CreateCallbackContact`, this action takes a number and nothing else —
   * Connect Customer rejects a caller ID *name* here.
   *
   * @default - the caller ID configured for the outbound queue
   */
  readonly callerIdNumber?: ParameterValue;

  /**
   * How long to wait for the call to be answered before giving up.
   *
   * The devguide documents a range of 1 to 600 seconds. Amazon Connect Customer does not
   * check it when the flow is created, so a value outside that range fails when
   * the call is placed rather than at deploy time.
   *
   * A reference must resolve to a number of seconds.
   *
   * @default - the service default
   */
  readonly connectionTimeLimit?: DurationValue;
}

/**
 * Places the outbound call an outbound contact was created to make.
 *
 * This belongs in the flow that runs *before* the call is dialled, and it is the
 * point at which the destination's phone starts ringing. Without it the first
 * participant action in the flow dials the call implicitly, so the reason to use
 * it explicitly is to control *when* that happens — for instance to set contact
 * attributes or a recording behaviour first, or to present a particular caller
 * ID.
 *
 * @example
 * declare const end: connectflows.EndFlowExecution;
 *
 * const dial = new connectflows.CompleteOutboundCall(this, 'Dial', {
 *   callerIdNumber: connectflows.ParameterValue.fromString('+15145550100'),
 *   connectionTimeLimit: connectflows.DurationValue.of(Duration.seconds(30)),
 * });
 * dial.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-completeoutboundcall.html
 */
export class CompleteOutboundCall extends NonTerminalAction {
  private readonly props: CompleteOutboundCallProps;

  constructor(scope: Construct, id: string, props: CompleteOutboundCallProps = {}) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.COMPLETE_OUTBOUND_CALL;
  }

  /**
   * Nothing. Placing the call is not something the flow can branch on failing —
   * whether it was answered is `CheckOutboundCallStatus`'s job.
   */
  protected get requiredErrorTypes(): ActionErrorType[] {
    return [];
  }

  public renderParameters(): object {
    return omitUndefined({
      CallerId: this.props.callerIdNumber === undefined
        ? undefined
        : { Number: this.props.callerIdNumber.jsonValue },
      ConnectionTimeLimitSeconds: this.props.connectionTimeLimit === undefined
        ? undefined
        : renderDurationString(this.props.connectionTimeLimit, 'seconds', 'connectionTimeLimit'),
    });
  }
}
