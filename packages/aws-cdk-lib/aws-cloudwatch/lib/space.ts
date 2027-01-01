import type { Construct } from 'constructs';
import type { AccessGrantOptions } from './access-grant';
import { AccessGrant } from './access-grant';
import type { AlertOptions } from './alert';
import { Alert } from './alert';
import type { ISpaceRef, SpaceReference } from './cloudwatch.generated';
import { CfnSpace } from './cloudwatch.generated';
import type { DomainIdentifier } from './domain-identifier';
import type { OmniDashboardOptions } from './omni-dashboard';
import { OmniDashboard } from './omni-dashboard';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni space.
 */
export interface ISpace extends cdk.IResource, ISpaceRef {
  /**
   * The ARN of the space.
   *
   * @attribute
   */
  readonly spaceArn: string;

  /**
   * The ID of the space.
   *
   * @attribute
   */
  readonly spaceId: string;

  /**
   * The ID of the account that owns the space.
   *
   * @attribute
   */
  readonly spaceOwnerAccountId: string;

  /**
   * The Region of the space.
   *
   * @attribute
   */
  readonly spaceRegion: string;

  /**
   * The status of the space, for example `ACTIVE`.
   *
   * Throws for a referenced space.
   *
   * @attribute
   */
  readonly spaceStatus: string;

  /**
   * The time the space was created.
   *
   * Throws for a referenced space.
   *
   * @attribute
   */
  readonly spaceCreatedAt: string;

  /**
   * The time the space was last updated.
   *
   * Throws for a referenced space.
   *
   * @attribute
   */
  readonly spaceUpdatedAt: string;

  /**
   * The ID of the domain that contains the space.
   *
   * Undefined when it is not known, for a space referenced by ARN or without a `domainId`.
   */
  readonly domainId?: string;

  /**
   * The customer managed key of the space.
   *
   * Undefined for an AWS owned key, or when it is not given on a referenced space.
   */
  readonly encryptionKey?: kms.IKeyRef;

  /**
   * The role that CloudWatch Omni assumes for the space's data access.
   *
   * Undefined for a referenced space.
   */
  readonly dataAccessRole?: iam.IRole;

  /**
   * Gives a principal a permission in this space, with an access grant defined as a child of the space.
   *
   * Throws when the domain ID of the space is not known, as for a space referenced with `Space.fromSpaceArn()`,
   * unless `options.domain` gives it.
   *
   * @param id - The construct ID of the access grant
   * @param options - The principal, permission and other properties of the access grant
   */
  addAccessGrant(id: string, options: AccessGrantOptions): AccessGrant;

  /**
   * Add a dashboard to this space.
   *
   * @param id - The construct ID of the dashboard
   * @param options - The dashboard options
   */
  addOmniDashboard(id: string, options: OmniDashboardOptions): OmniDashboard;

  /**
   * Add an alert to this space.
   *
   * @param id - The construct ID of the alert
   * @param options - The alert options
   */
  addAlert(id: string, options: AlertOptions): Alert;
}

/**
 * The implementation of `ISpace` shared by a space defined in the app and a referenced space.
 */
abstract class SpaceBase extends cdk.Resource implements ISpace {
  public abstract readonly spaceArn: string;
  public abstract readonly spaceId: string;
  public abstract readonly spaceOwnerAccountId: string;
  public abstract readonly spaceRegion: string;
  public abstract readonly spaceStatus: string;
  public abstract readonly spaceCreatedAt: string;
  public abstract readonly spaceUpdatedAt: string;
  public abstract readonly domainId?: string;
  public abstract readonly encryptionKey?: kms.IKeyRef;
  public abstract readonly dataAccessRole?: iam.IRole;
  public abstract readonly spaceRef: SpaceReference;

  @MethodMetadata()
  public addAccessGrant(id: string, options: AccessGrantOptions): AccessGrant {
    return new AccessGrant(this, id, { ...options, space: this });
  }

  @MethodMetadata()
  public addOmniDashboard(id: string, options: OmniDashboardOptions): OmniDashboard {
    return new OmniDashboard(this, id, { ...options, space: this });
  }

  @MethodMetadata()
  public addAlert(id: string, options: AlertOptions): Alert {
    return new Alert(this, id, { ...options, space: this });
  }
}

/**
 * Properties for a CloudWatch Omni space.
 */
export interface SpaceProps {
  /**
   * The domain that contains the space: an account domain or an organization domain.
   *
   * Create-only. A change to it fails the deployment, because the replacement space is created
   * before the old one is deleted and an account has at most one space per Region.
   */
  readonly domain: DomainIdentifier;

  /**
   * The name of the space, 3 to 64 lowercase letters, digits and single hyphens.
   *
   * Updatable in place.
   */
  readonly spaceName: string;

  /**
   * The role that CloudWatch Omni assumes for the space's data access.
   *
   * The role must trust `cloudwatch.amazonaws.com` and have the AWS managed policy
   * `CloudWatchOmniSpaceAccessPolicy` or equivalent permissions.
   * Create-only. A change to it, including between the default role and a supplied one, fails the
   * deployment, because the replacement space is created before the old one is deleted and an
   * account has at most one space per Region.
   *
   * @default - a role trusted by `cloudwatch.amazonaws.com` for the stack's account, with
   * `CloudWatchOmniSpaceAccessPolicy` attached
   */
  readonly dataAccessRole?: iam.IRoleRef & iam.IGrantable;

  /**
   * The role that Amazon Bedrock AgentCore assumes for online evaluation of the space's telemetry.
   *
   * The construct passes the role through and does not change it. Updatable in place.
   *
   * @default - no evaluation role
   */
  readonly agentCoreEvaluationRole?: iam.IRoleRef;

  /**
   * The customer managed key that encrypts the space's data.
   *
   * For a key defined in the app, the construct lets CloudWatch use the key through the key policy,
   * grants the data access role the use of the key, and tags the key with `cw-omni=true`. A
   * referenced key gets none of these, and neither does a data access role imported with
   * `mutable: false` for an L2 key. Must be a key, not an alias, and a `CfnKey` must have an explicit
   * `keyPolicy`.
   *
   * Removing the key from an existing space moves the space to an AWS owned key.
   *
   * @default - an AWS owned key
   */
  readonly encryptionKey?: kms.IKeyRef;

  /**
   * What happens to the space when it is removed from the stack or the stack is deleted.
   *
   * @default RemovalPolicy.RETAIN
   */
  readonly removalPolicy?: cdk.RemovalPolicy;

  /**
   * Tags for the space. Updatable in place.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Attributes for referencing an existing space.
 */
export interface SpaceAttributes {
  /**
   * The ARN of the space.
   */
  readonly spaceArn: string;

  /**
   * The ID of the domain that contains the space.
   *
   * @default - the domain ID is not known
   */
  readonly domainId?: string;

  /**
   * The customer managed key of the space.
   *
   * @default - no key
   */
  readonly encryptionKey?: kms.IKeyRef;
}

/**
 * A CloudWatch Omni space.
 *
 * A space gives access to the telemetry of the account and Region it is created in. An account has
 * at most one space per Region.
 *
 * @resource AWS::CloudWatch::Space
 */
@propertyInjectable
export class Space extends SpaceBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.Space';

  /**
   * Reference an existing space by its ARN.
   *
   * The domain ID of a space referenced this way is not known.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param spaceArn - The ARN of the space
   */
  public static fromSpaceArn(scope: Construct, id: string, spaceArn: string): ISpace {
    return Space.fromSpaceAttributes(scope, id, { spaceArn });
  }

  /**
   * Reference an existing space by its attributes.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param attrs - The attributes of the space
   */
  public static fromSpaceAttributes(scope: Construct, id: string, attrs: SpaceAttributes): ISpace {
    const spaceId = parseSpaceId(scope, attrs.spaceArn);
    const arn = cdk.Arn.split(attrs.spaceArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
    class Import extends SpaceBase {
      public readonly spaceArn = attrs.spaceArn;
      public readonly spaceId = spaceId;
      public readonly spaceOwnerAccountId = arn.account!;
      public readonly spaceRegion = arn.region!;

      public get spaceStatus(): string {
        return unknownAttribute(this, 'spaceStatus');
      }

      public get spaceCreatedAt(): string {
        return unknownAttribute(this, 'spaceCreatedAt');
      }

      public get spaceUpdatedAt(): string {
        return unknownAttribute(this, 'spaceUpdatedAt');
      }

      public readonly domainId = attrs.domainId;
      public readonly encryptionKey = attrs.encryptionKey;
      public readonly dataAccessRole = undefined;
      public readonly spaceRef = { spaceArn: attrs.spaceArn };
    }
    return new Import(scope, id, { environmentFromArn: attrs.spaceArn });
  }

  /**
   * The ARN of the space.
   *
   * @attribute
   */
  public readonly spaceArn: string;

  /**
   * The ID of the space.
   *
   * @attribute
   */
  public readonly spaceId: string;

  /**
   * The ID of the account that owns the space.
   *
   * @attribute
   */
  public readonly spaceOwnerAccountId: string;

  /**
   * The Region of the space.
   *
   * @attribute
   */
  public readonly spaceRegion: string;

  /**
   * The status of the space, for example `ACTIVE`.
   *
   * @attribute
   */
  public readonly spaceStatus: string;

  /**
   * The time the space was created.
   *
   * @attribute
   */
  public readonly spaceCreatedAt: string;

  /**
   * The time the space was last updated.
   *
   * @attribute
   */
  public readonly spaceUpdatedAt: string;

  /**
   * The ID of the domain that contains the space.
   *
   * Always set on a space defined in the app.
   */
  public readonly domainId?: string;

  /**
   * The customer managed key of the space.
   */
  public readonly encryptionKey?: kms.IKeyRef;

  /**
   * The role that CloudWatch Omni assumes for the space's data access: the default role or the
   * `dataAccessRole` prop.
   *
   * Always set on a space defined in the app. A supplied role that is not an `iam.Role` of this app
   * is exposed as an immutable `iam.Role.fromRoleArn()` reference.
   */
  public readonly dataAccessRole?: iam.IRole;

  private readonly resource: CfnSpace;

  constructor(scope: Construct, id: string, props: SpaceProps) {
    super(scope, id, { physicalName: props.spaceName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const dataAccessRole: iam.IRoleRef & iam.IGrantable = props.dataAccessRole ?? new iam.Role(this, 'DataAccessRole', {
      assumedBy: new DataAccessRolePrincipal(cdk.Stack.of(this).account),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchOmniSpaceAccessPolicy')],
    });
    this.dataAccessRole = iam.Role.isRole(dataAccessRole)
      ? dataAccessRole
      : iam.Role.fromRoleArn(this, 'DataAccessRole', dataAccessRole.roleRef.roleArn, { mutable: false });

    if (props.encryptionKey && isAlias(props.encryptionKey)) {
      throw new cdk.ValidationError(lit`SpaceEncryptionKeyIsAlias`,
        'encryptionKey must be a KMS key, not an alias; pass the key itself, for example alias.aliasTargetKey', this);
    }
    if (props.encryptionKey && kms.CfnKey.isCfnKey(props.encryptionKey) && props.encryptionKey.keyPolicy === undefined) {
      throw new cdk.ValidationError(lit`SpaceCfnKeyWithoutKeyPolicy`,
        'encryptionKey is a CfnKey without a keyPolicy, and adding the space\'s statements would replace the key\'s default policy and remove account access to the key; give the CfnKey an explicit keyPolicy that keeps account access, or use kms.Key', this);
    }
    this.domainId = props.domain.domainId;
    this.encryptionKey = props.encryptionKey;

    this.resource = new CfnSpace(this, 'Resource', {
      domainId: props.domain.domainId,
      name: props.spaceName,
      dataAccessRoleArn: dataAccessRole.roleRef.roleArn,
      agentCoreEvaluationRoleArn: props.agentCoreEvaluationRole?.roleRef.roleArn,
      encryptionConfiguration: props.encryptionKey
        ? { encryptionStrategy: 'CUSTOMER_MANAGED', kmsKeyArn: props.encryptionKey.keyRef.keyArn }
        : { encryptionStrategy: 'AWS_OWNED' },
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });
    this.resource.applyRemovalPolicy(props.removalPolicy ?? cdk.RemovalPolicy.RETAIN);

    this.spaceArn = this.resource.attrArn;
    this.spaceId = this.resource.attrSpaceId;
    this.spaceOwnerAccountId = this.resource.attrOwnerAccountId;
    this.spaceRegion = this.resource.attrRegion;
    this.spaceStatus = this.resource.attrStatus;
    this.spaceCreatedAt = this.resource.attrCreatedAt;
    this.spaceUpdatedAt = this.resource.attrUpdatedAt;

    if (props.encryptionKey && isKeyInApp(props.encryptionKey)) {
      this.grantKeyUse(props.encryptionKey, dataAccessRole);
    }
  }

  public get spaceRef(): SpaceReference {
    return { spaceArn: this.spaceArn };
  }

  /**
   * CreateSpace and UpdateSpace check that CloudWatch can use the key for this account's spaces.
   */
  private grantKeyUse(key: kms.IKeyRef, dataAccessRole: iam.IGrantable): void {
    const stack = cdk.Stack.of(this);
    const spaceArns = stack.formatArn({
      service: 'cloudwatch',
      resource: 'space',
      resourceName: '*',
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    });
    const keyActions = ['kms:Decrypt', 'kms:GenerateDataKey'];

    // Lets CloudWatch use the key for this account's spaces.
    const servicePrincipal = new iam.ServicePrincipal('cloudwatch.amazonaws.com').withConditions({
      StringEquals: { 'aws:SourceAccount': stack.account },
      ArnLike: {
        'aws:SourceArn': spaceArns,
        'kms:EncryptionContext:aws:cloudwatch:arn': spaceArns,
      },
    });
    kms.KeyGrants.fromKey(key).actions(servicePrincipal, ...keyActions);

    const roleConditions = {
      StringEquals: { 'kms:ViaService': `cloudwatch.${stack.region}.amazonaws.com` },
      ArnLike: { 'kms:EncryptionContext:aws:cloudwatch:arn': spaceArns },
    };
    // Lets the data access role, which CloudWatch assumes for the space's users, use the key
    // through CloudWatch only.
    const dataAccessRoleGrant = iam.Grant.addToPrincipal({
      grantee: dataAccessRole,
      actions: keyActions,
      resourceArns: [key.keyRef.keyArn],
      conditions: roleConditions,
    });
    dataAccessRoleGrant.applyBefore(this.resource);

    // A role that takes no identity policy is named in the key policy instead. The policy of an
    // L1 key may not delegate to IAM, so it names the role too, unless the key is in another
    // stack: the key would then reference the role while the space references the key, a cycle.
    const isL1KeyInStack = kms.CfnKey.isCfnKey(key) && cdk.Stack.of(key) === stack;
    if (!dataAccessRoleGrant.success || isL1KeyInStack) {
      iam.ResourceWithPolicies.of(key)!.addToResourcePolicy(new iam.PolicyStatement({
        actions: keyActions,
        resources: ['*'],
        principals: [dataAccessRole.grantPrincipal],
        conditions: roleConditions,
      }));
    }

    cdk.Tags.of(key).add('cw-omni', 'true');
  }
}

function isAlias(key: kms.IKeyRef): boolean {
  if ((key as Partial<kms.IAliasRef>).aliasRef !== undefined) {
    return true;
  }
  const keyArn = key.keyRef.keyArn;
  return !cdk.Token.isUnresolved(keyArn) && keyArn.includes(':alias/');
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`SpaceAttributeUnknown`,
    `${attribute} is not known for a referenced space`, scope);
}

function isKeyInApp(key: kms.IKeyRef): boolean {
  return cdk.CfnResource.isCfnResource(key) || cdk.Resource.isOwnedResource(key);
}

const DATA_ACCESS_ROLE_TRUST_ACTIONS = ['sts:AssumeRole', 'sts:TagSession', 'sts:SetSourceIdentity', 'sts:SetContext'];

/**
 * `cloudwatch.amazonaws.com` for the given account, trusted for every action the data access role needs in one statement.
 */
class DataAccessRolePrincipal extends iam.PrincipalWithConditions {
  constructor(account: string) {
    super(new iam.ServicePrincipal('cloudwatch.amazonaws.com'), { StringEquals: { 'aws:SourceAccount': account } });
  }

  public addToAssumeRolePolicy(doc: iam.PolicyDocument): void {
    doc.addStatements(new iam.PolicyStatement({
      actions: DATA_ACCESS_ROLE_TRUST_ACTIONS,
      principals: [this],
    }));
  }
}

function parseSpaceId(scope: Construct, spaceArn: string): string {
  const arn = cdk.Arn.split(spaceArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
  if (cdk.Token.isUnresolved(spaceArn)) {
    return arn.resourceName!;
  }
  if (arn.service !== 'cloudwatch' || arn.resource !== 'space' || !arn.resourceName) {
    throw new cdk.ValidationError(
      lit`InvalidSpaceArn`,
      `expected a space ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:space/<space-id>", got ${JSON.stringify(spaceArn)}`,
      scope,
    );
  }
  return arn.resourceName;
}
