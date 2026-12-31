import type { Construct, IConstruct, IDependable } from 'constructs';
import { DependencyGroup } from 'constructs';
import type { AccessGrantCommonOptions } from './access-grant';
import { AccessGrant } from './access-grant';
import { AccessGrantPrincipal } from './access-grant-principal';
import type { AccessProfileReference, IAccessProfileRef, ISpaceRef } from './cloudwatch.generated';
import { CfnAccessProfile } from './cloudwatch.generated';
import { spaceIdFromRef } from './private/omni-ids';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni access profile.
 */
export interface IAccessProfile extends cdk.IResource, IAccessProfileRef {
  /**
   * The ARN of the access profile.
   *
   * @attribute
   */
  readonly accessProfileArn: string;

  /**
   * The ID of the access profile.
   *
   * @attribute
   */
  readonly accessProfileId: string;

  /**
   * Who manages the access profile: `CUSTOMER_MANAGED` for a profile defined in a template,
   * `SERVICE_MANAGED` for one the service created.
   *
   * Throws for a referenced access profile.
   *
   * @attribute
   */
  readonly accessProfileType: string;

  /**
   * Whether the identity that CloudFormation reads the access profile with can assume it:
   * `ALLOWED` or `DENIED`.
   *
   * Throws for a referenced access profile.
   *
   * @attribute
   */
  readonly accessProfileAssumeStatus: string;

  /**
   * The time the access profile was created.
   *
   * Throws for a referenced access profile.
   *
   * @attribute
   */
  readonly accessProfileCreatedAt: string;

  /**
   * The time the access profile was last updated.
   *
   * Throws for a referenced access profile.
   *
   * @attribute
   */
  readonly accessProfileUpdatedAt: string;

  /**
   * The space that the access profile belongs to.
   */
  readonly space: ISpaceRef;

  /**
   * Give this access profile a permission in its space.
   *
   * Defines an `AccessGrant` whose principal is this profile, as a child of this construct.
   *
   * @param id - The construct ID of the access grant
   * @param options - The access grant options
   */
  addAccessGrant(id: string, options: AccessProfileGrantOptions): AccessGrant;
}

/**
 * Properties for a CloudWatch Omni access profile.
 */
export interface AccessProfileProps {
  /**
   * The space that the access profile belongs to.
   *
   * Create-only. A change to it replaces the profile.
   */
  readonly space: ISpaceRef;

  /**
   * The name of the access profile, 1 to 256 letters, digits, spaces and the characters `_.:/=+@-`.
   *
   * Updatable in place.
   */
  readonly accessProfileName: string;

  /**
   * A description of the access profile, up to 1,024 characters.
   *
   * Updatable in place. Removing it leaves the previous description on the profile.
   *
   * @default - no description
   */
  readonly description?: string;

  /**
   * Up to 50 tags for the access profile. Updatable in place.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Attributes for referencing an existing access profile.
 */
export interface AccessProfileAttributes {
  /**
   * The space that the access profile belongs to.
   */
  readonly space: ISpaceRef;

  /**
   * The ID of the access profile.
   */
  readonly accessProfileId: string;
}

/**
 * Options for an access grant whose principal is an access profile, for `IAccessProfile.addAccessGrant()`.
 *
 * The same as `AccessGrantOptions` without `principal`, which is the profile. The service rejects
 * `AccessGrantPermission.SPACE_ADMIN` for an access profile.
 */
export interface AccessProfileGrantOptions extends AccessGrantCommonOptions {}

const IS_ACCESS_PROFILE = Symbol.for('@aws-cdk/aws-cloudwatch.AccessProfile');

/**
 * The implementation of `IAccessProfile` shared by a profile defined in the app and a referenced profile.
 */
abstract class AccessProfileBase extends cdk.Resource implements IAccessProfile {
  /**
   * Whether `x` is an `AccessProfile`, or a profile referenced with `AccessProfile.fromAccessProfileAttributes()`.
   *
   * @param x - the object to check
   */
  public static isAccessProfile(x: any): x is AccessProfileBase {
    return x !== null && typeof x === 'object' && IS_ACCESS_PROFILE in x;
  }

  public abstract readonly accessProfileArn: string;
  public abstract readonly accessProfileId: string;
  public abstract readonly accessProfileType: string;
  public abstract readonly accessProfileAssumeStatus: string;
  public abstract readonly accessProfileCreatedAt: string;
  public abstract readonly accessProfileUpdatedAt: string;
  public abstract readonly space: ISpaceRef;
  public abstract readonly accessProfileRef: AccessProfileReference;

  private readonly alertGrants = new DependencyGroup();

  constructor(scope: Construct, id: string, props: cdk.ResourceProps = {}) {
    super(scope, id, props);
    Object.defineProperty(this, IS_ACCESS_PROFILE, { value: true });
  }

  @MethodMetadata()
  public addAccessGrant(id: string, options: AccessProfileGrantOptions): AccessGrant {
    return new AccessGrant(this, id, {
      ...options,
      space: this.space,
      principal: AccessGrantPrincipal.accessProfile(this),
    });
  }

  /**
   * Adds an access grant that alerts on this profile are created after.
   *
   * @internal
   */
  public _registerAlertGrant(grant: IConstruct): void {
    this.alertGrants.add(grant);
  }

  /**
   * The access grants that alerts on this profile are created after.
   *
   * @internal
   */
  public get _alertGrants(): IDependable {
    return this.alertGrants;
  }
}

/**
 * A CloudWatch Omni access profile: an identity in a space that alerts run as.
 *
 * An access profile has no access of its own. Access grants whose principal is the profile decide
 * what it can read, and grants with `AccessGrantPermission.assumeAccessProfile()` decide who can
 * run as it.
 *
 * The name, description and tags update in place, but CloudFormation also replaces every access
 * grant in the stack that refers to the profile, because each grant's properties are create-only.
 * A replaced grant is deleted before its replacement is created, so the access it gives stops
 * until the new grant exists.
 *
 * @resource AWS::CloudWatch::AccessProfile
 */
@propertyInjectable
export class AccessProfile extends AccessProfileBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.AccessProfile';

  /**
   * Reference an existing access profile by its space and ID.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param attrs - The attributes of the access profile
   */
  public static fromAccessProfileAttributes(scope: Construct, id: string, attrs: AccessProfileAttributes): IAccessProfile {
    const spaceEnv = attrs.space.env;
    const accessProfileArn = cdk.Arn.format({
      service: 'cloudwatch',
      account: spaceEnv.account,
      region: spaceEnv.region,
      resource: 'access-profile',
      resourceName: attrs.accessProfileId,
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    }, cdk.Stack.of(scope));
    class Import extends AccessProfileBase {
      public readonly accessProfileArn = accessProfileArn;
      public readonly accessProfileId = attrs.accessProfileId;
      public readonly space = attrs.space;
      public readonly accessProfileRef = {
        spaceId: spaceIdFromRef(attrs.space),
        profileId: attrs.accessProfileId,
        accessProfileArn,
      };

      public get accessProfileType(): string {
        return unknownAttribute(this, 'accessProfileType');
      }

      public get accessProfileAssumeStatus(): string {
        return unknownAttribute(this, 'accessProfileAssumeStatus');
      }

      public get accessProfileCreatedAt(): string {
        return unknownAttribute(this, 'accessProfileCreatedAt');
      }

      public get accessProfileUpdatedAt(): string {
        return unknownAttribute(this, 'accessProfileUpdatedAt');
      }
    }
    return new Import(scope, id, { account: spaceEnv.account, region: spaceEnv.region });
  }

  /**
   * The ARN of the access profile.
   *
   * @attribute
   */
  public readonly accessProfileArn: string;

  /**
   * The ID of the access profile.
   *
   * @attribute
   */
  public readonly accessProfileId: string;

  /**
   * Who manages the access profile, `CUSTOMER_MANAGED` for a profile defined in a template.
   *
   * @attribute
   */
  public readonly accessProfileType: string;

  /**
   * Whether the identity that CloudFormation reads the access profile with can assume it:
   * `ALLOWED` or `DENIED`.
   *
   * @attribute
   */
  public readonly accessProfileAssumeStatus: string;

  /**
   * The time the access profile was created.
   *
   * @attribute
   */
  public readonly accessProfileCreatedAt: string;

  /**
   * The time the access profile was last updated.
   *
   * @attribute
   */
  public readonly accessProfileUpdatedAt: string;

  /**
   * The space that the access profile belongs to.
   */
  public readonly space: ISpaceRef;

  private readonly spaceId: string;
  private readonly resource: CfnAccessProfile;

  constructor(scope: Construct, id: string, props: AccessProfileProps) {
    super(scope, id, { physicalName: props.accessProfileName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.space = props.space;
    this.spaceId = spaceIdFromRef(props.space);
    this.resource = new CfnAccessProfile(this, 'Resource', {
      spaceId: this.spaceId,
      name: props.accessProfileName,
      description: props.description,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });

    this.accessProfileArn = this.resource.attrArn;
    this.accessProfileId = this.resource.attrProfileId;
    this.accessProfileType = this.resource.attrProfileType;
    this.accessProfileAssumeStatus = this.resource.attrAssumeStatus;
    this.accessProfileCreatedAt = this.resource.attrCreatedAt;
    this.accessProfileUpdatedAt = this.resource.attrUpdatedAt;
  }

  public get accessProfileRef(): AccessProfileReference {
    return {
      spaceId: this.spaceId,
      profileId: this.accessProfileId,
      accessProfileArn: this.accessProfileArn,
    };
  }
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`AccessProfileAttributeUnknown`,
    `${attribute} is not known for a referenced access profile`, scope);
}
