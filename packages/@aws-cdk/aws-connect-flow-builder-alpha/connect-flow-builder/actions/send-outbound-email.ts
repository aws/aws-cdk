import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { EmailAddress } from './start-outbound-email-contact';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `SendOutboundEmail` action.
 */
export interface SendOutboundEmailProps extends ActionProps {
  /**
   * The message template to send, as its ARN, optionally qualified with a
   * version or alias.
   */
  readonly template: ParameterValue;

  /**
   * The Amazon Q in Connect knowledge base the template belongs to, as its ARN.
   *
   * @default - the knowledge base associated with the instance
   */
  readonly knowledgeBase?: ParameterValue;

  /**
   * The address the email is sent from. Must be an email address claimed by
   * the instance.
   *
   * @default - the service default
   */
  readonly from?: EmailAddress;

  /**
   * Keep a copy of the rendered email with the contact.
   *
   * Rendered as `MessageStorageConfig.Enabled`. Must be static.
   *
   * @default - the service default
   */
  readonly storeMessage?: boolean;
}

/**
 * Sends an email rendered from an Amazon Connect Customer message template, in a single
 * action.
 *
 * The email goes to the campaign participant. Only valid in a
 * `CAMPAIGN` flow: in any other flow type Connect Customer fails
 * the flow with `Converter not available for action type`. To send an email
 * from a contact flow, to another address, or with text written into the flow,
 * use `CreateContact` followed by `StartOutboundEmailContact` instead.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const done: connectflows.DisconnectParticipant;
 *
 * const send = new connectflows.SendOutboundEmail(this, 'SendReceipt', {
 *   template: connectflows.ParameterValue.fromString(
 *     'arn:aws:wisdom:us-east-1:111122223333:message-template/a1b2c3d4-5678-90ab-cdef-EXAMPLE11111/a1b2c3d4-5678-90ab-cdef-EXAMPLE22222',
 *   ),
 *   from: { address: connectflows.ParameterValue.fromString('support@example.com') },
 * });
 * send.next(done);
 */
export class SendOutboundEmail extends NonTerminalAction {
  private readonly props: SendOutboundEmailProps;

  constructor(scope: Construct, id: string, props: SendOutboundEmailProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.SEND_OUTBOUND_EMAIL;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    const from = this.props.from;
    return omitUndefined({
      FromEmailAddress: from !== undefined
        ? omitUndefined({ EmailAddress: from.address.jsonValue, DisplayName: from.displayName?.jsonValue })
        : undefined,
      EmailMessage: {
        MessageSourceType: 'TEMPLATE',
        TemplatedMessage: omitUndefined({
          WisdomKnowledgeBaseArn: this.props.knowledgeBase?.jsonValue,
          WisdomMessageTemplateArn: this.props.template.jsonValue,
        }),
      },
      MessageStorageConfig: this.props.storeMessage !== undefined
        ? { Enabled: `${this.props.storeMessage}` }
        : undefined,
    });
  }
}
