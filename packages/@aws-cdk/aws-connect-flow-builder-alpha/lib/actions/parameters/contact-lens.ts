import type { ParameterValue } from '../../parameter-value';

/**
 * What a redacted transcript and recording keep.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingbehavior.html
 */
export class RedactionResults {
  /**
   * Keep both the redacted and the original transcript and recording.
   *
   * Anyone with permission to the original still sees the sensitive data, so
   * choose this only when you need the unredacted copy for another purpose.
   */
  public static readonly REDACTED_AND_ORIGINAL = new RedactionResults('RedactedAndOriginal');

  /**
   * Keep only the redacted transcript and recording, and discard the original.
   */
  public static readonly REDACTED_ONLY = new RedactionResults('RedactedOnly');

  /**
   * Choose between the two at contact time.
   *
   * @param results the value, spelled as Amazon Connect Customer spells it — `RedactedAndOriginal` or `RedactedOnly`
   */
  public static of(results: ParameterValue): RedactionResults {
    return new RedactionResults(results.jsonValue);
  }

  /**
   * The value exactly as it appears in the flow language JSON.
   */
  public readonly jsonValue: string;

  private constructor(jsonValue: string) {
    this.jsonValue = jsonValue;
  }
}

/**
 * What a redacted entity is replaced with.
 */
export enum RedactionMaskMode {
  /**
   * Replace the entity with the name of the kind of data it was, so
   * `555-0100` becomes `[PHONE]`.
   *
   * Useful when a reviewer needs to know what was removed.
   */
  ENTITY_TYPE = 'EntityType',

  /**
   * Replace every redacted entity with the same `[PII]` marker, whatever kind
   * of data it was.
   *
   * This is the Amazon Connect Customer default.
   */
  PII = 'PII',
}

/**
 * A kind of sensitive data Contact Lens can find and redact.
 *
 * Leaving the entity list unset redacts every kind, which is usually what you
 * want; name entities only to redact a subset.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/enable-analytics.html
 */
export enum RedactionEntity {
  /**
   * A bank account number.
   */
  BANK_ACCOUNT_NUMBER = 'BANK_ACCOUNT_NUMBER',

  /**
   * A bank routing number.
   */
  BANK_ROUTING = 'BANK_ROUTING',

  /**
   * A credit or debit card number.
   */
  CREDIT_DEBIT_NUMBER = 'CREDIT_DEBIT_NUMBER',

  /**
   * A credit or debit card verification code.
   */
  CREDIT_DEBIT_CVV = 'CREDIT_DEBIT_CVV',

  /**
   * A credit or debit card expiry date.
   */
  CREDIT_DEBIT_EXPIRY = 'CREDIT_DEBIT_EXPIRY',

  /**
   * An international bank account number.
   */
  INTERNATIONAL_BANK_ACCOUNT_NUMBER = 'INTERNATIONAL_BANK_ACCOUNT_NUMBER',

  /**
   * A personal identification number.
   */
  PIN = 'PIN',

  /**
   * A SWIFT code identifying a bank.
   */
  SWIFT_CODE = 'SWIFT_CODE',

  /**
   * A Canadian health number.
   */
  CA_HEALTH_NUMBER = 'CA_HEALTH_NUMBER',

  /**
   * A UK National Health Service number.
   */
  UK_NATIONAL_HEALTH_SERVICE_NUMBER = 'UK_NATIONAL_HEALTH_SERVICE_NUMBER',

  /**
   * A Canadian social insurance number.
   */
  CA_SOCIAL_INSURANCE_NUMBER = 'CA_SOCIAL_INSURANCE_NUMBER',

  /**
   * A US social security number.
   */
  SSN = 'SSN',

  /**
   * A UK national insurance number.
   */
  UK_NATIONAL_INSURANCE_NUMBER = 'UK_NATIONAL_INSURANCE_NUMBER',

  /**
   * A passport number.
   */
  PASSPORT_NUMBER = 'PASSPORT_NUMBER',

  /**
   * A driving licence number.
   */
  DRIVER_ID = 'DRIVER_ID',

  /**
   * An Indian Aadhaar number.
   */
  IN_AADHAAR = 'IN_AADHAAR',

  /**
   * A person's name.
   */
  NAME = 'NAME',

  /**
   * A person's age.
   */
  AGE = 'AGE',

  /**
   * An email address.
   */
  EMAIL = 'EMAIL',

  /**
   * A telephone number.
   */
  PHONE = 'PHONE',

  /**
   * A postal address.
   */
  ADDRESS = 'ADDRESS',

  /**
   * A US individual taxpayer identification number.
   */
  US_INDIVIDUAL_TAX_IDENTIFICATION_NUMBER = 'US_INDIVIDUAL_TAX_IDENTIFICATION_NUMBER',

  /**
   * A UK unique taxpayer reference number.
   */
  UK_UNIQUE_TAXPAYER_REFERENCE_NUMBER = 'UK_UNIQUE_TAXPAYER_REFERENCE_NUMBER',

  /**
   * An Indian permanent account number.
   */
  IN_PERMANENT_ACCOUNT_NUMBER = 'IN_PERMANENT_ACCOUNT_NUMBER',

  /**
   * An Indian NREGA job card number.
   */
  IN_NREGA = 'IN_NREGA',

  /**
   * An AWS access key id.
   */
  AWS_ACCESS_KEY = 'AWS_ACCESS_KEY',

  /**
   * An AWS secret access key.
   */
  AWS_SECRET_KEY = 'AWS_SECRET_KEY',

  /**
   * An IP address.
   */
  IP_ADDRESS = 'IP_ADDRESS',

  /**
   * A MAC address.
   */
  MAC_ADDRESS = 'MAC_ADDRESS',

  /**
   * A password.
   */
  PASSWORD = 'PASSWORD',

  /**
   * A web address.
   */
  URL = 'URL',

  /**
   * A user name.
   */
  USERNAME = 'USERNAME',

  /**
   * A vehicle registration plate.
   */
  LICENSE_PLATE = 'LICENSE_PLATE',

  /**
   * A vehicle identification number.
   */
  VEHICLE_IDENTIFICATION_NUMBER = 'VEHICLE_IDENTIFICATION_NUMBER',

  /**
   * An Indian voter identification number.
   */
  IN_VOTER_NUMBER = 'IN_VOTER_NUMBER',

  /**
   * A date or a time.
   */
  DATE_TIME = 'DATE_TIME',

  /**
   * The agent's display name.
   */
  AGENT_DISPLAY_NAME = 'AGENT_DISPLAY_NAME',

  /**
   * The customer's display name.
   */
  CUSTOMER_DISPLAY_NAME = 'CUSTOMER_DISPLAY_NAME',

  /**
   * The file name of a chat attachment.
   */
  ATTACHMENT_NAME = 'ATTACHMENT_NAME',
}

/**
 * How Contact Lens redacts sensitive data from the transcript and the
 * recording.
 *
 * Redaction happens after the contact ends, on the stored transcript and
 * recording. To keep sensitive data from reaching the agent in the first place
 * on a chat contact, use `ChatAnalytics.inFlightRedaction` as well.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingbehavior.html
 */
export interface Redaction {
  /**
   * Whether to keep the original transcript and recording alongside the
   * redacted one.
   */
  readonly results: RedactionResults;

  /**
   * What each redacted entity is replaced with.
   *
   * @default RedactionMaskMode.PII
   */
  readonly maskMode?: RedactionMaskMode;

  /**
   * The kinds of sensitive data to redact.
   *
   * Must not be empty. Leave it unset to redact every kind Contact Lens can
   * find, which is what most flows want.
   *
   * @default - every kind of sensitive data
   */
  readonly entities?: RedactionEntity[];
}

/**
 * How Contact Lens redacts sensitive data from chat messages while the contact
 * is still live.
 *
 * Unlike `Redaction`, this runs on each message before it is delivered, so the
 * agent never sees the sensitive data. It cannot be combined with every entity:
 * Amazon Connect Customer rejects the entities that need the whole conversation for
 * context, which `Redaction` can still take because it runs afterwards.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingandanalyticsbehavior.html
 */
export interface InFlightChatRedaction {
  /**
   * What each redacted entity is replaced with.
   *
   * @default RedactionMaskMode.PII
   */
  readonly maskMode?: RedactionMaskMode;

  /**
   * The kinds of sensitive data to redact.
   *
   * Must not be empty. Eight entities cannot be redacted in flight, because
   * finding them needs more of the conversation than one message:
   * `IN_PERMANENT_ACCOUNT_NUMBER`, `IN_NREGA`, `IN_VOTER_NUMBER`, `IN_AADHAAR`,
   * `DATE_TIME`, `CUSTOMER_DISPLAY_NAME`, `AGENT_DISPLAY_NAME` and
   * `ATTACHMENT_NAME`. Name them in `Redaction.entities` instead, which redacts
   * the stored transcript once the contact has ended.
   *
   * @default - every kind of sensitive data that can be redacted in flight
   */
  readonly entities?: RedactionEntity[];

  /**
   * Whether to deliver a message that could not be redacted.
   *
   * Leaving this off drops the message rather than risk showing the agent
   * something that should have been redacted; turning it on delivers it
   * unredacted so the conversation is not silently broken.
   *
   * @default false
   */
  readonly deliverUnprocessedMessages?: boolean;
}

/**
 * When Contact Lens analyses a voice conversation.
 *
 * Amazon Connect Customer accepts one mode per action and rejects a flow that asks for
 * both, so a flow that wants real-time analysis and a post-contact analysis of
 * the same contact is not expressible — pick the one the flow acts on.
 */
export enum VoiceAnalyticsMode {
  /**
   * Analyse the conversation as it happens, so rules can act on it while the
   * contact is live.
   */
  REAL_TIME = 'RealTime',

  /**
   * Analyse the conversation once the contact has ended.
   */
  POST_CONTACT = 'PostContact',
}

/**
 * A kind of conversation Contact Lens writes a generative summary for.
 */
export enum SummaryMode {
  /**
   * Summarise the conversation once the contact has ended.
   */
  POST_CONTACT = 'PostContact',

  /**
   * Summarise the part of the contact the customer spent with a bot rather
   * than an agent.
   */
  AUTOMATED_INTERACTION = 'AutomatedInteraction',
}
