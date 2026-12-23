import type { IConstruct, IDependable } from 'constructs';

/**
 * An access profile that keeps the access grants an alert on it must be created after.
 */
export interface IAlertGrantTracker {
  /**
   * The grants added with `_registerAlertGrant()`, read when the template is synthesized.
   */
  readonly _alertGrants: IDependable;

  /**
   * Adds a grant that alerts on the profile are created after.
   */
  _registerAlertGrant(grant: IConstruct): void;
}

/**
 * Whether a profile keeps the grants for its alerts. True for `AccessProfile` and for a profile
 * referenced with `AccessProfile.fromAccessProfileAttributes()`; false for a `CfnAccessProfile`.
 */
export function tracksAlertGrants(profile: unknown): profile is IAlertGrantTracker {
  return typeof (profile as Partial<IAlertGrantTracker> | undefined)?._registerAlertGrant === 'function';
}
