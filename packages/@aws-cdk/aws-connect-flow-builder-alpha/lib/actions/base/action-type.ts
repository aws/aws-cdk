import { Token } from 'aws-cdk-lib';
import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
/**
 * The flow language type of an action, such as `Compare` or `GetCase`.
 *
 * Each built-in action names its own type. A custom `Action` subclass, for an
 * action this library doesn't model yet, names its type with `ActionType.of`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class ActionType {
  /**
   * An action type by its flow language name.
   *
   * The name isn't checked against the action types Amazon Connect Customer
   * supports: an unknown name, or one that is feature-gated on the account,
   * fails when the flow is deployed.
   *
   * @param name the name as it appears in the flow language, for example `'Compare'`
   */
  public static of(name: string): ActionType {
    if (!Token.isUnresolved(name) && !/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
      throw new UnscopedValidationError(
        lit`InvalidActionTypeName`,
        `an action type is letters and digits starting with a letter, got ${JSON.stringify(name)}`,
      );
    }
    return new ActionType(name);
  }

  /**
   * The name as it appears in the flow language.
   */
  public readonly name: string;

  private constructor(name: string) {
    this.name = name;
  }
}

/**
 * A condition under which an action follows its error transition.
 *
 * Not every action supports every error type; each action documents the ones
 * it can raise.
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/flow-language-actions.html#flow-language-actions-transitions
 */
export enum ActionErrorType {
  /**
   * A catch-all for any error the action raises that has no more specific
   * transition configured.
   */
  NO_MATCHING_ERROR = 'NoMatchingError',

  /**
   * No configured condition matched the compared value.
   */
  NO_MATCHING_CONDITION = 'NoMatchingCondition',

  /**
   * The supplied phone number was not valid.
   */
  INVALID_PHONE_NUMBER = 'InvalidPhoneNumber',

  /**
   * The participant did not provide input within the configured time limit.
   */
  INPUT_TIME_LIMIT_EXCEEDED = 'InputTimeLimitExceeded',

  /**
   * The connection was not established within the configured time limit.
   */
  CONNECTION_TIME_LIMIT_EXCEEDED = 'ConnectionTimeLimitExceeded',

  /**
   * The call could not be placed.
   */
  CALL_FAILED = 'CallFailed',

  /**
   * The target queue had already reached its configured capacity.
   */
  QUEUE_AT_CAPACITY = 'QueueAtCapacity',

  /**
   * The participant could not be found.
   */
  PARTICIPANT_NOT_FOUND = 'ParticipantNotFound',

  /**
   * The supplied callback number was not valid.
   */
  INVALID_CALLBACK_NUMBER = 'InvalidCallbackNumber',

  /**
   * The supplied callback number could not be dialled.
   */
  CALLBACK_NUMBER_NOT_DIALABLE = 'CallbackNumberNotDialable',

  /**
   * The action does not apply to the channel the contact arrived on — a voice
   * setting reached on a chat contact, or the other way around.
   *
   * A contact flow can serve both channels, so an action that configures only
   * one of them has to say where a contact on the other channel goes next.
   */
  CHANNEL_MISMATCH = 'ChannelMismatch',

  /**
   * The in-flight chat redaction settings could not be applied, so messages
   * would reach the agent unredacted.
   */
  IN_FLIGHT_REDACTION_CONFIGURATION_FAILED = 'InFlightRedactionConfigurationFailed',

  /**
   * The case was created or found, but could not be linked to the contact.
   *
   * Only the case actions raise this, and only when they were asked to link the
   * case to the contact. Amazon Connect Customer rejects a flow that handles this error
   * on a case action that was not.
   */
  CONTACT_NOT_LINKED = 'ContactNotLinked',

  /**
   * More than one case matched, so the action could not tell which one was
   * meant.
   */
  MULTIPLE_FOUND = 'MultipleFound',

  /**
   * No case matched.
   */
  NONE_FOUND = 'NoneFound',

  /**
   * More than one customer profile matched, so the action could not tell which
   * one was meant.
   *
   * The Customer Profiles actions spell this error differently from the case
   * actions, which raise `MULTIPLE_FOUND`. Amazon Connect Customer rejects the case
   * spelling on a profile action and the profile spelling on a case action, so
   * the two cannot be merged.
   */
  MULTIPLE_FOUND_ERROR = 'MultipleFoundError',

  /**
   * No customer profile matched.
   *
   * The profile spelling of `NONE_FOUND` — see `MULTIPLE_FOUND_ERROR`.
   */
  NONE_FOUND_ERROR = 'NoneFoundError',

  /**
   * The asynchronous work the action is waiting on has not finished yet.
   *
   * Raised by `LoadLambdaFunctionResult` while the function is still running.
   * Route it to a `Wait` that loops back, to poll until the result is ready.
   */
  IN_PROGRESS = 'InProgress',

  /**
   * The message template could not be rendered, for example because an
   * attribute it uses has no value.
   */
  TEMPLATE_RENDERING_ERROR = 'TemplateRenderingError',

  /**
   * The action's own time limit ran out before it finished.
   *
   * Raised by `ShowView` when nobody submitted the view within its invocation
   * time limit. Distinct from `INPUT_TIME_LIMIT_EXCEEDED`, which is what
   * `GetParticipantInput` raises; Amazon Connect Customer rejects each spelling on the
   * other action.
   */
  TIME_LIMIT_EXCEEDED = 'TimeLimitExceeded',
}
