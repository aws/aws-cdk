import { Token, ValidationError } from 'aws-cdk-lib';
import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import type { IConstruct } from 'constructs';

/**
 * Synthesis-time checks for rules that follow from what a parameter means, and so
 * can't drift from the service: a count is a whole number, a key is on the phone
 * keypad, an action that acts on a collection is given something to act on.
 *
 * Values that resolve later (tokens) are never checked.
 */

/** The error code type `lit` produces, without depending on its module path. */
type ErrorCode = ConstructorParameters<typeof ValidationError>[0];

/** The keys of a phone keypad, which is all DTMF can send. */
const DTMF_KEYS = /^[0-9*#]+$/;

/**
 * Fail if `value` is not a whole number of at least `min`.
 */
export function requireWholeNumber(code: ErrorCode, value: number, min: number, what: string, scope?: IConstruct): void {
  if (Token.isUnresolved(value)) {
    return;
  }
  if (!Number.isInteger(value) || value < min) {
    fail(code, `${what} must be a whole number of at least ${min}, got ${JSON.stringify(value)}`, scope);
  }
}

/**
 * Fail if `keys` contains anything other than `0`-`9`, `*` and `#`.
 */
export function requireDtmfKeys(code: ErrorCode, keys: string, what: string, scope?: IConstruct): void {
  if (Token.isUnresolved(keys)) {
    return;
  }
  if (!DTMF_KEYS.test(keys)) {
    fail(code, `${what} can only use the keys 0-9, * and #, got ${JSON.stringify(keys)}`, scope);
  }
}

/**
 * Fail if a required collection was given empty.
 */
export function requireNonEmpty(code: ErrorCode, collection: object, what: string, scope?: IConstruct): void {
  if (Token.isUnresolved(collection)) {
    return;
  }
  const size = Array.isArray(collection) ? collection.length : Object.keys(collection).length;
  if (size === 0) {
    fail(code, `${what} is empty, so the action has nothing to act on; pass at least one`, scope);
  }
}

function fail(code: ErrorCode, message: string, scope?: IConstruct): never {
  if (scope !== undefined) {
    throw new ValidationError(code, message, scope);
  }
  throw new UnscopedValidationError(code, message);
}
