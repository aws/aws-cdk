import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';

/**
 * An email address, with an optional display name.
 */
export interface EmailAddress {
  /**
   * The email address, or a reference to one.
   */
  readonly address: ParameterValue;

  /**
   * The name shown alongside the address.
   *
   * @default - no display name
   */
  readonly displayName?: ParameterValue;
}

/**
 * Render an email address to its flow language form.
 */
function renderEmailAddress(address: EmailAddress): object {
  return omitUndefined({
    EmailAddress: address.address.jsonValue,
    DisplayName: address.displayName?.jsonValue,
  });
}

/**
 * The message a `StartOutboundEmailContact` action sends.
 */
export class OutboundEmailMessage {
  /**
   * Send a plain-text email written into the flow.
   *
   * @param subject the subject line
   * @param body the body, as plain text
   */
  public static text(subject: ParameterValue, body: ParameterValue): OutboundEmailMessage {
    return new OutboundEmailMessage({
      MessageSourceType: 'RAW',
      RawMessage: {
        Subject: subject.jsonValue,
        Body: body.jsonValue,
        ContentType: 'text/plain',
      },
    });
  }

  /**
   * Send the message an earlier `RenderMessageTemplate` action rendered.
   *
   * Rendered as `MessageSourceType: "RAW"` with no `RawMessage`, which is how
   * the flow designer sends a rendered template.
   */
  public static fromRenderedTemplate(): OutboundEmailMessage {
    return new OutboundEmailMessage({ MessageSourceType: 'RAW' });
  }

  /**
   * Send an Amazon Connect Customer message template, rendered when the email is sent.
   *
   * @param template the message template, as its ARN, optionally qualified with a version or alias
   * @param knowledgeBase the knowledge base the template belongs to, as its ARN
   */
  public static template(template: ParameterValue, knowledgeBase?: ParameterValue): OutboundEmailMessage {
    return new OutboundEmailMessage({
      MessageSourceType: 'TEMPLATE',
      TemplatedMessage: omitUndefined({
        WisdomKnowledgeBaseArn: knowledgeBase?.jsonValue,
        WisdomMessageTemplateArn: template.jsonValue,
      }),
    });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this message to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderEmailMessage(): object {
    return this.json;
  }
}

/**
 * Properties for a `StartOutboundEmailContact` action.
 */
export interface StartOutboundEmailContactProps extends ActionProps {
  /**
   * The address the email is sent from. Must be an email address claimed by
   * the instance.
   */
  readonly from: EmailAddress;

  /**
   * The address the email is sent to.
   */
  readonly to: EmailAddress;

  /**
   * An address to copy the email to. Amazon Connect Customer accepts at most one.
   *
   * @default - nobody is copied
   */
  readonly cc?: EmailAddress;

  /**
   * The message to send.
   */
  readonly message: OutboundEmailMessage;
}

/**
 * Sends an email as the contact an earlier `CreateContact` action created.
 *
 * Amazon Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const done: connectflows.MessageParticipant;
 *
 * const send = new connectflows.StartOutboundEmailContact(this, 'SendConfirmation', {
 *   from: { address: connectflows.ParameterValue.fromString('support@example.com') },
 *   to: { address: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerEmail') },
 *   message: connectflows.OutboundEmailMessage.text(
 *     connectflows.ParameterValue.fromString('Your request was received'),
 *     connectflows.ParameterValue.fromString('We will be in touch shortly.'),
 *   ),
 * });
 * send.next(done);
 */
export class StartOutboundEmailContact extends NonTerminalAction {
  private readonly props: StartOutboundEmailContactProps;

  constructor(scope: Construct, id: string, props: StartOutboundEmailContactProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.START_OUTBOUND_EMAIL_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      FromEmailAddress: renderEmailAddress(this.props.from),
      DestinationEmailAddress: renderEmailAddress(this.props.to),
      AdditionalEmailRecipients: this.props.cc !== undefined
        ? { CcEmailAddresses: [renderEmailAddress(this.props.cc)] }
        : undefined,
      EmailMessage: this.props.message.renderEmailMessage(),
    });
  }
}
