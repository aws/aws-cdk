import type { Construct } from 'constructs';
import { AcmeEndpointGrants } from './acme-endpoint-grants';
import type { AcmeExternalAccountBindingReference, IAcmeEndpointRef, IAcmeExternalAccountBindingRef } from './certificatemanager.generated';
import { CfnAcmeExternalAccountBinding } from './certificatemanager.generated';
import * as iam from '../../aws-iam';
import type { Duration, IResource } from '../../core';
import { Annotations, Resource, Stack, ValidationError } from '../../core';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';

const ACME_SERVICE_PRINCIPAL = 'acm-acme.amazonaws.com';

/**
 * An external account binding (EAB) of an ACME endpoint
 */
export interface IAcmeExternalAccountBinding extends IResource, IAcmeExternalAccountBindingRef, iam.IGrantable {
  /**
   * The ARN of the external account binding.
   *
   * @attribute
   */
  readonly acmeExternalAccountBindingArn: string;

  /**
   * The IAM role that authorizes certificate operations for ACME clients registered with this binding.
   *
   * Undefined for an imported binding.
   */
  readonly role?: iam.IRoleRef;

  /**
   * Add a statement to the policy of the binding's role.
   *
   * For an imported binding the role is unknown, so the statement is not
   * added and a warning is emitted. Add the statement to the role directly instead.
   */
  addToRolePolicy(statement: iam.PolicyStatement): void;
}

/**
 * Options for creating an external account binding on an ACME endpoint
 */
export interface AcmeExternalAccountBindingOptions {
  /**
   * The IAM role that authorizes certificate issuance and revocation for ACME
   * clients registered with this binding.
   *
   * The role must trust the `acm-acme.amazonaws.com` service principal for
   * `sts:AssumeRole`, `sts:TagSession` and `sts:SetSourceIdentity`. The
   * binding adds the permissions to issue, tag and revoke ACME certificates
   * for this endpoint to the role, as it does for the default role. Restrict
   * them further with `Deny` statements.
   *
   * If the role is in another stack, no permissions are added, because the
   * policy would make the two stacks depend on each other. A warning is
   * emitted. Import the role into the stack of the binding with
   * `iam.Role.fromRoleArn()` and pass the imported role instead.
   *
   * @see https://docs.aws.amazon.com/acm/latest/userguide/security-iam-acme.html
   * @default - a role is created that ACM can assume only on behalf of this
   * account, with the permissions to issue, tag and revoke ACME certificates
   * for any domain validated on the endpoint
   */
  readonly role?: iam.IRoleRef & iam.IGrantable;

  /**
   * How long the binding credentials can be used to register new ACME accounts.
   *
   * Must be a whole number of minutes. It is rendered in the largest unit
   * (days, hours or minutes) that represents it exactly. A duration created
   * from a token keeps its unit, which must be days, hours or minutes.
   *
   * @default - the binding does not expire
   */
  readonly expiration?: Duration;

  /**
   * Tags applied to the external account binding.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Properties for an external account binding
 */
export interface AcmeExternalAccountBindingProps extends AcmeExternalAccountBindingOptions {
  /**
   * The ACME endpoint the binding is created for.
   */
  readonly endpoint: IAcmeEndpointRef;
}

const ACME_EXTERNAL_ACCOUNT_BINDING_SYMBOL = Symbol.for('@aws-cdk/aws-certificatemanager.AcmeExternalAccountBinding');

/**
 * An external account binding (EAB) of an ACME endpoint
 *
 * ACME clients register an account with the endpoint using the key ID and MAC
 * key of the binding. The credentials are not available through CloudFormation;
 * retrieve them with the `GetAcmeExternalAccountBindingCredentials` API, for
 * example `aws acm get-acme-external-account-binding-credentials`.
 *
 * @resource AWS::CertificateManager::AcmeExternalAccountBinding
 * @see https://docs.aws.amazon.com/acm/latest/userguide/acm-acme-eab.html
 */
@propertyInjectable
export class AcmeExternalAccountBinding extends Resource implements IAcmeExternalAccountBinding {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-certificatemanager.AcmeExternalAccountBinding';

  /**
   * Checks whether `x` is an external account binding of an ACME endpoint created with the `AcmeExternalAccountBinding` construct.
   *
   * Use this instead of `instanceof`.
   */
  public static isAcmeExternalAccountBinding(x: any): x is AcmeExternalAccountBinding {
    return x !== null && typeof x === 'object' && ACME_EXTERNAL_ACCOUNT_BINDING_SYMBOL in x;
  }

  /**
   * Import an existing external account binding by its ARN.
   */
  public static fromAcmeExternalAccountBindingArn(scope: Construct, id: string, acmeExternalAccountBindingArn: string): IAcmeExternalAccountBinding {
    class Import extends Resource implements IAcmeExternalAccountBinding {
      public readonly acmeExternalAccountBindingArn = acmeExternalAccountBindingArn;
      public readonly acmeExternalAccountBindingRef = { acmeExternalAccountBindingArn };
      public readonly role = undefined;
      public readonly grantPrincipal: iam.IPrincipal = new iam.UnknownPrincipal({ resource: this });

      public addToRolePolicy(statement: iam.PolicyStatement): void {
        this.grantPrincipal.addToPrincipalPolicy(statement);
      }
    }

    return new Import(scope, id, { environmentFromArn: acmeExternalAccountBindingArn });
  }

  /**
   * The ARN of the external account binding.
   *
   * @attribute
   */
  public readonly acmeExternalAccountBindingArn: string;

  /**
   * The IAM role that authorizes certificate operations for ACME clients registered with this binding.
   */
  public readonly role?: iam.IRoleRef;

  /**
   * The principal to grant permissions to, which is the role of the binding.
   */
  public readonly grantPrincipal: iam.IPrincipal;

  constructor(scope: Construct, id: string, props: AcmeExternalAccountBindingProps) {
    super(scope, id);
    Object.defineProperty(this, ACME_EXTERNAL_ACCOUNT_BINDING_SYMBOL, { value: true });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const role = props.role ?? this.createDefaultRole();
    if (Stack.of(role) === Stack.of(this)) {
      // ACM tags the assumed-role session with the ARN of the endpoint it acts for,
      // so the permissions only apply to sessions of this binding's endpoint
      AcmeEndpointGrants.fromAcmeEndpoint(props.endpoint).externalAccountBindingRole(role);
    } else {
      // A policy on a role in another stack would reference this endpoint, while this binding
      // references the role, so the two stacks would depend on each other
      Annotations.of(this).addWarningV2('@aws-cdk/aws-certificatemanager:acmeExternalAccountBindingRoleInOtherStack',
        'the role is in another stack, so no permissions are added to it. Import the role into this stack with iam.Role.fromRoleArn() and pass the imported role, so that the permissions are added in this stack');
    }
    this.role = role;
    this.grantPrincipal = role.grantPrincipal;

    const resource = new CfnAcmeExternalAccountBinding(this, 'Resource', {
      acmeEndpointArn: props.endpoint.acmeEndpointRef.acmeEndpointArn,
      roleArn: role.roleRef.roleArn,
      expiration: props.expiration ? this.renderExpiration(props.expiration) : undefined,
      tags: props.tags && Object.keys(props.tags).length > 0 ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });
    // The role's policies must exist before ACM uses the role to issue certificates through this binding
    resource.node.addDependency(role);

    this.acmeExternalAccountBindingArn = resource.attrAcmeExternalAccountBindingArn;
  }

  public get acmeExternalAccountBindingRef(): AcmeExternalAccountBindingReference {
    return { acmeExternalAccountBindingArn: this.acmeExternalAccountBindingArn };
  }

  /**
   * Add a statement to the policy of the binding's role.
   */
  @MethodMetadata()
  public addToRolePolicy(statement: iam.PolicyStatement): void {
    this.grantPrincipal.addToPrincipalPolicy(statement);
  }

  private createDefaultRole(): iam.Role {
    // Only allow sessions that ACM establishes for ACME, whose source identities begin with `acm-acme-`,
    // on behalf of this account (confused deputy prevention)
    const conditions = {
      StringLikeIfExists: { 'sts:SourceIdentity': 'acm-acme-*' },
      StringEquals: { 'aws:SourceAccount': Stack.of(this).account },
    };
    const role = new iam.Role(this, 'Role', {
      assumedBy: new iam.ServicePrincipal(ACME_SERVICE_PRINCIPAL).withConditions(conditions).withSessionTags(),
    });
    role.assumeRolePolicy?.addStatements(new iam.PolicyStatement({
      actions: ['sts:SetSourceIdentity'],
      principals: [new iam.ServicePrincipal(ACME_SERVICE_PRINCIPAL)],
      conditions,
    }));
    return role;
  }

  private renderExpiration(expiration: Duration): CfnAcmeExternalAccountBinding.ExpirationProperty {
    if (expiration.isUnresolved()) {
      // The amount of a token duration cannot be converted, so keep the unit it was created with.
      switch (expiration.unitLabel()) {
        case 'days':
          return { type: 'DAYS', value: expiration.toDays() };
        case 'hours':
          return { type: 'HOURS', value: expiration.toHours() };
        default:
          // Fails for units that ACM does not support, such as seconds
          return { type: 'MINUTES', value: expiration.toMinutes() };
      }
    }
    const minutes = expiration.toMinutes({ integral: false });
    if (!Number.isInteger(minutes) || minutes < 1) {
      throw new ValidationError(lit`InvalidAcmeEabExpiration`, `expiration must be a whole number of minutes and at least 1 minute, got ${expiration.toHumanString()}`, this);
    }
    if (minutes % (24 * 60) === 0) {
      return { type: 'DAYS', value: minutes / (24 * 60) };
    }
    if (minutes % 60 === 0) {
      return { type: 'HOURS', value: minutes / 60 };
    }
    return { type: 'MINUTES', value: minutes };
  }
}
