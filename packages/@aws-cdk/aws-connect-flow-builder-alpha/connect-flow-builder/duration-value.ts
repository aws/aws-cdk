import type { Duration } from 'aws-cdk-lib';
import { ParameterValue } from './parameter-value';

/**
 * A length of time taken by a flow action parameter, such as a time limit or
 * a delay.
 *
 * The value is either a fixed `Duration` or a JSONPath reference resolved
 * while the contact is in the flow, the flow designer's *Set manually* and
 * *Set dynamically* options.
 *
 * A reference names the unit it holds, and synthesis fails if that isn't the
 * unit the parameter reads, which each parameter's documentation gives. Amazon
 * Connect accepts a reference for some of these parameters and rejects it for
 * others, at deployment.
 */
export class DurationValue {
  /**
   * A fixed length of time.
   *
   * @param duration the length of time
   */
  public static of(duration: Duration): DurationValue {
    return new DurationValue(duration, undefined);
  }

  /**
   * A reference to a number of seconds resolved while the contact is in the
   * flow, for example `'$.Attributes.timeoutSeconds'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static secondsFromJsonPath(jsonPath: string): DurationValue {
    return new DurationValue(undefined, ParameterValue.fromJsonPath(jsonPath).jsonValue, 'seconds');
  }

  /**
   * A reference to a number of minutes resolved while the contact is in the
   * flow, for example `'$.Attributes.timeLimitMinutes'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static minutesFromJsonPath(jsonPath: string): DurationValue {
    return new DurationValue(undefined, ParameterValue.fromJsonPath(jsonPath).jsonValue, 'minutes');
  }

  /**
   * A reference to a number of milliseconds resolved while the contact is in
   * the flow, for example `'$.Attributes.delayMilliseconds'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static millisecondsFromJsonPath(jsonPath: string): DurationValue {
    return new DurationValue(undefined, ParameterValue.fromJsonPath(jsonPath).jsonValue, 'milliseconds');
  }

  /**
   * The fixed length of time, if this value is fixed.
   */
  public readonly duration?: Duration;

  /**
   * The JSONPath reference, if this value is resolved at contact time.
   */
  public readonly jsonPath?: string;

  /**
   * The unit a reference holds.
   *
   * @internal
   */
  public readonly _jsonPathUnit?: string;

  private constructor(duration: Duration | undefined, jsonPath: string | undefined, jsonPathUnit?: string) {
    this.duration = duration;
    this.jsonPath = jsonPath;
    this._jsonPathUnit = jsonPathUnit;
  }
}
