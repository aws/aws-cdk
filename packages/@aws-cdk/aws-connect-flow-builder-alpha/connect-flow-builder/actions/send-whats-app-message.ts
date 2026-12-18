import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `SendWhatsAppMessage` action.
 */
export interface SendWhatsAppMessageProps extends ActionProps {
  /**
   * The message template to send, as its ARN, optionally qualified with a
   * version or alias.
   */
  readonly template: ParameterValue;

  /**
   * The Amazon Q in Connect knowledge base the template belongs to, as its ARN.
   */
  readonly knowledgeBase: ParameterValue;

  /**
   * The WhatsApp number to send from, as the ARN of a phone number claimed by the
   * instance.
   *
   * @default - the service default
   */
  readonly sourcePhoneNumber?: ParameterValue;

  /**
   * Keep a copy of the rendered message with the contact.
   *
   * Rendered as `MessageStorageConfig.Enabled`. Must be static.
   *
   * @default - the service default
   */
  readonly storeMessage?: boolean;
}

/**
 * Sends a WhatsApp message, rendered from an Amazon Connect Customer message template.
 *
 * The message goes to the campaign participant. Only valid in a
 * `CAMPAIGN` flow: in any other flow type Connect Customer fails
 * the flow with `Converter not available for action type`.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const done: connectflows.DisconnectParticipant;
 *
 * const send = new connectflows.SendWhatsAppMessage(this, 'SendReminder', {
 *   template: connectflows.ParameterValue.fromString(
 *     'arn:aws:wisdom:us-east-1:111122223333:message-template/a1b2c3d4-5678-90ab-cdef-EXAMPLE11111/a1b2c3d4-5678-90ab-cdef-EXAMPLE22222',
 *   ),
 *   knowledgeBase: connectflows.ParameterValue.fromString(
 *     'arn:aws:wisdom:us-east-1:111122223333:knowledge-base/a1b2c3d4-5678-90ab-cdef-EXAMPLE11111',
 *   ),
 * });
 * send.next(done);
 */
export class SendWhatsAppMessage extends NonTerminalAction {
  private readonly props: SendWhatsAppMessageProps;

  constructor(scope: Construct, id: string, props: SendWhatsAppMessageProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.SEND_WHATS_APP_MESSAGE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      Message: {
        MessageSourceType: 'TEMPLATE',
        TemplatedMessage: {
          WisdomKnowledgeBaseArn: this.props.knowledgeBase.jsonValue,
          WisdomMessageTemplateArn: this.props.template.jsonValue,
        },
      },
      SourceEndpoint: this.props.sourcePhoneNumber !== undefined
        ? { Address: this.props.sourcePhoneNumber.jsonValue, Type: 'CONNECT_PHONENUMBER_ARN' }
        : undefined,
      MessageStorageConfig: this.props.storeMessage !== undefined
        ? { Enabled: `${this.props.storeMessage}` }
        : undefined,
    });
  }
}
