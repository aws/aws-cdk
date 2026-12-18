import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';

/**
 * The channel of the contact a `CreateContact` action creates.
 *
 * The flow language accepts only these values.
 */
export enum CreatedContactChannel {
  /**
   * An email contact, sent afterwards with `StartOutboundEmailContact`.
   */
  EMAIL = 'EMAIL',
}

/**
 * Properties for a `CreateContact` action.
 */
export interface CreateContactProps extends ActionProps {
  /**
   * The channel of the new contact.
   *
   * Amazon Connect Customer requires this parameter. `EMAIL` is the only value it
   * accepts, so it is rendered when the property is not set.
   *
   * @default CreatedContactChannel.EMAIL
   */
  readonly channel?: CreatedContactChannel;

  /**
   * Link the new contact to the contact running the flow.
   *
   * Rendered as `RelatedContact: "CURRENT"`, the only value Amazon Connect Customer
   * accepts.
   *
   * @default false
   */
  readonly linkToCurrentContact?: boolean;
}

/**
 * Creates a new contact, ready to be sent by the action that follows it.
 *
 * This is the first half of sending an email from a flow: follow it with a
 * `StartOutboundEmailContact`, which sends the email as the contact this action
 * created.
 *
 * Amazon Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const sendEmail: connectflows.StartOutboundEmailContact;
 *
 * const create = new connectflows.CreateContact(this, 'CreateEmail', {
 *   linkToCurrentContact: true,
 * });
 * create.next(sendEmail);
 */
export class CreateContact extends NonTerminalAction {
  private readonly props: CreateContactProps;

  constructor(scope: Construct, id: string, props: CreateContactProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      Channel: this.props.channel ?? CreatedContactChannel.EMAIL,
      RelatedContact: this.props.linkToCurrentContact ? 'CURRENT' : undefined,
    });
  }
}
