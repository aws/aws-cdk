import { Tokenization } from 'aws-cdk-lib';
import type { Duration } from 'aws-cdk-lib';
import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { DurationValue } from '../duration-value';

/** The unit a flow language parameter expects a length of time in. */
export type DurationUnit = 'milliseconds' | 'seconds' | 'minutes';

const FACTORY: Record<DurationUnit, string> = {
  milliseconds: 'DurationValue.millisecondsFromJsonPath',
  seconds: 'DurationValue.secondsFromJsonPath',
  minutes: 'DurationValue.minutesFromJsonPath',
};

function convert(duration: Duration, unit: DurationUnit): number {
  switch (unit) {
    case 'milliseconds': return duration.toMilliseconds();
    case 'seconds': return duration.toSeconds();
    case 'minutes': return duration.toMinutes();
  }
}

/**
 * The JSONPath of a reference, after checking it holds the unit the parameter reads.
 */
function jsonPathIn(value: DurationValue, unit: DurationUnit, parameter: string): string {
  if (value._jsonPathUnit !== unit) {
    throw new UnscopedValidationError(
      lit`DurationUnitMismatch`,
      `${parameter} reads ${JSON.stringify(value.jsonPath)} as ${unit}, but it was built as ${value._jsonPathUnit}; ` +
        `use ${FACTORY[unit]} and store the value in ${unit}`,
    );
  }
  return value.jsonPath!;
}

/**
 * Render a `DurationValue` for a parameter whose fixed form is a numeric
 * string, such as `"30"`. A reference renders as the JSONPath itself.
 */
export function renderDurationString(value: DurationValue, unit: DurationUnit, parameter: string): string {
  return value.duration !== undefined
    ? Tokenization.stringifyNumber(convert(value.duration, unit))
    : jsonPathIn(value, unit, parameter);
}

/**
 * Render a `DurationValue` for a parameter whose fixed form is a JSON number,
 * such as `30`. A reference renders as the JSONPath string.
 */
export function renderDurationNumber(value: DurationValue, unit: DurationUnit, parameter: string): number | string {
  return value.duration !== undefined ? convert(value.duration, unit) : jsonPathIn(value, unit, parameter);
}
