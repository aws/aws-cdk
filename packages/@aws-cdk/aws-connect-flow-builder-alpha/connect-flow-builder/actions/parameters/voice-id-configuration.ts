import type { DurationValue } from '../../duration-value';
import type { ParameterValue } from '../../parameter-value';

/**
 * How Amazon Connect Voice ID authenticates the caller for this contact.
 *
 * Both properties are required together: Amazon Connect Customer rejects an
 * `UpdateContactData` that turns authentication on without a threshold and a
 * minimum speech time, and rejects either of them when authentication is off.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/voice-id.html
 */
export interface VoiceIdAuthentication {
  /**
   * How confident Voice ID has to be that the voice matches the enrolment
   * before the caller counts as authenticated.
   *
   * A score from 0 to 100. Raising it makes a match harder to achieve, so more
   * callers reach `CheckVoiceId`'s `whenNotAuthenticated` branch and fewer
   * impostors reach `whenAuthenticated`. Amazon Connect Customer rejects a value outside
   * the range, and accepts a reference so the threshold can vary per contact.
   */
  readonly threshold: ParameterValue;

  /**
   * How much of the caller speaking Voice ID needs before it will decide.
   *
   * Between 5 and 10 seconds. Until it has that much, `CheckVoiceId` answers
   * `whenInconclusive`, so a shorter time gets an answer sooner at the cost of
   * more inconclusive ones.
   *
   * A reference must resolve to a number of seconds.
   */
  readonly minimumSpeechTime: DurationValue;
}

/**
 * How Amazon Connect Voice ID checks the caller against a fraudster watchlist
 * for this contact.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/voice-id-fraud-detection.html
 */
export interface VoiceIdFraudDetection {
  /**
   * How closely the caller's voice has to match a fraudster on the watchlist
   * before the contact counts as high risk.
   *
   * A score from 0 to 100. A score at or above it takes `CheckVoiceId`'s
   * `whenHighRisk` branch, one below it takes `whenLowRisk`, so raising the
   * threshold lowers false positives and raises false negatives. Amazon Connect Customer
   * rejects a value outside the range, and accepts a reference so the threshold
   * can vary per contact.
   */
  readonly threshold: ParameterValue;

  /**
   * The watchlist of known fraudsters to check the caller against.
   *
   * A Voice ID watchlist id, which is a 22 character identifier — Amazon Connect Customer
   * rejects anything else, including the number the flow language reference
   * describes.
   *
   * @default - the default watchlist of the instance's Voice ID domain
   */
  readonly watchlistId?: ParameterValue;
}

/**
 * What Amazon Connect Voice ID does with this contact's audio.
 *
 * The three features are independent, and every combination of them is valid,
 * including none at all — `{}` turns all three off. What Amazon Connect Customer does
 * **not** accept is a half-configured feature, which is why the two scored
 * features carry their settings rather than a bare switch: turning one on
 * without its threshold is rejected, and so is a threshold with the feature off.
 *
 * None of this produces a result on its own. `StartVoiceIdStream` sends the
 * audio and `CheckVoiceId` reads the result, so a flow that authenticates a
 * caller needs all three actions.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactdata.html
 */
export interface VoiceIdConfiguration {
  /**
   * Stream the customer's audio to Voice ID.
   *
   * Voice ID can only work from audio it has been sent, so this has to be on for
   * the other two features to reach a conclusion — but it is set on the contact
   * rather than started here, and `StartVoiceIdStream` is what actually opens
   * the stream.
   *
   * @default false
   */
  readonly streamAudio?: boolean;

  /**
   * Compare the caller's voice against the enrolment Voice ID holds for the
   * identity they claim.
   *
   * @default - the caller is not authenticated
   */
  readonly authentication?: VoiceIdAuthentication;

  /**
   * Check the caller's voice against a watchlist of known fraudsters.
   *
   * @default - the caller is not checked for fraud
   */
  readonly fraudDetection?: VoiceIdFraudDetection;
}
