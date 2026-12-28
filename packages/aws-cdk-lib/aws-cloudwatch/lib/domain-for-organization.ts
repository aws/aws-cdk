import type { Construct } from 'constructs';
import type { DomainForOrganizationReference, IDomainForOrganizationRef } from './cloudwatch.generated';
import { CfnDomainForOrganization } from './cloudwatch.generated';
import type { DomainAccessGrantForOrganizationOptions } from './domain-access-grant-for-organization';
import { DomainAccessGrantForOrganization } from './domain-access-grant-for-organization';
import type { IdentityCenterInstance, IdentityProvider } from './identity-provider';
import { validateIdentityCenterConfiguration } from './private/omni-identity';
import * as iam from '../../aws-iam';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni organization domain.
 */
export interface IDomainForOrganization extends cdk.IResource, IDomainForOrganizationRef {
  /**
   * The ID of the organization domain, for example `d-abc456`.
   *
   * @attribute
   */
  readonly domainForOrganizationId: string;

  /**
   * The ARN of the organization domain.
   *
   * Throws for an organization domain referenced by ID alone, whose ARN is not known.
   *
   * @attribute
   */
  readonly domainForOrganizationArn: string;

  /**
   * The URL of the organization domain, based on its ID, for example `https://d-abc456.cloudwatch-omni.global.app.aws`.
   *
   * Undefined for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationEndpointUrl?: string;

  /**
   * The URLs of the organization domain based on its name.
   *
   * Throws for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationCustomEndpointUrls: string[];

  /**
   * The ID of the organization that owns the organization domain.
   *
   * Throws for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationOrganizationId: string;

  /**
   * The ID of the management account that owns the organization domain.
   *
   * Throws for an organization domain referenced by ID alone.
   *
   * @attribute
   */
  readonly domainForOrganizationOwnerAccountId: string;

  /**
   * The Region the organization domain was created in.
   *
   * Throws for an organization domain referenced by ID alone.
   *
   * @attribute
   */
  readonly domainForOrganizationRegion: string;

  /**
   * The ARN of the IAM Identity Center application of the organization domain.
   *
   * Only an organization domain that uses `IdentityProvider.IDC` has one. Throws for a referenced
   * organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationIdentityCenterApplicationArn: string;

  /**
   * The status of the organization domain, for example `ACTIVE`.
   *
   * Throws for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationStatus: string;

  /**
   * The time the organization domain was created.
   *
   * Throws for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationCreatedAt: string;

  /**
   * The time the organization domain was last updated.
   *
   * Throws for a referenced organization domain.
   *
   * @attribute
   */
  readonly domainForOrganizationUpdatedAt: string;

  /**
   * The role that CloudWatch Omni assumes to manage the organization domain.
   *
   * Undefined for a referenced organization domain.
   */
  readonly domainAccessRole?: iam.IRole;

  /**
   * Gives a principal administrative access to this organization domain, with an organization access grant
   * defined as a child of the domain.
   *
   * @param id - The construct ID of the organization access grant
   * @param options - The principal and other properties of the organization access grant
   */
  addAccessGrant(id: string, options: DomainAccessGrantForOrganizationOptions): DomainAccessGrantForOrganization;
}

/**
 * Properties for a CloudWatch Omni organization domain.
 */
export interface DomainForOrganizationProps {
  /**
   * The name of the organization domain, 3 to 63 lowercase letters, digits and single hyphens.
   *
   * The name must be unique across all CloudWatch domains. Names that start with `aws-`, `amazon-`,
   * `cloudwatch-` or `omni-` are reserved.
   *
   * Users can also reach the domain at `https://<domain-name>.cloudwatch-omni.global.app.aws`.
   * Updatable in place.
   */
  readonly domainName: string;

  /**
   * How users sign in to the organization domain. One or two providers.
   *
   * A list that includes `IdentityProvider.IDC` requires `identityCenterInstance`.
   */
  readonly identityProviders: IdentityProvider[];

  /**
   * The IAM Identity Center instance users sign in through.
   *
   * Required when `identityProviders` includes `IdentityProvider.IDC`. Without `IdentityProvider.IDC`, users
   * cannot sign in through the instance, and synthesis adds a warning.
   *
   * @default - no Identity Center instance
   */
  readonly identityCenterInstance?: IdentityCenterInstance;

  /**
   * The role that CloudWatch Omni assumes to manage the organization domain.
   *
   * Create-only. A change to it, including between the default role and a supplied one, fails the
   * deployment, because the replacement domain is created before the old one is deleted and an
   * organization has at most one organization domain.
   *
   * @default - a role that trusts `cloudwatch.amazonaws.com` for this account's organization domains,
   * with the AWS managed policy `CloudWatchOmniDomainAccessPolicy`. The role has the removal policy
   * of the organization domain.
   */
  readonly domainAccessRole?: iam.IRoleRef;

  /**
   * What happens to the organization domain when it is removed from the stack or replaced.
   *
   * @default RemovalPolicy.RETAIN
   */
  readonly removalPolicy?: cdk.RemovalPolicy;

  /**
   * Tags for the organization domain. Updatable in place.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * The implementation of `IDomainForOrganization` shared by an organization domain defined in the app and a
 * referenced one.
 */
abstract class DomainForOrganizationBase extends cdk.Resource implements IDomainForOrganization {
  public abstract readonly domainForOrganizationId: string;
  public abstract readonly domainForOrganizationArn: string;
  public abstract readonly domainForOrganizationEndpointUrl?: string;
  public abstract readonly domainForOrganizationCustomEndpointUrls: string[];
  public abstract readonly domainForOrganizationOrganizationId: string;
  public abstract readonly domainForOrganizationOwnerAccountId: string;
  public abstract readonly domainForOrganizationRegion: string;
  public abstract readonly domainForOrganizationIdentityCenterApplicationArn: string;
  public abstract readonly domainForOrganizationStatus: string;
  public abstract readonly domainForOrganizationCreatedAt: string;
  public abstract readonly domainForOrganizationUpdatedAt: string;
  public abstract readonly domainAccessRole?: iam.IRole;

  public get domainForOrganizationRef(): DomainForOrganizationReference {
    return { domainForOrganizationArn: this.domainForOrganizationArn };
  }

  @MethodMetadata()
  public addAccessGrant(id: string, options: DomainAccessGrantForOrganizationOptions): DomainAccessGrantForOrganization {
    return new DomainAccessGrantForOrganization(this, id, { ...options, domain: this });
  }
}

/**
 * A referenced organization domain, whose ARN, Region and owner account are known only when it is
 * referenced by ARN.
 */
@propertyInjectable
class ImportedDomainForOrganization extends DomainForOrganizationBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.ImportedDomainForOrganization';
  public readonly domainForOrganizationEndpointUrl = undefined;
  public readonly domainAccessRole = undefined;
  private readonly arn?: cdk.ArnComponents;

  constructor(
    scope: Construct,
    id: string,
    public readonly domainForOrganizationId: string,
    private readonly knownArn?: string,
  ) {
    super(scope, id, knownArn ? { environmentFromArn: knownArn } : {});
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, domainForOrganizationId);
    this.arn = knownArn ? cdk.Arn.split(knownArn, cdk.ArnFormat.SLASH_RESOURCE_NAME) : undefined;
  }

  public get domainForOrganizationArn(): string {
    if (this.knownArn === undefined) {
      throw new cdk.ValidationError(
        lit`DomainForOrganizationArnUnknown`,
        `the ARN of organization domain ${JSON.stringify(this.domainForOrganizationId)} is not known; reference it with DomainForOrganization.fromDomainForOrganizationArn() instead`,
        this,
      );
    }
    return this.knownArn;
  }

  public get domainForOrganizationOwnerAccountId(): string {
    return this.arn?.account ?? unknownForIdReference(this, 'domainForOrganizationOwnerAccountId');
  }

  public get domainForOrganizationRegion(): string {
    return this.arn?.region ?? unknownForIdReference(this, 'domainForOrganizationRegion');
  }

  public get domainForOrganizationCustomEndpointUrls(): string[] {
    return unknownAttribute(this, 'domainForOrganizationCustomEndpointUrls');
  }

  public get domainForOrganizationOrganizationId(): string {
    return unknownAttribute(this, 'domainForOrganizationOrganizationId');
  }

  public get domainForOrganizationIdentityCenterApplicationArn(): string {
    return unknownAttribute(this, 'domainForOrganizationIdentityCenterApplicationArn');
  }

  public get domainForOrganizationStatus(): string {
    return unknownAttribute(this, 'domainForOrganizationStatus');
  }

  public get domainForOrganizationCreatedAt(): string {
    return unknownAttribute(this, 'domainForOrganizationCreatedAt');
  }

  public get domainForOrganizationUpdatedAt(): string {
    return unknownAttribute(this, 'domainForOrganizationUpdatedAt');
  }
}

/**
 * A CloudWatch Omni organization domain.
 *
 * An organization domain configures how users sign in for a whole organization in AWS Organizations,
 * and the spaces of the member accounts belong to it. An organization has at most one organization
 * domain, and it is created, updated and deleted from the organization's management account.
 *
 * @resource AWS::CloudWatch::DomainForOrganization
 */
@propertyInjectable
export class DomainForOrganization extends DomainForOrganizationBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.DomainForOrganization';

  /**
   * Reference an existing organization domain by its ID.
   *
   * The ARN of an organization domain referenced this way is not known, so `domainForOrganizationArn` throws.
   * Use `fromDomainForOrganizationArn` when the ARN is needed.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param domainForOrganizationId - The ID of the organization domain, for example `d-abc456`
   */
  public static fromDomainForOrganizationId(scope: Construct, id: string, domainForOrganizationId: string): IDomainForOrganization {
    return new ImportedDomainForOrganization(scope, id, domainForOrganizationId);
  }

  /**
   * Reference an existing organization domain by its ARN.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param domainForOrganizationArn - The ARN of the organization domain
   */
  public static fromDomainForOrganizationArn(scope: Construct, id: string, domainForOrganizationArn: string): IDomainForOrganization {
    const domainForOrganizationId = parseDomainForOrganizationId(scope, domainForOrganizationArn);
    return new ImportedDomainForOrganization(scope, id, domainForOrganizationId, domainForOrganizationArn);
  }

  /**
   * The ID of the organization domain.
   *
   * @attribute
   */
  public readonly domainForOrganizationId: string;

  /**
   * The ARN of the organization domain.
   *
   * @attribute
   */
  public readonly domainForOrganizationArn: string;

  /**
   * The URL of the organization domain, based on its ID, for example `https://d-abc456.cloudwatch-omni.global.app.aws`.
   *
   * Always set on an organization domain defined in the app.
   *
   * @attribute
   */
  public readonly domainForOrganizationEndpointUrl?: string;

  /**
   * The URLs of the organization domain based on its name.
   *
   * @attribute
   */
  public readonly domainForOrganizationCustomEndpointUrls: string[];

  /**
   * The ID of the organization that owns the organization domain.
   *
   * @attribute
   */
  public readonly domainForOrganizationOrganizationId: string;

  /**
   * The ID of the management account that owns the organization domain.
   *
   * @attribute
   */
  public readonly domainForOrganizationOwnerAccountId: string;

  /**
   * The Region the organization domain was created in.
   *
   * @attribute
   */
  public readonly domainForOrganizationRegion: string;

  /**
   * The ARN of the IAM Identity Center application of the organization domain.
   *
   * Only an organization domain that uses `IdentityProvider.IDC` has one.
   *
   * @attribute
   */
  public readonly domainForOrganizationIdentityCenterApplicationArn: string;

  /**
   * The status of the organization domain, for example `ACTIVE`.
   *
   * @attribute
   */
  public readonly domainForOrganizationStatus: string;

  /**
   * The time the organization domain was created.
   *
   * @attribute
   */
  public readonly domainForOrganizationCreatedAt: string;

  /**
   * The time the organization domain was last updated.
   *
   * @attribute
   */
  public readonly domainForOrganizationUpdatedAt: string;

  /**
   * The role that CloudWatch Omni assumes to manage the organization domain: the default role, or the
   * `domainAccessRole` prop.
   *
   * Always set on an organization domain defined in the app. A supplied role that is not an `iam.Role` of
   * this app is exposed as an immutable `iam.Role.fromRoleArn()` reference.
   */
  public readonly domainAccessRole?: iam.IRole;

  private readonly resource: CfnDomainForOrganization;

  constructor(scope: Construct, id: string, props: DomainForOrganizationProps) {
    super(scope, id, { physicalName: props.domainName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    validateIdentityCenterConfiguration(this, props.identityProviders, props.identityCenterInstance);

    const removalPolicy = props.removalPolicy ?? cdk.RemovalPolicy.RETAIN;
    const domainAccessRole: iam.IRoleRef = props.domainAccessRole ?? this.createDomainAccessRole(removalPolicy);
    this.domainAccessRole = iam.Role.isRole(domainAccessRole)
      ? domainAccessRole
      : iam.Role.fromRoleArn(this, 'DomainAccessRole', domainAccessRole.roleRef.roleArn, { mutable: false });

    this.resource = new CfnDomainForOrganization(this, 'Resource', {
      name: props.domainName,
      identityProviders: props.identityProviders.map((provider) => provider.value),
      identityProviderConfiguration: props.identityCenterInstance
        ? { identityCenterConfiguration: { identityCenterInstanceArn: props.identityCenterInstance.instanceArn } }
        : undefined,
      domainAccessRoleArn: domainAccessRole.roleRef.roleArn,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });
    this.resource.applyRemovalPolicy(removalPolicy);

    this.domainForOrganizationId = this.resource.attrDomainId;
    this.domainForOrganizationArn = this.resource.attrArn;
    this.domainForOrganizationEndpointUrl = this.resource.attrDomainEndpointUrl;
    this.domainForOrganizationCustomEndpointUrls = this.resource.attrCustomEndpointUrls;
    this.domainForOrganizationOrganizationId = this.resource.attrOrganizationId;
    this.domainForOrganizationOwnerAccountId = this.resource.attrOwnerAccountId;
    this.domainForOrganizationRegion = this.resource.attrRegion;
    this.domainForOrganizationIdentityCenterApplicationArn = this.resource.attrIdentityCenterApplicationArn;
    this.domainForOrganizationStatus = this.resource.attrStatus;
    this.domainForOrganizationCreatedAt = this.resource.attrCreatedAt;
    this.domainForOrganizationUpdatedAt = this.resource.attrUpdatedAt;
  }

  /**
   * The default domain access role. It gets the removal policy of the organization domain, so a retained domain keeps the role it assumes.
   */
  private createDomainAccessRole(removalPolicy: cdk.RemovalPolicy): iam.Role {
    const role = new iam.Role(this, 'DomainAccessRole', {
      assumedBy: new DomainAccessRolePrincipal(cdk.Stack.of(this)),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchOmniDomainAccessPolicy')],
    });
    role.applyRemovalPolicy(removalPolicy);
    return role;
  }
}

const DOMAIN_ACCESS_ROLE_TRUST_ACTIONS = ['sts:AssumeRole', 'sts:TagSession', 'sts:SetContext'];

/**
 * `cloudwatch.amazonaws.com` acting for an organization domain of the given stack's account, trusted for every
 * action the domain access role needs in one statement.
 */
class DomainAccessRolePrincipal extends iam.PrincipalWithConditions {
  constructor(stack: cdk.Stack) {
    super(new iam.ServicePrincipal('cloudwatch.amazonaws.com'), {
      StringEquals: { 'aws:SourceAccount': stack.account },
      ArnLike: {
        'aws:SourceArn': stack.formatArn({
          service: 'cloudwatch',
          region: '*',
          resource: 'organization-domain',
          resourceName: '*',
          arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
        }),
      },
    });
  }

  public addToAssumeRolePolicy(doc: iam.PolicyDocument): void {
    doc.addStatements(new iam.PolicyStatement({
      actions: DOMAIN_ACCESS_ROLE_TRUST_ACTIONS,
      principals: [this],
    }));
  }
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`DomainForOrganizationAttributeUnknown`,
    `${attribute} is not known for a referenced organization domain`, scope);
}

function unknownForIdReference(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`DomainForOrganizationAttributeUnknown`,
    `${attribute} is not known for an organization domain referenced by ID; reference it with DomainForOrganization.fromDomainForOrganizationArn() instead`, scope);
}

function parseDomainForOrganizationId(scope: Construct, domainForOrganizationArn: string): string {
  const arn = cdk.Arn.split(domainForOrganizationArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
  if (cdk.Token.isUnresolved(domainForOrganizationArn)) {
    return arn.resourceName!;
  }
  if (arn.service !== 'cloudwatch' || arn.resource !== 'organization-domain' || !arn.resourceName) {
    throw new cdk.ValidationError(
      lit`InvalidDomainForOrganizationArn`,
      `expected an organization domain ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:organization-domain/<domain-id>", got ${JSON.stringify(domainForOrganizationArn)}`,
      scope,
    );
  }
  return arn.resourceName;
}
