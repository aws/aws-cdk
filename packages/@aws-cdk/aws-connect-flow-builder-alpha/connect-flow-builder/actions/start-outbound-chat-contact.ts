import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';
import type { ContactFlowValue } from '../resource-values';

/**
 * The only endpoint type Amazon Connect Customer accepts for the source of an outbound
 * chat, so it is rendered as a constant rather than exposed.
 */
const SOURCE_ENDPOINT_TYPE = 'CONNECT_PHONENUMBER_ARN';

/**
 * The only endpoint type Amazon Connect Customer accepts for the destination of an
 * outbound chat.
 */
const DESTINATION_ENDPOINT_TYPE = 'TELEPHONE_NUMBER';

/**
 * The only contact subtype Amazon Connect Customer accepts here — outbound chat means SMS
 * today.
 */
const SMS_CONTACT_SUBTYPE = 'connect:SMS';

/**
 * The only value Amazon Connect Customer accepts for `RelatedContact`, which is why the
 * prop that renders it is a boolean.
 */
const RELATED_CONTACT_CURRENT = 'CURRENT';

/**
 * Properties for a `StartOutboundChatContact` action.
 */
export interface StartOutboundChatContactProps extends ActionProps {
  /**
   * The phone number to send the message from.
   *
   * A `.../phone-number/<id>` ARN of a number claimed on the Amazon Connect Customer
   * instance and enabled for SMS. Unlike the destination, this is the ARN and not
   * the number itself.
   */
  readonly sourcePhoneNumber: ParameterValue;

  /**
   * The phone number to send the message to, in E.164 form.
   */
  readonly destinationPhoneNumber: ParameterValue;

  /**
   * The flow to run for the new outbound chat contact.
   *
   * A `.../contact-flow/<id>` ARN or a bare flow id. This is a *new* contact with
   * its own flow — the current contact carries on with whatever follows this
   * action.
   */
  readonly contactFlow: ContactFlowValue;

  /**
   * A message to send to the destination as soon as the chat starts.
   *
   * Sent as a system message, so it is not attributed to an agent.
   *
   * @default - no message is sent until the new contact's flow sends one
   */
  readonly initialSystemMessage?: ParameterValue;

  /**
   * Whether to record the current contact as the new contact's related contact.
   *
   * Relating the two is what lets an agent or a report see that this SMS came out
   * of the contact being handled, so it is usually what you want when the flow is
   * following up on a live conversation.
   *
   * @default false
   */
  readonly relateToCurrentContact?: boolean;
}

/**
 * Starts an outbound SMS conversation with a customer.
 *
 * This creates a **new** contact, running its own flow, and returns to the
 * current flow immediately — it does not transfer or hand off the contact this
 * flow is handling. Only SMS is supported.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const sms = new connectflows.StartOutboundChatContact(this, 'SendSms', {
 *   sourcePhoneNumber: connectflows.ParameterValue.fromString('arn:aws:connect:us-east-1:123456789012:phone-number/11111111-1111-1111-1111-111111111111'),
 *   destinationPhoneNumber: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerNumber'),
 *   contactFlow: connectflows.ContactFlowValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/22222222-2222-2222-2222-222222222222/contact-flow/33333333-3333-3333-3333-333333333333'),
 *   initialSystemMessage: connectflows.ParameterValue.fromString('Here is the link we discussed.'),
 *   relateToCurrentContact: true,
 * });
 * sms.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-startoutboundchatcontact.html
 */
export class StartOutboundChatContact extends NonTerminalAction {
  private readonly props: StartOutboundChatContactProps;

  constructor(scope: Construct, id: string, props: StartOutboundChatContactProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.START_OUTBOUND_CHAT_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      SourceEndpoint: {
        Address: this.props.sourcePhoneNumber.jsonValue,
        Type: SOURCE_ENDPOINT_TYPE,
      },
      DestinationEndpoint: {
        Address: this.props.destinationPhoneNumber.jsonValue,
        Type: DESTINATION_ENDPOINT_TYPE,
      },
      ContactFlowArn: this.props.contactFlow.jsonValue,
      ContactSubtype: SMS_CONTACT_SUBTYPE,
      InitialSystemMessage: this.props.initialSystemMessage === undefined
        ? undefined
        : { Content: this.props.initialSystemMessage.jsonValue },
      RelatedContact: this.props.relateToCurrentContact === true ? RELATED_CONTACT_CURRENT : undefined,
    });
  }
}
