import type { IConstruct, IDependable } from 'constructs';
import { Construct, Dependable } from 'constructs';
import { Stack } from '../../../core';
import type { IAccessProfileRef } from '../cloudwatch.generated';

interface RecordedGrant {
  readonly grant: IConstruct;
  readonly resourceArns: string[];
}

const grantsOfProfile = new WeakMap<IConstruct, RecordedGrant[]>();

/**
 * Record that an access grant names an access profile, as its principal or through
 * `AccessGrantPermission.assumeAccessProfile()`.
 *
 * @param resourceArns the resource ARNs that the grant's scoped actions name
 */
export function recordAccessProfileGrant(profile: IAccessProfileRef, grant: IConstruct, resourceArns: string[]): void {
  if (!Construct.isConstruct(profile)) {
    return;
  }
  const grants = grantsOfProfile.get(profile) ?? [];
  grants.push({ grant, resourceArns });
  grantsOfProfile.set(profile, grants);
}

/**
 * The access grants that name an access profile and are in the same stack as `consumer`.
 *
 * Resolved when dependencies are read at synthesis, so grants defined after the consumer count.
 * Grants in other stacks are left out: a grant in another stack that references a profile in the
 * consumer's stack already depends on that stack, and a dependency on it would be a cycle. Grants
 * whose scoped actions name `consumerArn` are left out too, because they reference the consumer.
 */
export function accessProfileGrantsDependable(profile: IAccessProfileRef, consumer: IConstruct, consumerArn: string): IDependable {
  const dependable: IDependable = {};
  Dependable.implement(dependable, {
    get dependencyRoots() {
      if (!Construct.isConstruct(profile)) {
        return [];
      }
      const stack = Stack.of(consumer);
      return (grantsOfProfile.get(profile) ?? [])
        .filter(({ grant, resourceArns }) => Stack.of(grant) === stack && !resourceArns.some(arn => arn.includes(consumerArn)))
        .map(({ grant }) => grant);
    },
  });
  return dependable;
}
