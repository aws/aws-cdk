import type { IConstruct, IDependable } from 'constructs';
import { Construct, Dependable } from 'constructs';
import { Stack } from '../../../core';
import type { IAccessProfileRef } from '../cloudwatch.generated';

interface RecordedGrant {
  readonly grant: IConstruct;
  readonly scopedToAlerts: boolean;
}

const grantsOfProfile = new WeakMap<IConstruct, RecordedGrant[]>();

/**
 * Record that an access grant names an access profile, as its principal or through
 * `AccessGrantPermission.assumeAccessProfile()`.
 *
 * @param scopedToAlerts whether a scoped action of the grant is limited to `Alert` resources
 */
export function recordAccessProfileGrant(profile: IAccessProfileRef, grant: IConstruct, scopedToAlerts: boolean): void {
  if (!Construct.isConstruct(profile)) {
    return;
  }
  const grants = grantsOfProfile.get(profile) ?? [];
  grants.push({ grant, scopedToAlerts });
  grantsOfProfile.set(profile, grants);
}

/**
 * The access grants that name an access profile and are in the same stack as `consumer`.
 *
 * Resolved when dependencies are read at synthesis, so grants defined after the consumer count.
 * Grants in other stacks are left out: a grant in another stack that references a profile in the
 * consumer's stack already depends on that stack, and a dependency on it would be a cycle. Grants
 * with a scoped action limited to `Alert` resources are left out too: they can reference an alert
 * on the profile, and the service does not need them to create an alert.
 */
export function accessProfileGrantsDependable(profile: IAccessProfileRef, consumer: IConstruct): IDependable {
  const dependable: IDependable = {};
  Dependable.implement(dependable, {
    get dependencyRoots() {
      if (!Construct.isConstruct(profile)) {
        return [];
      }
      const stack = Stack.of(consumer);
      return (grantsOfProfile.get(profile) ?? [])
        .filter(({ grant, scopedToAlerts }) => Stack.of(grant) === stack && !scopedToAlerts)
        .map(({ grant }) => grant);
    },
  });
  return dependable;
}
