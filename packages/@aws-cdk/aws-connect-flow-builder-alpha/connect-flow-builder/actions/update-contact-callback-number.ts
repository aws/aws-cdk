import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for an `UpdateContactCallbackNumber` action.
 */
export interface UpdateContactCallbackNumberProps extends ActionProps {
  /**
   * The number a later `CreateCallbackContact` should call.
   *
   * Amazon Connect Customer requires a single reference resolved per contact and rejects
   * a literal, so build this with `ParameterValue.fromJsonPath` — usually
   * pointing at whatever the customer just keyed in, such as
   * `$.StoredCustomerInput`.
   *
   * The number must be in E.164 form and dialable by the instance; both are
   * checked on the live contact, not at deployment, and show up as
   * `ActionErrorType.INVALID_CALLBACK_NUMBER` and
   * `ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE`.
   */
  readonly callbackNumber: ParameterValue;
}

/**
 * Sets the number a callback contact will be placed to.
 *
 * Without this action the callback number is the number the customer called
 * from, which is often not the number they want to be reached on. Collect one
 * with `GetParticipantInput` and set it here before creating the callback with
 * `CreateCallbackContact`.
 *
 * Amazon Connect Customer requires both of this action's errors to be routed, and unlike
 * every other action rejects a flow that routes `NoMatchingError` here — so send
 * `ActionErrorType.INVALID_CALLBACK_NUMBER` and
 * `ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE` somewhere that lets the customer
 * try again, or a mistyped number silently becomes a callback that can never
 * connect.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const askAgain: connectflows.MessageParticipant;
 *
 * const setNumber = new connectflows.UpdateContactCallbackNumber(this, 'SetNumber', {
 *   callbackNumber: connectflows.ParameterValue.fromJsonPath('$.Attributes.callbackNumber'),
 * });
 * setNumber.next(end);
 * setNumber.addErrorTransition(connectflows.ActionErrorType.INVALID_CALLBACK_NUMBER, askAgain);
 * setNumber.addErrorTransition(connectflows.ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE, askAgain);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactcallbacknumber.html
 */
export class UpdateContactCallbackNumber extends NonTerminalAction {
  private readonly callbackNumber: ParameterValue;

  constructor(scope: Construct, id: string, props: UpdateContactCallbackNumberProps) {
    super(scope, id, props);
    this.callbackNumber = props.callbackNumber;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_CALLBACK_NUMBER;
  }

  // Both of the action's own errors are required, and NoMatchingError — which
  // every other action in this library falls back on — is rejected outright:
  // "Invalid Action error. Error: NoMatchingError".
  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.INVALID_CALLBACK_NUMBER, ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE];
  }

  public renderTransitions(): object {
    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      CallbackNumber: this.callbackNumber.jsonValue,
    };
  }
}
