import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { ParameterValue } from '../../parameter-value';
import { requireWholeNumber } from '../../private/checks';
import { ActionErrorType } from '../base/action-type';

/**
 * How a participant's input is validated before it is stored.
 *
 * Use the static factory methods to pick one form of validation — the service
 * accepts exactly one.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/store-customer-input.html
 */
export class ParticipantInputValidation {
  /**
   * Accept any input up to `maximumLength` digits.
   *
   * This is the only form of validation that can be combined with
   * `GetParticipantInputProps.encryption`, `inputTerminationSequence` and
   * `disableCancelKey`.
   *
   * @param maximumLength the greatest number of digits to accept
   */
  public static maximumLength(maximumLength: number): ParticipantInputValidation {
    requireWholeNumber(lit`InvalidParticipantInputMaximumLength`, maximumLength, 1, 'maximumLength');
    return new ParticipantInputValidation(
      { CustomValidation: { MaximumLength: `${maximumLength}` } },
      true,
      [],
    );
  }

  /**
   * Accept a phone number without a country code, dialled from
   * `countryCode`.
   *
   * Amazon Connect Customer prefixes the participant's input with the calling code for
   * that country, so participants are not made to enter it. Use this when
   * every participant calls from the same country.
   *
   * @param countryCode the two letter ISO 3166-1 alpha-2 country code, for example `CA`
   */
  public static localPhoneNumber(countryCode: string): ParticipantInputValidation {
    return new ParticipantInputValidation(
      {
        PhoneNumberValidation: {
          NumberFormat: 'Local',
          CountryCode: countryCode.toUpperCase(),
        },
      },
      false,
      [ActionErrorType.INVALID_PHONE_NUMBER],
    );
  }

  /**
   * Accept a phone number in E.164 international format.
   *
   * Participants must enter their own country code. Use this when
   * participants call from more than one country.
   */
  public static internationalPhoneNumber(): ParticipantInputValidation {
    return new ParticipantInputValidation(
      { PhoneNumberValidation: { NumberFormat: 'E164' } },
      false,
      [ActionErrorType.INVALID_PHONE_NUMBER],
    );
  }

  /**
   * Whether this validation allows the DTMF collection parameters to be set.
   *
   * Only `maximumLength` validation does; the service rejects a termination
   * sequence, a disabled cancel key or input encryption alongside phone number
   * validation.
   *
   * @internal
   */
  public readonly _allowsDtmfConfiguration: boolean;

  /**
   * The error types the service requires a storing input to route when it uses
   * this validation, on top of the ones the action always requires.
   *
   * Phone number validation can fail on input the service cannot parse, and it
   * rejects the flow unless that failure is routed somewhere.
   *
   * @internal
   */
  public readonly _requiredErrorTypes: ActionErrorType[];

  private readonly json: object;

  private constructor(json: object, allowsDtmfConfiguration: boolean, requiredErrorTypes: ActionErrorType[]) {
    this.json = json;
    this._allowsDtmfConfiguration = allowsDtmfConfiguration;
    this._requiredErrorTypes = requiredErrorTypes;
  }

  /**
   * Render this validation to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderValidation(): object {
    return this.json;
  }
}

/**
 * How a participant's input is encrypted before it is stored.
 *
 * Encrypting the input keeps sensitive entries such as card numbers out of the
 * contact record in plain text. Both properties are needed, and encryption can
 * only be used with `ParticipantInputValidation.maximumLength`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/encrypt-data-at-rest.html
 */
export interface ParticipantInputEncryption {
  /**
   * The identifier of the key uploaded to the Amazon Connect Customer instance for
   * encrypting participant input.
   */
  readonly encryptionKeyId: ParameterValue;

  /**
   * The PEM encoded public key to encrypt the input with.
   *
   * Must be signed with the key identified by `encryptionKeyId`.
   */
  readonly key: ParameterValue;
}
