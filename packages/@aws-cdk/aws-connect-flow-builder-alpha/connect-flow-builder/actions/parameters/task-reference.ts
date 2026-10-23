import type { ParameterValue } from '../../parameter-value';

/**
 * A piece of data attached to a task, shown to the agent who works it.
 *
 * `ContactReference` is the same shape for the contact running the flow rather
 * than for a task being created.
 *
 * @see ContactReference
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createtask.html
 */
export interface TaskReference {
  /**
   * What kind of data the value is, which decides how the agent's workspace
   * renders it — a `URL` becomes a link, an `ATTACHMENT` a downloadable file.
   */
  readonly type: TaskReferenceType;

  /**
   * The value itself.
   */
  readonly value: ParameterValue;
}

/**
 * The kind of data a task reference holds.
 *
 * `ContactReferenceType` is the same list for a reference on the contact rather
 * than on a task. Keep the two in step when Amazon Connect Customer adds a kind to
 * either.
 *
 * @see ContactReferenceType
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createtask.html
 */
export enum TaskReferenceType {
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
