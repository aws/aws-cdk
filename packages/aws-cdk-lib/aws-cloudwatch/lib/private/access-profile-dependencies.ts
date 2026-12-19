/**
 * Orders an alert after the access grants of its access profile.
 *
 * When an alert is created, the service checks that the alert may use its profile, so the grants
 * that allow this must already exist. The alert references only the profile, and each grant
 * references only the profile, so CloudFormation sees no order between them:
 *
 *     Profile  <-  Grant    (the grant names the profile)
 *     Profile  <-  Alert    (the alert names the profile)
 *
 * Each grant registers itself on every profile it names, and each alert depends on the grants
 * registered on its profile. The list is read at synthesis, so a grant defined after the alert
 * counts too. Two kinds of grant are left out, because depending on them would make a cycle:
 *
 * - a grant in another stack, which already depends on the profile's stack;
 * - a grant on alert resources, which can name the alert itself. The service does not need such a
 *   grant to create an alert.
 */
import type { IConstruct, IDependable } from 'constructs';
import { Construct, Dependable } from 'constructs';
import { Stack } from '../../../core';
import type { IAccessProfileRef } from '../cloudwatch.generated';

interface RegisteredGrant {
  readonly grant: IConstruct;
  readonly onAlertResources: boolean;
}

const grantsByProfile = new WeakMap<IConstruct, RegisteredGrant[]>();

/**
 * Register a grant on a profile it names, as its principal or through
 * `AccessGrantPermission.assumeAccessProfile()`. A profile from outside the app has no grants to track.
 *
 * @param onAlertResources whether a scoped action of the grant is limited to `Alert` resources
 */
export function recordAccessProfileGrant(profile: IAccessProfileRef, grant: IConstruct, onAlertResources: boolean): void {
  if (!Construct.isConstruct(profile)) {
    return;
  }
  const grants = grantsByProfile.get(profile) ?? [];
  grants.push({ grant, onAlertResources });
  grantsByProfile.set(profile, grants);
}

/**
 * A dependable for `consumer.node.addDependency()` that stands for the grants registered on the
 * profile, in the consumer's stack and not on alert resources.
 */
export function accessProfileGrantsDependable(profile: IAccessProfileRef, consumer: IConstruct): IDependable {
  const dependable: IDependable = {};
  Dependable.implement(dependable, {
    get dependencyRoots() {
      if (!Construct.isConstruct(profile)) {
        return [];
      }
      const stack = Stack.of(consumer);
      return (grantsByProfile.get(profile) ?? [])
        .filter(({ grant, onAlertResources }) => Stack.of(grant) === stack && !onAlertResources)
        .map(({ grant }) => grant);
    },
  });
  return dependable;
}
