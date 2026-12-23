import type { ScopedAction } from './access-grant-scoped-action';
import { ScopedResourceType } from './access-grant-scoped-action';
import type { IAccessProfileRef } from './cloudwatch.generated';
import { UnscopedValidationError } from '../../core';
import { lit } from '../../core/lib/helpers-internal';

/**
 * What a principal can do in a CloudWatch Omni space. Renders an access grant's `Permission` and `ScopedActions`.
 */
export class AccessGrantPermission {
  /**
   * Viewer: read-only access to the whole space, including queries and the Omni agent.
   */
  public static readonly READ = new AccessGrantPermission('READ');

  /**
   * Editor: everything a Viewer can do, plus creating, changing and deleting resources other than
   * integrations, and managing datasets.
   */
  public static readonly READ_WRITE_DELETE = new AccessGrantPermission('READ_WRITE_DELETE');

  /**
   * Space Admin: full access, including managing members and their permissions, and connecting,
   * changing and removing integrations.
   */
  public static readonly SPACE_ADMIN = new AccessGrantPermission('SPACE_ADMIN');

  /**
   * Exactly the given actions, and nothing else.
   *
   * @param scopedActions - 1 to 20 scoped actions
   */
  public static custom(scopedActions: ScopedAction[]): AccessGrantPermission {
    return new AccessGrantPermission('CUSTOM', scopedActions);
  }

  /**
   * Lets the principal run as the given access profile.
   *
   * Renders `CUSTOM` with the action `cloudwatch:AssumeAccessProfile` on resource type
   * `AccessProfile`, limited to the profile's ARN. The only permission that
   * `AccessGrantPrincipal.allAlerts()` accepts.
   *
   * @param profile - the access profile
   */
  public static assumeAccessProfile(profile: IAccessProfileRef): AccessGrantPermission {
    return new AccessGrantPermission('CUSTOM', [{
      actions: ['cloudwatch:AssumeAccessProfile'],
      resources: [{
        resourceType: ScopedResourceType.ACCESS_PROFILE,
        resourceArns: [profile.accessProfileRef.accessProfileArn],
      }],
    }], profile);
  }

  /**
   * The access profile that the permission lets the principal run as.
   *
   * @internal
   */
  public readonly _accessProfile?: IAccessProfileRef;

  private constructor(
    /**
     * The CloudFormation `Permission` value.
     */
    public readonly permission: string,
    /**
     * The scoped actions that the CloudFormation `ScopedActions` value is rendered from.
     */
    public readonly scopedActions?: ScopedAction[],
    accessProfile?: IAccessProfileRef,
  ) {
    this._accessProfile = accessProfile;
  }

  /**
   * The same built-in level, with the given actions limited to resources or context conditions.
   *
   * Each scoped action narrows only the actions it names, and each action must belong to the
   * level; the principal keeps every other action of the level. To allow only the listed actions,
   * use `AccessGrantPermission.custom()` instead.
   *
   * @param scopedActions - the action scopes to add; a grant has at most 20 in total
   */
  public withActionScopes(scopedActions: ScopedAction[]): AccessGrantPermission {
    if (this.permission === 'CUSTOM') {
      throw new UnscopedValidationError(
        lit`ActionScopesOnCustomPermission`,
        'withActionScopes() narrows a built-in level (READ, READ_WRITE_DELETE or SPACE_ADMIN); list the scoped actions of a custom permission in AccessGrantPermission.custom() instead',
      );
    }
    return new AccessGrantPermission(this.permission, [...(this.scopedActions ?? []), ...scopedActions]);
  }
}
