import { Tokenization } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { QueueReference } from './parameters/queue-reference';
import { requireWholeNumber } from '../private/checks';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';
import type { ContactFlowValue } from '../resource-values';

/**
 * The caller ID a callback is placed with, which is what the customer sees when
 * their phone rings.
 *
 * `TransferParticipantToThirdParty` takes the same two values as flat
 * `callerIdNumber` / `callerIdName` props rather than a struct, because there a
 * name with no number is accepted and neither value is required.
 *
 * @see TransferParticipantToThirdParty
 */
export interface CallerId {
  /**
   * The number to place the callback from.
   *
   * Must be a phone number claimed on the Amazon Connect Customer instance the flow
   * belongs to; the service only finds out when it places the call. Required:
   * Connect Customer rejects a caller ID that carries only a name.
   */
  readonly number: ParameterValue;

  /**
   * The name to show alongside the number.
   *
   * Whether the customer's carrier displays it is out of Amazon Connect Customer's hands.
   *
   * @default - only the number is shown
   */
  readonly name?: ParameterValue;
}

/**
 * Properties for a `CreateCallbackContact` action.
 */
export interface CreateCallbackContactProps extends ActionProps {
  /**
   * The queue to route the callback contact with.
   *
   * @default - the queue the contact is currently targeting
   */
  readonly queue?: QueueReference;

  /**
   * How long to wait, at least, before routing the callback contact.
   *
   * This gives the customer time to hang up on the contact they are on before
   * being called back. Must be a whole number of seconds, between 1 second and 3
   * days, and cannot be resolved per contact.
   *
   * Amazon Connect Customer ignores this when `contactFlow` is set.
   *
   * Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   */
  readonly initialCallDelay: DurationValue;

  /**
   * How many times, at most, to try to reach the customer.
   *
   * Must be a whole number of at least 1, and cannot be resolved per contact.
   */
  readonly maximumConnectionAttempts: number;

  /**
   * How long to wait, at least, after an unanswered attempt before trying
   * again.
   *
   * Must be a whole number of seconds between 1 second and 3 days, and cannot
   * be resolved per contact.
   *
   * Amazon Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   */
  readonly retryDelay: DurationValue;

  /**
   * The flow the callback contact runs once it has been created.
   *
   * A `.../contact-flow/<id>` ARN or a bare flow id.
   *
   * @default - the callback contact is routed straight to an agent, after `initialCallDelay`
   */
  readonly contactFlow?: ContactFlowValue;

  /**
   * The caller ID the callback is placed with.
   *
   * @default - the outbound caller ID of the queue the callback is routed with
   */
  readonly callerId?: CallerId;
}

/**
 * Creates a callback contact, so the customer can hang up and be called back
 * when an agent is free.
 *
 * The number called is the contact's callback number, which defaults to the
 * number the customer called from and can be replaced with
 * `UpdateContactCallbackNumber` — ask the customer to confirm it before creating
 * the callback, or the flow will call back a number they may not be reachable
 * on.
 *
 * Creating the callback does not end the current contact. Follow this action
 * with a message and a `DisconnectParticipant` so the customer knows they can
 * hang up.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const callback = new connectflows.CreateCallbackContact(this, 'Callback', {
 *   initialCallDelay: connectflows.DurationValue.of(Duration.seconds(30)),
 *   maximumConnectionAttempts: 3,
 *   retryDelay: connectflows.DurationValue.of(Duration.minutes(5)),
 * });
 *
 * const confirm = new connectflows.MessageParticipant(this, 'Confirm', {
 *   text: connectflows.ParameterValue.fromString('We will call you back shortly.'),
 * });
 * confirm.next(end);
 *
 * callback.next(confirm);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-createcallbackcontact.html
 */
export class CreateCallbackContact extends NonTerminalAction {
  private readonly props: CreateCallbackContactProps;

  constructor(scope: Construct, id: string, props: CreateCallbackContactProps) {
    super(scope, id, props);
    requireWholeNumber(lit`InvalidConnectionAttempts`, props.maximumConnectionAttempts, 1, 'maximumConnectionAttempts', this);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_CALLBACK_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.queue?.renderQueueReference(),
      InitialCallDelaySeconds: renderDurationString(this.props.initialCallDelay, 'seconds', 'initialCallDelay'),
      MaximumConnectionAttempts: Tokenization.stringifyNumber(this.props.maximumConnectionAttempts),
      RetryDelaySeconds: renderDurationString(this.props.retryDelay, 'seconds', 'retryDelay'),
      ContactFlowId: this.props.contactFlow?.jsonValue,
      CallerId: this.renderCallerId(),
    });
  }

  private renderCallerId(): object | undefined {
    if (this.props.callerId === undefined) {
      return undefined;
    }
    return omitUndefined({
      Number: this.props.callerId.number.jsonValue,
      Name: this.props.callerId.name?.jsonValue,
    });
  }
}
