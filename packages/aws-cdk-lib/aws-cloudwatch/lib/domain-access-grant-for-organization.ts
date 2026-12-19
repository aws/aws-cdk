import type { Construct, IConstruct } from 'constructs';
import type { IdentityCenterUserPrincipalOptions } from './access-grant-principal';
import type {
  DomainAccessGrantForOrganizationReference, IDomainAccessGrantForOrganizationRef, IDomainForOrganizationRef,
} from './cloudwatch.generated';
import { CfnDomainAccessGrantForOrganization } from './cloudwatch.generated';
import { domainForOrganizationIdFromRef } from './private/omni-ids';
import { renderOmniPrincipal } from './private/omni-principal';
import type * as iam from '../../aws-iam';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * Who receives administrative access to a CloudWatch Omni organization domain through an organization access grant.
 */
export class DomainAccessGrantForOrganizationPrincipal {
  /**
   * An IAM role in the management account or a delegated administrator account. Sends the role ARN.
   *
   * @param role - the role
   */
  public static iamRole(role: iam.IRoleRef): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal('IAM_ROLE', role.roleRef.roleArn, undefined, role);
  }

  /**
   * An IAM user in the management account or a delegated administrator account. Sends the user ARN.
   *
   * @param user - the user
   */
  public static iamUser(user: iam.IUserRef): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal('IAM_USER', user.userRef.userArn, undefined, user);
  }

  /**
   * The root of the account that the grant is deployed in, which is the management account. Sends the root ARN.
   */
  public static accountRoot(): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal('IAM_ROOT', `arn:${cdk.Aws.PARTITION}:iam::${cdk.Aws.ACCOUNT_ID}:root`);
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
  public static identityCenterUser(options: IdentityCenterUserPrincipalOptions): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal('IDC_USER', options.userId, options.attributes);
  }

  /**
   * An IAM Identity Center group, by its Identity Store group ID.
   *
   * @param groupId - the Identity Store ID of the group, a UUID
   */
  public static identityCenterGroup(groupId: string): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal('IDC_GROUP', groupId);
  }

  /**
   * A principal type without a dedicated factory, for types the service adds later.
   *
   * @param principalType - the CloudFormation `PrincipalType` value
   * @param principalId - the CloudFormation `PrincipalId` value
   */
  public static of(principalType: string, principalId: string): DomainAccessGrantForOrganizationPrincipal {
    return new DomainAccessGrantForOrganizationPrincipal(principalType, principalId);
  }

  /**
   * The construct that the principal ID comes from. The grant depends on it, because the service
   * resolves the principal when it creates the grant.
   *
   * @internal
   */
  public readonly _dependable?: IConstruct;

  private constructor(
    /**
     * The CloudFormation `PrincipalType` value.
     */
    public readonly principalType: string,
    /**
     * The CloudFormation `PrincipalId` value.
     *
     * Undefined for an Identity Center user selected by attributes only.
     */
    public readonly principalId?: string,
    /**
     * The attributes that the CloudFormation `PrincipalAttributes` value is rendered from.
     *
     * Only set for an Identity Center user.
     */
    public readonly principalAttributes?: { [key: string]: string },
    dependable?: IConstruct,
  ) {
    this._dependable = dependable;
  }
}

/**
 * A CloudWatch Omni organization access grant.
 */
export interface IDomainAccessGrantForOrganization extends cdk.IResource, IDomainAccessGrantForOrganizationRef {
  /**
   * The ARN of the organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationArn: string;

  /**
   * The ID of the organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationId: string;

  /**
   * Who manages the organization access grant: `CUSTOMER_MANAGED` for a grant defined in a template,
   * `SERVICE_MANAGED` for one the service created.
   *
   * Throws for a referenced organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationType: string;

  /**
   * The principal that created the organization access grant.
   *
   * Throws for a referenced organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationCreatedBy: string;

  /**
   * The time the organization access grant was created.
   *
   * Throws for a referenced organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationCreatedAt: string;

  /**
   * The time the organization access grant was last updated.
   *
   * Throws for a referenced organization access grant.
   *
   * @attribute
   */
  readonly domainAccessGrantForOrganizationUpdatedAt: string;
}

/**
 * The properties of a CloudWatch Omni organization access grant other than its domain, for
 * `DomainForOrganization.addAccessGrant()`.
 */
export interface DomainAccessGrantForOrganizationOptions {
  /**
   * Who receives administrative access to the organization domain.
   *
   * Create-only. A change to it replaces the grant.
   */
  readonly principal: DomainAccessGrantForOrganizationPrincipal;

  /**
   * The name of the organization access grant, 1 to 64 letters, digits, `_` and `-`.
   *
   * Create-only. A change to it replaces the grant.
   *
   * @default - a name generated from the construct path
   */
  readonly accessGrantName?: string;

  /**
   * Up to 50 tags for the organization access grant.
   *
   * Create-only. A change to them, including one made with `Tags.of()`, replaces the grant.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Properties for a CloudWatch Omni organization access grant.
 */
export interface DomainAccessGrantForOrganizationProps extends DomainAccessGrantForOrganizationOptions {
  /**
   * The organization domain that the grant gives administrative access to.
   *
   * Create-only. A change to it replaces the grant.
   */
  readonly domain: IDomainForOrganizationRef;
}

/**
 * A CloudWatch Omni organization access grant: administrative access to an organization domain for one principal.
 *
 * An organization access grant always confers the `ADMIN` permission. Every property is create-only, and the
 * resource type's replacement strategy is `delete_then_create`, so any change replaces the grant: CloudFormation
 * deletes the old grant before it creates the new one.
 *
 * @resource AWS::CloudWatch::DomainAccessGrantForOrganization
 */
@propertyInjectable
export class DomainAccessGrantForOrganization extends cdk.Resource implements IDomainAccessGrantForOrganization {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.DomainAccessGrantForOrganization';

  /**
   * Reference an existing organization access grant by its ARN.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param domainAccessGrantForOrganizationArn - The ARN of the organization access grant
   */
  public static fromDomainAccessGrantForOrganizationArn(
    scope: Construct, id: string, domainAccessGrantForOrganizationArn: string): IDomainAccessGrantForOrganization {
    const grantId = parseGrantId(scope, domainAccessGrantForOrganizationArn);
    class Import extends cdk.Resource implements IDomainAccessGrantForOrganization {
      public readonly domainAccessGrantForOrganizationArn = domainAccessGrantForOrganizationArn;
      public readonly domainAccessGrantForOrganizationId = grantId;
      public readonly domainAccessGrantForOrganizationRef = { domainAccessGrantForOrganizationArn };

      public get domainAccessGrantForOrganizationType(): string {
        return unknownAttribute(this, 'domainAccessGrantForOrganizationType');
      }

      public get domainAccessGrantForOrganizationCreatedBy(): string {
        return unknownAttribute(this, 'domainAccessGrantForOrganizationCreatedBy');
      }

      public get domainAccessGrantForOrganizationCreatedAt(): string {
        return unknownAttribute(this, 'domainAccessGrantForOrganizationCreatedAt');
      }

      public get domainAccessGrantForOrganizationUpdatedAt(): string {
        return unknownAttribute(this, 'domainAccessGrantForOrganizationUpdatedAt');
      }
    }
    return new Import(scope, id, { environmentFromArn: domainAccessGrantForOrganizationArn });
  }

  /**
   * The ARN of the organization access grant.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationArn: string;

  /**
   * The ID of the organization access grant.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationId: string;

  /**
   * Who manages the organization access grant, `CUSTOMER_MANAGED` for a grant defined in a template.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationType: string;

  /**
   * The principal that created the organization access grant.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationCreatedBy: string;

  /**
   * The time the organization access grant was created.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationCreatedAt: string;

  /**
   * The time the organization access grant was last updated.
   *
   * @attribute
   */
  public readonly domainAccessGrantForOrganizationUpdatedAt: string;

  /**
   * The organization domain that the grant gives administrative access to.
   */
  public readonly domain: IDomainForOrganizationRef;

  /**
   * Who receives administrative access.
   */
  public readonly principal: DomainAccessGrantForOrganizationPrincipal;

  private readonly resource: CfnDomainAccessGrantForOrganization;

  constructor(scope: Construct, id: string, props: DomainAccessGrantForOrganizationProps) {
    super(scope, id, { physicalName: props.accessGrantName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.domain = props.domain;
    this.principal = props.principal;

    const principal = props.principal;
    this.resource = new CfnDomainAccessGrantForOrganization(this, 'Resource', {
      domainId: domainForOrganizationIdFromRef(props.domain),
      name: props.accessGrantName ?? cdk.Names.uniqueResourceName(this, {
        maxLength: 64,
        separator: '-',
        allowedSpecialCharacters: '_-',
      }),
      principal: renderOmniPrincipal(principal.principalType, principal.principalId, principal.principalAttributes),
      permission: 'ADMIN',
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });
    if (principal._dependable) {
      this.resource.node.addDependency(principal._dependable);
    }

    this.domainAccessGrantForOrganizationArn = this.resource.attrArn;
    this.domainAccessGrantForOrganizationId = this.resource.attrGrantId;
    this.domainAccessGrantForOrganizationType = this.resource.attrGrantType;
    this.domainAccessGrantForOrganizationCreatedBy = this.resource.attrCreatedBy;
    this.domainAccessGrantForOrganizationCreatedAt = this.resource.attrCreatedAt;
    this.domainAccessGrantForOrganizationUpdatedAt = this.resource.attrUpdatedAt;
  }

  public get domainAccessGrantForOrganizationRef(): DomainAccessGrantForOrganizationReference {
    return { domainAccessGrantForOrganizationArn: this.domainAccessGrantForOrganizationArn };
  }
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`DomainAccessGrantForOrganizationAttributeUnknown`,
    `${attribute} is not known for a referenced organization access grant`, scope);
}

function parseGrantId(scope: Construct, grantArn: string): string {
  const arn = cdk.Arn.split(grantArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
  if (cdk.Token.isUnresolved(grantArn)) {
    return arn.resourceName!;
  }
  if (arn.service !== 'cloudwatch' || arn.resource !== 'organization-access-grant' || !arn.resourceName) {
    throw new cdk.ValidationError(
      lit`InvalidDomainAccessGrantForOrganizationArn`,
      `expected an organization access grant ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:organization-access-grant/<grant-id>", got ${JSON.stringify(grantArn)}`,
      scope,
    );
  }
  return arn.resourceName;
}
