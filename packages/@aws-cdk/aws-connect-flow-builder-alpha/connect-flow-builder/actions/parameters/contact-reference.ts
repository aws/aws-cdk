import type { ParameterValue } from '../../parameter-value';

/**
 * A piece of data attached to a contact, shown to the agent who takes it.
 *
 * The same shape as `TaskReference`, which attaches data to a task
 * `CreateTask` is creating rather than to the contact running the flow. The two
 * are kept separate because they belong to different actions, and Amazon
 * Connect could add a type to one list without adding it to the other.
 *
 * @see TaskReference
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactdata.html
 */
export interface ContactReference {
  /**
   * What kind of data the value is, which decides how the agent's workspace
   * renders it — a `URL` becomes a link, an `ATTACHMENT` a downloadable file.
   *
   * Amazon Connect Customer requires this to be one of the values below spelled out
   * statically, so it cannot be taken from a contact attribute.
   */
  readonly type: ContactReferenceType;

  /**
   * The value itself.
   */
  readonly value: ParameterValue;
}

/**
 * The kind of data a contact reference holds.
 *
 * The same members as `TaskReferenceType`, kept as a separate enum for the
 * reason given on `ContactReference`. Every member below has been accepted by
 * the live service on an `UpdateContactData`.
 *
 * @see TaskReferenceType
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactdata.html
 */
export enum ContactReferenceType {
  /**
   * A URL, rendered as a link in the agent's workspace.
   */
  URL = 'URL',

  /**
   * A file attached to the contact.
   */
  ATTACHMENT = 'ATTACHMENT',

  /**
   * The analysis of another contact.
   */
  CONTACT_ANALYSIS = 'CONTACT_ANALYSIS',

  /**
   * A number.
   */
  NUMBER = 'NUMBER',

  /**
   * Free text.
   */
  STRING = 'STRING',

  /**
   * A date, which has to be an epoch timestamp.
   */
  DATE = 'DATE',

  /**
   * An email address.
   */
  EMAIL = 'EMAIL',

  /**
   * An email message.
   */
  EMAIL_MESSAGE = 'EMAIL_MESSAGE',

  /**
   * The plain text body of an email message.
   */
  EMAIL_MESSAGE_PLAIN_TEXT = 'EMAIL_MESSAGE_PLAIN_TEXT',

  /**
   * The plain text body of an email message, with sensitive data redacted.
   */
  EMAIL_MESSAGE_PLAIN_TEXT_REDACTED = 'EMAIL_MESSAGE_PLAIN_TEXT_REDACTED',

  /**
   * An email message with sensitive data redacted.
   */
  EMAIL_MESSAGE_REDACTED = 'EMAIL_MESSAGE_REDACTED',
}
