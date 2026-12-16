import type { IConstruct, IDependable } from 'constructs';
import { Construct, Dependable } from 'constructs';
import { Stack } from '../../../core';
import type { IAccessProfileRef } from '../cloudwatch.generated';

const grantsOfProfile = new WeakMap<IConstruct, IConstruct[]>();

/**
 * Record that an access grant names an access profile, as its principal or through
 * `AccessGrantPermission.assumeAccessProfile()`.
 */
export function recordAccessProfileGrant(profile: IAccessProfileRef, grant: IConstruct): void {
  if (!Construct.isConstruct(profile)) {
    return;
  }
  const grants = grantsOfProfile.get(profile) ?? [];
  grants.push(grant);
  grantsOfProfile.set(profile, grants);
}

/**
 * The access grants that name an access profile and are in the same stack as `consumer`.
 *
 * Resolved when dependencies are read at synthesis, so grants defined after the consumer count.
 * Grants in other stacks are left out: a grant in another stack that references a profile in the
 * consumer's stack already depends on that stack, and a dependency on it would be a cycle.
 */
export function accessProfileGrantsDependable(profile: IAccessProfileRef, consumer: IConstruct): IDependable {
  const dependable: IDependable = {};
  Dependable.implement(dependable, {
    get dependencyRoots() {
      if (!Construct.isConstruct(profile)) {
        return [];
      }
      const stack = Stack.of(consumer);
      return (grantsOfProfile.get(profile) ?? []).filter(grant => Stack.of(grant) === stack);
    },
  });
  return dependable;
}
