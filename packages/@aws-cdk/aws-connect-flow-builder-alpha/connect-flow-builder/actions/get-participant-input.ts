import { Token, ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import type { Media } from './parameters/media';
import type { ParticipantInputEncryption, ParticipantInputValidation } from './parameters/participant-input-validation';
import { requireDtmfKeys } from '../private/checks';
import { renderDurationString } from '../private/duration';
import { omitUndefined, renderMedia } from '../private/render';
import type { PromptValue } from '../resource-values';

/**
 * Properties for a `GetParticipantInput` action.
 *
 * The action has two modes, chosen with `storeInput`:
 *
 * - left unset it collects a single key press and branches on it, so add a
 *   branch per key with `whenDtmf`. This is the *Get customer input* block in
 *   the flow designer.
 * - set to `true` it collects a multi digit entry and stores it in the
 *   `$.StoredCustomerInput` attribute, so `validation` is required and the
 *   collection properties below become available. This is the *Store customer
 *   input* block.
 *
 * Amazon Connect Customer rejects a flow that mixes the two: a storing-only property in
 * branching mode, or `whenDtmf` in storing mode.
 */
export interface GetParticipantInputProps extends ActionProps {
  /**
   * Play a prompt from the instance's prompt library.
   *
   * @default - no prompt is played; set one of the other message properties
   */
  readonly promptId?: PromptValue;

  /**
   * Deliver plain text, spoken by Amazon Polly on a voice contact.
   *
   * @default - no text is delivered; set one of the other message properties
   */
  readonly text?: ParameterValue;

  /**
   * Deliver text marked up with Speech Synthesis Markup Language, giving
   * control over pronunciation, pauses and emphasis.
   *
   * @default - no SSML is delivered; set one of the other message properties
   */
  readonly ssml?: ParameterValue;

  /**
   * Play a media file from an external location.
   *
   * @default - no media is played; set one of the other message properties
   */
  readonly media?: Media;

  /**
   * Skip the prompt when the participant has already pressed a key that the
   * flow has not consumed yet.
   *
   * Lets a participant who already knows the option they want answer a menu
   * without listening to it.
   *
   * @default false
   */
  readonly skipWhenDtmfBufferEnabled?: boolean;

  /**
   * How long to wait for the participant's first key press before raising
   * `ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED`.
   *
   * Must be between 1 and 180 seconds.
   *
   * Amazon Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   */
  readonly inputTimeLimit: DurationValue;

  /**
   * Collect a multi digit entry and store it in the `$.StoredCustomerInput`
   * attribute, rather than branching on a single key press.
   *
   * When true, `validation` is required and `whenDtmf` cannot be used. Storing
   * the input is only supported on voice contacts.
   *
   * @default false - collect one key press and branch on it
   */
  readonly storeInput?: boolean;

  /**
   * How the collected input is validated before it is stored.
   *
   * Required when `storeInput` is true, and rejected otherwise.
   *
   * @default - no validation; only valid when the input is not being stored
   */
  readonly validation?: ParticipantInputValidation;

  /**
   * Encrypt the collected input, keeping sensitive entries such as card
   * numbers out of the contact record in plain text.
   *
   * Only valid alongside `ParticipantInputValidation.maximumLength`.
   *
   * @default - the input is stored unencrypted
   */
  readonly encryption?: ParticipantInputEncryption;

  /**
   * The key presses that mark the end of the participant's entry, instead of
   * the default `#`.
   *
   * Between one and five of `0` to `9`, `*` and `#`. A sequence containing `*`
   * additionally needs `disableCancelKey`, because `*` otherwise clears the
   * entry. Only valid alongside `ParticipantInputValidation.maximumLength`.
   *
   * @default - the entry ends on `#`
   */
  readonly inputTerminationSequence?: string;

  /**
   * Treat `*` as an ordinary key rather than as the key that clears everything
   * the participant has entered so far.
   *
   * Only valid alongside `ParticipantInputValidation.maximumLength`.
   *
   * @default false - `*` clears the entry
   */
  readonly disableCancelKey?: boolean;

  /**
   * How long to wait between two key presses before treating the entry as
   * complete.
   *
   * Must be between 1 and 20 seconds. Only valid when the input is being
   * stored.
   *
   * A reference must resolve to a number of seconds.
   *
   * @default - the service default of 5 seconds
   */
  readonly interdigitTimeLimit?: DurationValue;
}

/**
 * Plays a message and collects the participant's key presses.
 *
 * Left in its default mode the action collects a single key press and branches
 * on it, one branch per key added with `whenDtmf`. Set `storeInput` to collect
 * a multi digit entry into the `$.StoredCustomerInput` attribute instead, with
 * optional validation and encryption.
 *
 * Raises `ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED` when the participant does
 * not answer in time, `ActionErrorType.INVALID_PHONE_NUMBER` when phone number
 * validation rejects a stored entry, and `ActionErrorType.NO_MATCHING_ERROR`
 * for anything else.
 *
 * @example
 * const sales = new connectflows.MessageParticipant(this, 'Sales', {
 *   text: connectflows.ParameterValue.fromString('Connecting you to sales.'),
 * });
 * const fallback = new connectflows.MessageParticipant(this, 'Fallback', {
 *   text: connectflows.ParameterValue.fromString('Sorry, I did not get that.'),
 * });
 *
 * const menu = new connectflows.GetParticipantInput(this, 'Menu', {
 *   text: connectflows.ParameterValue.fromString('Press 1 for sales.'),
 *   inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
 * });
 * menu.whenDtmf('1', sales);
 * menu.next(fallback);
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/get-customer-input.html
 */
export class GetParticipantInput extends NonTerminalAction {
  private readonly props: GetParticipantInputProps;
  private readonly storesInput: boolean;

  constructor(scope: Construct, id: string, props: GetParticipantInputProps) {
    super(scope, id, props);

    this.props = props;
    if (props.inputTerminationSequence !== undefined) {
      requireDtmfKeys(lit`InvalidInputTerminationSequence`, props.inputTerminationSequence, 'inputTerminationSequence', this);
    }
    this.storesInput = props.storeInput ?? false;
  }

  public get actionType(): ActionType {
    return ActionType.GET_PARTICIPANT_INPUT;
  }

  /**
   * Continue the flow with `action` when the participant presses `key`.
   *
   * Keys are matched in the order they were added. A key press matching none
   * of them follows the transition set with `next`. Only available when the
   * input is not being stored, because a stored entry is many digits long and
   * so cannot be branched on.
   *
   * @param key the single key to match: `0` to `9`, `*` or `#`
   * @param action the action to run when the participant presses that key
   */
  public whenDtmf(key: string, action: Action): void {
    requireDtmfKeys(lit`InvalidDtmfKey`, key, 'a DTMF branch key', this);
    if (!Token.isUnresolved(key) && key.length !== 1) {
      throw new ValidationError(lit`InvalidDtmfKey`, `a DTMF branch key is a single key, got ${JSON.stringify(key)}`, this);
    }
    this.addConditionTransition(Condition.isEqualTo(key), action);
  }

  public renderParameters(): object {
    return omitUndefined({
      PromptId: this.props.promptId?.jsonValue,
      Text: this.props.text?.jsonValue,
      SSML: this.props.ssml?.jsonValue,
      Media: this.props.media !== undefined ? renderMedia(this.props.media) : undefined,
      SkipWhenDTMFBufferEnabled: this.props.skipWhenDtmfBufferEnabled !== undefined
        ? `${this.props.skipWhenDtmfBufferEnabled}`
        : undefined,
      InputTimeLimitSeconds: renderDurationString(this.props.inputTimeLimit, 'seconds', 'inputTimeLimit'),
      StoreInput: this.storesInput ? 'True' : 'False',
      InputValidation: this.props.validation?.renderValidation(),
      InputEncryption: this.renderEncryption(),
      DTMFConfiguration: this.renderDtmfConfiguration(),
    });
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    // A branching input has to route every way it can fail to produce a matched
    // key: an unmatched key, a participant who pressed nothing, and anything
    // else. A storing input has no conditions to miss and no time limit error,
    // but its validation can add one of its own.
    if (!this.storesInput) {
      return [
        ActionErrorType.NO_MATCHING_ERROR,
        ActionErrorType.NO_MATCHING_CONDITION,
        ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED,
      ];
    }

    return [
      ActionErrorType.NO_MATCHING_ERROR,
      ...this.props.validation?._requiredErrorTypes ?? [],
    ];
  }

  private renderEncryption(): object | undefined {
    if (this.props.encryption === undefined) {
      return undefined;
    }

    return {
      EncryptionKeyId: this.props.encryption.encryptionKeyId.jsonValue,
      Key: this.props.encryption.key.jsonValue,
    };
  }

  private renderDtmfConfiguration(): object | undefined {
    const configuration = omitUndefined({
      InputTerminationSequence: this.props.inputTerminationSequence,
      DisableCancelKey: this.props.disableCancelKey !== undefined
        ? (this.props.disableCancelKey ? 'True' : 'False')
        : undefined,
      InterdigitTimeLimitSeconds: this.props.interdigitTimeLimit !== undefined
        ? renderDurationString(this.props.interdigitTimeLimit, 'seconds', 'interdigitTimeLimit')
        : undefined,
    });

    return Object.keys(configuration).length > 0 ? configuration : undefined;
  }
}
