import type { IConstruct } from 'constructs';
import type { IAccessProfileRef } from './cloudwatch.generated';
import type * as iam from '../../aws-iam';
import * as cdk from '../../core';

/**
 * Options for an IAM Identity Center user principal. Give a user ID, attributes, or both.
 */
export interface IdentityCenterUserPrincipalOptions {
  /**
   * The Identity Store ID of the user, a UUID.
   *
   * @default - the user is selected by attributes only
   */
  readonly userId?: string;

  /**
   * Up to 10 user attributes that a user must all match, for example `{ email: 'jane@example.com' }`.
   *
   * The keys are `userName`, `active`, `userStatus`, `displayName`, `email`, `name.givenName`,
   * `name.familyName`, `enterprise.department`, `enterprise.division`, `enterprise.organization`,
   * `enterprise.costCenter` and `enterprise.employeeNumber`. The value of `active` is `true` or `false`.
   *
   * @default - the user is selected by ID only
   */
  readonly attributes?: { [key: string]: string };
}

/**
 * Who receives access through a CloudWatch Omni access grant.
 */
export class AccessGrantPrincipal {
  /**
   * An IAM role in the space's account. Sends the role ARN.
   *
   * @param role - the role
   */
  public static iamRole(role: iam.IRoleRef): AccessGrantPrincipal {
    return new AccessGrantPrincipal('IAM_ROLE', role.roleRef.roleArn, { dependable: role });
  }

  /**
   * An IAM user in the space's account. Sends the user ARN.
   *
   * @param user - the user
   */
  public static iamUser(user: iam.IUserRef): AccessGrantPrincipal {
    return new AccessGrantPrincipal('IAM_USER', user.userRef.userArn, { dependable: user });
  }

  /**
   * The root of the account that the grant is deployed in, which is the space's account. Sends the root ARN.
   */
  public static accountRoot(): AccessGrantPrincipal {
    return new AccessGrantPrincipal('IAM_ROOT', `arn:${cdk.Aws.PARTITION}:iam::${cdk.Aws.ACCOUNT_ID}:root`);
  }

  /**
   * An IAM Identity Center user, by user ID, by user attributes, or both.
   *
   * With attributes and no user ID, the grant applies to every Identity Center user who matches all
   * the attributes, including users added later. With both, it applies to that user while the user
   * matches the attributes.
   *
   * @param options - the user ID, the attributes, or both
   */
  public static identityCenterUser(options: IdentityCenterUserPrincipalOptions): AccessGrantPrincipal {
    return new AccessGrantPrincipal('IDC_USER', options.userId, { principalAttributes: options.attributes });
  }

  /**
   * An IAM Identity Center group, by its Identity Store group ID.
   *
   * @param groupId - the Identity Store ID of the group, a UUID
   */
  public static identityCenterGroup(groupId: string): AccessGrantPrincipal {
    return new AccessGrantPrincipal('IDC_GROUP', groupId);
  }

  /**
   * An access profile in the same space. Sends the profile ID.
   *
   * An access profile cannot receive `AccessGrantPermission.SPACE_ADMIN`.
   *
   * @param profile - the access profile
   */
  public static accessProfile(profile: IAccessProfileRef): AccessGrantPrincipal {
    return new AccessGrantPrincipal('ACCESS_PROFILE', profile.accessProfileRef.profileId, { accessProfile: profile });
  }

  /**
   * Every alert in the space. Sends `PrincipalType` `ALERT` and `PrincipalId` `ALL`.
   *
   * Accepts only `AccessGrantPermission.assumeAccessProfile()`.
   */
  public static allAlerts(): AccessGrantPrincipal {
    return new AccessGrantPrincipal('ALERT', 'ALL');
  }

  /**
   * Any principal type the service accepts, for principals without a dedicated factory, such as a single
   * alert (`ALERT` with the alert's name).
   *
   * @param principalType - the CloudFormation `PrincipalType` value
   * @param principalId - the CloudFormation `PrincipalId` value
   */
  public static of(principalType: string, principalId: string): AccessGrantPrincipal {
    return new AccessGrantPrincipal(principalType, principalId);
  }

  /**
   * The construct that the principal ID comes from. The grant depends on it, because the service
   * resolves the principal when it creates the grant.
   *
   * @internal
   */
  public readonly _dependable?: IConstruct;

  /**
   * The access profile that the principal is.
   *
   * @internal
   */
  public readonly _accessProfile?: IAccessProfileRef;

  /**
   * The CloudFormation `PrincipalType` value.
   */
  public readonly principalType: string;

  /**
   * The CloudFormation `PrincipalId` value.
   *
   * Undefined for an Identity Center user selected by attributes only.
   */
  public readonly principalId?: string;

  /**
   * The attributes that the CloudFormation `PrincipalAttributes` value is rendered from.
   *
   * Only set for an Identity Center user.
   */
  public readonly principalAttributes?: { [key: string]: string };

  private constructor(principalType: string, principalId?: string, props: PrincipalProps = {}) {
    this.principalType = principalType;
    this.principalId = principalId;
    this.principalAttributes = props.principalAttributes;
    this._dependable = props.dependable;
    this._accessProfile = props.accessProfile;
  }
}

interface PrincipalProps {
  readonly principalAttributes?: { [key: string]: string };
  readonly dependable?: IConstruct;
  readonly accessProfile?: IAccessProfileRef;
}
