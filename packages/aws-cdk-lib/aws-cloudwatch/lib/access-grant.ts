import type { Construct } from 'constructs';
import type { AccessGrantPermission } from './access-grant-permission';
import type { AccessGrantPrincipal } from './access-grant-principal';
import type { ResourceScope, ScopedAction } from './access-grant-scoped-action';
import { ScopedResourceType } from './access-grant-scoped-action';
import { AccessProfile } from './access-profile';
import type { AccessGrantReference, IAccessGrantRef, ISpaceRef } from './cloudwatch.generated';
import { CfnAccessGrant } from './cloudwatch.generated';
import type { DomainIdentifier } from './domain-identifier';
import { domainIdOfSpace, spaceIdFromRef } from './private/omni-ids';
import { renderOmniPrincipal } from './private/omni-principal';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni access grant.
 */
export interface IAccessGrant extends cdk.IResource, IAccessGrantRef {
  /**
   * The ARN of the access grant.
   *
   * @attribute
   */
  readonly accessGrantArn: string;

  /**
   * The ID of the access grant.
   *
   * @attribute
   */
  readonly accessGrantId: string;

  /**
   * The ID of the account that owns the access grant.
   *
   * @attribute
   */
  readonly accessGrantAccountId: string;

  /**
   * Who manages the access grant: `CUSTOMER_MANAGED` for a grant defined in a template,
   * `SERVICE_MANAGED` for one the service created.
   *
   * Throws for a referenced access grant.
   *
   * @attribute
   */
  readonly accessGrantType: string;

  /**
   * The principal that created the access grant.
   *
   * Throws for a referenced access grant.
   *
   * @attribute
   */
  readonly accessGrantCreatedBy: string;

  /**
   * The time the access grant was created.
   *
   * Throws for a referenced access grant.
   *
   * @attribute
   */
  readonly accessGrantCreatedAt: string;

  /**
   * The time the access grant was last updated.
   *
   * Throws for a referenced access grant.
   *
   * @attribute
   */
  readonly accessGrantUpdatedAt: string;
}

/**
 * Access grant properties other than the space and principal.
 *
 * Has no `principal` because `AccessProfile.addAccessGrant()` sets the profile as the principal.
 */
export interface AccessGrantCommonOptions {
  /**
   * What the principal can do in the space.
   *
   * Create-only. A change to it replaces the grant.
   */
  readonly permission: AccessGrantPermission;

  /**
   * The name of the access grant, 1 to 64 letters, digits, `_` and `-`.
   *
   * Create-only. A change to it replaces the grant.
   *
   * @default - a name generated from the construct path
   */
  readonly accessGrantName?: string;

  /**
   * Up to 50 tags for the access grant.
   *
   * Create-only. A change to them, including one made with `Tags.of()`, replaces the grant.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };

  /**
   * The domain of the space.
   *
   * Needed only when the space does not carry its domain ID, for example a space from
   * `Space.fromSpaceArn()`. When the space carries one, that ID is used.
   *
   * @default - the domain ID of the space
   */
  readonly domain?: DomainIdentifier;
}

/**
 * Options for `Space.addAccessGrant()`: the common options plus the principal.
 */
export interface AccessGrantOptions extends AccessGrantCommonOptions {
  /**
   * Who receives access.
   *
   * Create-only. A change to it replaces the grant.
   */
  readonly principal: AccessGrantPrincipal;
}

/**
 * Properties for a CloudWatch Omni access grant.
 */
export interface AccessGrantProps extends AccessGrantOptions {
  /**
   * The space that the grant gives access to.
   *
   * The grant needs the ID of the space's domain, which a `Space` or `CfnSpace` of the app and a
   * space referenced with `Space.fromSpaceAttributes({ domainId })` carry. A space referenced with
   * `Space.fromSpaceArn()` does not.
   *
   * Create-only. A change to it replaces the grant.
   */
  readonly space: ISpaceRef;
}

/**
 * A CloudWatch Omni access grant: one principal's permission in a space.
 *
 * Every property of an access grant is create-only, and the resource type's replacement strategy is
 * `delete_then_create`, so any change replaces the grant: CloudFormation deletes the old grant before
 * it creates the new one. The service does not delete the last grant that gives Space Admin access in
 * a space, so replacing or removing that grant fails until another Space Admin grant exists.
 *
 * @resource AWS::CloudWatch::AccessGrant
 */
@propertyInjectable
export class AccessGrant extends cdk.Resource implements IAccessGrant {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.AccessGrant';

  /**
   * Reference an existing access grant by its ARN.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param accessGrantArn - The ARN of the access grant
   */
  public static fromAccessGrantArn(scope: Construct, id: string, accessGrantArn: string): IAccessGrant {
    const arn = cdk.Arn.split(accessGrantArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
    const accessGrantId = parseAccessGrantId(scope, accessGrantArn, arn);
    class Import extends cdk.Resource implements IAccessGrant {
      public readonly accessGrantArn = accessGrantArn;
      public readonly accessGrantId = accessGrantId;
      public readonly accessGrantAccountId = arn.account!;
      public readonly accessGrantRef = { accessGrantArn };

      public get accessGrantType(): string {
        return unknownAttribute(this, 'accessGrantType');
      }

      public get accessGrantCreatedBy(): string {
        return unknownAttribute(this, 'accessGrantCreatedBy');
      }

      public get accessGrantCreatedAt(): string {
        return unknownAttribute(this, 'accessGrantCreatedAt');
      }

      public get accessGrantUpdatedAt(): string {
        return unknownAttribute(this, 'accessGrantUpdatedAt');
      }
    }
    return new Import(scope, id, { environmentFromArn: accessGrantArn });
  }

  /**
   * The ARN of the access grant.
   *
   * @attribute
   */
  public readonly accessGrantArn: string;

  /**
   * The ID of the access grant.
   *
   * @attribute
   */
  public readonly accessGrantId: string;

  /**
   * The ID of the account that owns the access grant.
   *
   * @attribute
   */
  public readonly accessGrantAccountId: string;

  /**
   * Who manages the access grant, `CUSTOMER_MANAGED` for a grant defined in a template.
   *
   * @attribute
   */
  public readonly accessGrantType: string;

  /**
   * The principal that created the access grant.
   *
   * @attribute
   */
  public readonly accessGrantCreatedBy: string;

  /**
   * The time the access grant was created.
   *
   * @attribute
   */
  public readonly accessGrantCreatedAt: string;

  /**
   * The time the access grant was last updated.
   *
   * @attribute
   */
  public readonly accessGrantUpdatedAt: string;

  /**
   * The space that the grant gives access to.
   */
  public readonly space: ISpaceRef;

  /**
   * Who receives access.
   */
  public readonly principal: AccessGrantPrincipal;

  /**
   * What the principal can do in the space.
   */
  public readonly permission: AccessGrantPermission;

  private readonly resource: CfnAccessGrant;

  constructor(scope: Construct, id: string, props: AccessGrantProps) {
    super(scope, id, { physicalName: props.accessGrantName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const domainId = domainIdOfSpace(props.space) ?? props.domain?.domainId;
    if (domainId === undefined) {
      throw new cdk.ValidationError(lit`AccessGrantSpaceDomainUnknown`,
        'the domain ID of the space is not known, and an access grant needs it; pass the domain prop, pass a Space or CfnSpace of this app, or reference the space with Space.fromSpaceAttributes() and give its domainId', this);
    }

    this.space = props.space;
    this.principal = props.principal;
    this.permission = props.permission;

    const principal = props.principal;
    this.resource = new CfnAccessGrant(this, 'Resource', {
      domainId,
      spaceId: spaceIdFromRef(props.space),
      name: props.accessGrantName ?? cdk.Names.uniqueResourceName(this, {
        maxLength: 64,
        separator: '-',
        allowedSpecialCharacters: '_-',
      }),
      principal: renderOmniPrincipal(principal.principalType, principal.principalId, principal.principalAttributes),
      permission: props.permission.permission,
      scopedActions: renderScopedActions(props.permission.scopedActions),
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });
    if (principal._dependable) {
      this.resource.node.addDependency(principal._dependable);
    }
    // CloudFormation must create this grant before any alert that uses the profile. Otherwise the service can
    // reject the alert, because the profile's permissions are not in place yet.
    //
    // Two kinds of grant are skipped, because waiting for them could create a circular dependency:
    // - A grant on alert resources: it may reference the alert, so it has to be created after the alert.
    // - A grant in a different stack from the profile: that stack deploys after the profile's stack, which may
    //   also contain the alert.
    const onAlertResources = (props.permission.scopedActions ?? [])
      .some(action => (action.resources ?? []).some(resource => resource.resourceType.value === ScopedResourceType.ALERT.value));
    for (const profile of [principal._accessProfile, props.permission._accessProfile]) {
      if (AccessProfile.isAccessProfile(profile) && !onAlertResources && cdk.Stack.of(profile) === cdk.Stack.of(this)) {
        profile._registerAlertGrant(this);
      }
    }

    this.accessGrantArn = this.resource.attrArn;
    this.accessGrantId = this.resource.attrGrantId;
    this.accessGrantAccountId = this.resource.attrAccountId;
    this.accessGrantType = this.resource.attrGrantType;
    this.accessGrantCreatedBy = this.resource.attrCreatedBy;
    this.accessGrantCreatedAt = this.resource.attrCreatedAt;
    this.accessGrantUpdatedAt = this.resource.attrUpdatedAt;
  }

  public get accessGrantRef(): AccessGrantReference {
    return { accessGrantArn: this.accessGrantArn };
  }
}

function renderScopedActions(scopedActions?: ScopedAction[]): CfnAccessGrant.ScopedActionsProperty[] | undefined {
  if (!scopedActions || scopedActions.length === 0) {
    return undefined;
  }
  return scopedActions.map(scopedAction => ({
    actions: scopedAction.actions,
    resources: scopedAction.resources?.map(renderResourceScope),
    contextConditions: scopedAction.contextConditions,
  }));
}

function renderResourceScope(scope: ResourceScope): CfnAccessGrant.ResourceScopeProperty {
  return {
    resourceType: scope.resourceType.value,
    resourceArns: scope.resourceArns,
    tags: scope.tags,
    signalTypes: scope.dataScope?.signalTypes.map(signalType => signalType.value),
    rowScopeGroups: scope.dataScope?.rowScopeGroups.map(group => group.conditions.map(condition => ({
      field: condition.field,
      operator: 'IN',
      values: condition.values,
    }))),
  };
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`AccessGrantAttributeUnknown`,
    `${attribute} is not known for a referenced access grant`, scope);
}

function parseAccessGrantId(scope: Construct, accessGrantArn: string, arn: cdk.ArnComponents): string {
  if (cdk.Token.isUnresolved(accessGrantArn)) {
    return arn.resourceName!;
  }
  if (arn.service !== 'cloudwatch' || arn.resource !== 'access-grant' || !arn.resourceName) {
    throw new cdk.ValidationError(
      lit`InvalidAccessGrantArn`,
      `expected an access grant ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:access-grant/<grant-id>", got ${JSON.stringify(accessGrantArn)}`,
      scope,
    );
  }
  return arn.resourceName;
}
