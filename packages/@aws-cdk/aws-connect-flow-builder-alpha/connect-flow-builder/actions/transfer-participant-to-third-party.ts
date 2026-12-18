import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `TransferParticipantToThirdParty` action.
 */
export interface TransferParticipantToThirdPartyProps extends ActionProps {
  /**
   * The external number to call, in E.164 format.
   *
   * May be resolved per contact, so the number can come from a contact
   * attribute. Amazon Connect Customer does not check the format when the flow is
   * created, so a number that is not E.164 fails at contact time instead.
   */
  readonly phoneNumber: ParameterValue;

  /**
   * How long to let the external number ring before giving up on it.
   *
   * Between 1 and 600 seconds. When it runs out the action takes
   * `ActionErrorType.CONNECTION_TIME_LIMIT_EXCEEDED`, which is only reachable
   * while `continueFlowExecution` is `true` — with it off Amazon Connect Customer has
   * already released the call and there is no flow left to take the branch.
   *
   * A reference must resolve to a number of seconds.
   */
  readonly connectionTimeLimit: DurationValue;

  /**
   * Keep the flow running after the external number answers.
   *
   * With this on, the contact and the third party are joined and the flow
   * continues at the default transition, so it can play a message, wait, or
   * disconnect a leg; the action can also fail, and Amazon Connect Customer requires the
   * `ActionErrorType.CALL_FAILED` and
   * `ActionErrorType.CONNECTION_TIME_LIMIT_EXCEEDED` branches to be routed. The
   * library routes them at the default transition unless `addErrorTransition`
   * says otherwise.
   *
   * With it off the transfer is blind: Connect Customer hands the contact over and
   * stops running the flow, so the default transition is never taken on success
   * and the two error branches are **rejected** rather than merely unused. Give
   * `next` whatever should run if the transfer never gets that far.
   *
   * @default true
   */
  readonly continueFlowExecution?: boolean;

  /**
   * Digits to send to the external number once it answers.
   *
   * Digits `0`–`9`, `*` and `#`, up to 50 of them, which is how an automated
   * system on the far end is navigated — an extension, or a menu choice. Amazon
   * Connect rejects any other character when the flow is created, but does not
   * enforce the length, and accepts a value resolved per contact.
   *
   * @default - no digits are sent
   */
  readonly dtmfDigits?: ParameterValue;

  /**
   * The number to show the external number as calling from.
   *
   * Must be a phone number claimed on the Amazon Connect Customer instance the flow
   * belongs to, and Connect Customer checks that when the flow is created — a
   * number it does not hold is rejected there and then, unlike `phoneNumber`.
   *
   * @default - the number the contact came in on
   */
  readonly callerIdNumber?: ParameterValue;

  /**
   * The name to show the external number alongside the number.
   *
   * Amazon Connect Customer accepts a name with no `callerIdNumber`, unlike
   * `CreateCallbackContact`; whether the destination carrier displays it is out
   * of Connect Customer's hands either way.
   *
   * @default - no name is shown
   */
  readonly callerIdName?: ParameterValue;
}

/**
 * Calls an external phone number and joins it to the contact.
 *
 * This is how a flow reaches someone who is not an Amazon Connect Customer agent — a
 * supplier, an on-call engineer, a customer's own second number — either to add
 * them to the contact or to hand the contact over entirely, which
 * `continueFlowExecution` chooses between.
 *
 * Voice contacts only. A chat or task contact reaching this action takes
 * `ActionErrorType.NO_MATCHING_ERROR`.
 *
 * **Connect Customer does not document this action.** It is real, and the flows
 * this library was modelled on use it heavily, but it has no page in the flow
 * language reference — so its properties come from the service model and from
 * probing the live service rather than from documentation, and a future service
 * change here would arrive without a doc update to warn of it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const apologise: connectflows.MessageParticipant;
 *
 * const callSupplier = new connectflows.TransferParticipantToThirdParty(this, 'CallSupplier', {
 *   phoneNumber: connectflows.ParameterValue.fromString('+18005550100'),
 *   connectionTimeLimit: connectflows.DurationValue.of(Duration.seconds(30)),
 *   callerIdNumber: connectflows.ParameterValue.fromString('+18005550199'),
 *   callerIdName: connectflows.ParameterValue.fromString('Example Support'),
 * });
 * callSupplier.next(end);
 * callSupplier.addErrorTransition(connectflows.ActionErrorType.CALL_FAILED, apologise);
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/transfer-to-phone-number.html
 */
export class TransferParticipantToThirdParty extends NonTerminalAction {
  private readonly props: TransferParticipantToThirdPartyProps;

  constructor(scope: Construct, id: string, props: TransferParticipantToThirdPartyProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.TRANSFER_PARTICIPANT_TO_THIRD_PARTY;
  }

  /**
   * `NoMatchingError` always, plus the two branches that only exist while the
   * flow keeps running — Amazon Connect Customer requires those two when
   * `continueFlowExecution` is on and rejects them when it is off.
   */
  protected get requiredErrorTypes(): ActionErrorType[] {
    if (this.props.continueFlowExecution === false) {
      return [ActionErrorType.NO_MATCHING_ERROR];
    }
    return [
      ActionErrorType.NO_MATCHING_ERROR,
      ActionErrorType.CALL_FAILED,
      ActionErrorType.CONNECTION_TIME_LIMIT_EXCEEDED,
    ];
  }

  public renderParameters(): object {
    return omitUndefined({
      ThirdPartyPhoneNumber: this.props.phoneNumber.jsonValue,
      ThirdPartyConnectionTimeLimitSeconds: renderDurationString(this.props.connectionTimeLimit, 'seconds', 'connectionTimeLimit'),
      ContinueFlowExecution: (this.props.continueFlowExecution ?? true) ? 'True' : 'False',
      ThirdPartyDTMFDigits: this.props.dtmfDigits?.jsonValue,
      CallerId: this.renderCallerId(),
    });
  }

  /**
   * Amazon Connect Customer takes a number, a name, or both, and rejects an empty
   * `CallerId` — so leave the whole parameter out when neither prop is set,
   * which it accepts.
   */
  private renderCallerId(): object | undefined {
    if (this.props.callerIdNumber === undefined && this.props.callerIdName === undefined) {
      return undefined;
    }
    return omitUndefined({
      Number: this.props.callerIdNumber?.jsonValue,
      Name: this.props.callerIdName?.jsonValue,
    });
  }
}
