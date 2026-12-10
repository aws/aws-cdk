import type { ScopedAction } from './access-grant-scoped-action';
import { ScopedResourceType } from './access-grant-scoped-action';
import type { IAccessProfileRef } from './cloudwatch.generated';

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
   * @param scopedActions 1 to 20 scoped actions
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
   * @param profile the access profile
   */
  public static assumeAccessProfile(profile: IAccessProfileRef): AccessGrantPermission {
    return AccessGrantPermission.custom([{
      actions: ['cloudwatch:AssumeAccessProfile'],
      resources: [{
        resourceType: ScopedResourceType.ACCESS_PROFILE,
        resourceArns: [profile.accessProfileRef.accessProfileArn],
      }],
    }]);
  }

  private constructor(
    /**
     * The CloudFormation `Permission` value.
     */
    public readonly permission: string,
    /**
     * The scoped actions that the CloudFormation `ScopedActions` value is rendered from.
     */
    public readonly scopedActions?: ScopedAction[],
  ) {}

  /**
   * A permission at the same level with the given scoped actions added.
   *
   * On a built-in level, each scoped action narrows only the actions it names, and each action must
   * belong to the level; the principal keeps every other action of the level. To allow only the
   * listed actions, use `AccessGrantPermission.custom()`. On a custom permission, they add actions.
   *
   * @param scopedActions the scoped actions to add; a grant has at most 20 in total
   */
  public withScopedActions(scopedActions: ScopedAction[]): AccessGrantPermission {
    return new AccessGrantPermission(this.permission, [...(this.scopedActions ?? []), ...scopedActions]);
  }
}
