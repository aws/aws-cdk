import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * The kind of content a `LoadContactContent` action loads.
 *
 * The flow language accepts only these values, and only statically.
 */
export enum ContactContentType {
  /**
   * The email message the contact was created from.
   */
  EMAIL_MESSAGE = 'EmailMessage',
}

/**
 * Properties for a `LoadContactContent` action.
 */
export interface LoadContactContentProps extends ActionProps {
  /**
   * The content to load.
   *
   * Amazon Connect Customer requires this parameter. `EMAIL_MESSAGE` is the only value it
   * accepts, so it is rendered when the property is not set.
   *
   * @default ContactContentType.EMAIL_MESSAGE
   */
  readonly contentType?: ContactContentType;
}

/**
 * Loads content stored with the contact, such as the email message that
 * started it, so later actions can read it.
 *
 * Amazon Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const reply: connectflows.MessageParticipant;
 *
 * const load = new connectflows.LoadContactContent(this, 'LoadEmail');
 * load.next(reply);
 */
export class LoadContactContent extends NonTerminalAction {
  private readonly contentType: ContactContentType;

  constructor(scope: Construct, id: string, props: LoadContactContentProps = {}) {
    super(scope, id, props);

    this.contentType = props.contentType ?? ContactContentType.EMAIL_MESSAGE;
  }

  public get actionType(): ActionType {
    return ActionType.LOAD_CONTACT_CONTENT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      ContentType: this.contentType,
    };
  }
}
