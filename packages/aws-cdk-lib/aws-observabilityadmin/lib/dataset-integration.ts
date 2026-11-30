import type { Construct, IConstruct } from 'constructs';
import { LogGroupSelection } from './log-group-selection';
import type { DatasetIntegrationReference, IDatasetIntegrationRef } from './observabilityadmin.generated';
import { CfnDatasetIntegration } from './observabilityadmin.generated';
import * as iam from '../../aws-iam';
import type { IKeyRef } from '../../aws-kms';
import * as cdk from '../../core';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch dataset integration, defined in this app or referenced.
 */
export interface IDatasetIntegration extends cdk.IResource, IDatasetIntegrationRef, iam.IGrantable {
  /**
   * The ARN of the dataset integration.
   *
   * @attribute
   */
  readonly datasetIntegrationArn: string;

  /**
   * The execution role that CloudWatch Logs assumes to forward logs and traces.
   *
   * Undefined for a referenced integration without a role.
   */
  readonly role?: iam.IRoleRef;

  /**
   * Adds a statement to the execution role's identity policy.
   *
   * Adds nothing when there is no role or the role cannot be modified.
   */
  addToRolePolicy(statement: iam.PolicyStatement): void;
}

/**
 * Properties for a dataset integration.
 */
export interface DatasetIntegrationProps {
  /**
   * The execution role that CloudWatch Logs assumes to forward logs and traces into the Dataset.
   *
   * It must let `logs.amazonaws.com` assume it on behalf of this integration, for example by
   * trusting the principal that `DatasetIntegration.executionRolePrincipal()` returns.
   *
   * @default - a role is created
   */
  readonly role?: iam.IRoleRef & iam.IGrantable;

  /**
   * The log groups that are forwarded, apart from those in `excludeLogGroups`.
   *
   * The selection shapes the execution role's identity policy; the dataset integration resource
   * itself has no log group setting.
   *
   * @default - every log group in the account, for the role that the construct creates and for a
   * supplied role that it can modify. An integration forwards only the log groups in its own Region.
   */
  readonly logGroups?: LogGroupSelection;

  /**
   * Log groups that are never forwarded, even when `logGroups` selects them.
   *
   * The construct adds a statement that denies `logs:IntegrateWithDataset` on them to the
   * execution role. Must not be `LogGroupSelection.all()`.
   *
   * @default - no log groups are excluded
   */
  readonly excludeLogGroups?: LogGroupSelection;

  /**
   * The customer managed key that the Dataset is encrypted with.
   *
   * The construct grants the execution role access to this key. It does not change the
   * Dataset's encryption.
   *
   * @default - no key permissions are added
   */
  readonly datasetEncryptionKey?: IKeyRef;

  /**
   * Tags for the dataset integration.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Attributes for referencing an existing dataset integration.
 */
export interface DatasetIntegrationAttributes {
  /**
   * The ARN of the dataset integration.
   */
  readonly datasetIntegrationArn: string;

  /**
   * The execution role that the dataset integration uses.
   *
   * @default - no role
   */
  readonly role?: iam.IRoleRef & iam.IGrantable;
}

/**
 * Forwards logs and traces from CloudWatch Logs into the CloudWatch Dataset of the account and Region.
 *
 * An account and Region have at most one dataset integration.
 *
 * @resource AWS::ObservabilityAdmin::DatasetIntegration
 * @stateless
 */
@propertyInjectable
export class DatasetIntegration extends cdk.Resource implements IDatasetIntegration {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-observabilityadmin.DatasetIntegration';

  /**
   * The principal that an execution role must trust.
   *
   * `logs.amazonaws.com`, with an `aws:SourceAccount` condition for the account of the scope's
   * stack and an `aws:SourceArn` condition that matches dataset integrations in any Region of
   * that account.
   *
   * @param scope a construct in the stack whose account the role belongs to
   */
  public static executionRolePrincipal(scope: Construct): iam.IPrincipal {
    const stack = cdk.Stack.of(scope);
    return new iam.ServicePrincipal('logs.amazonaws.com').withConditions({
      StringEquals: { 'aws:SourceAccount': stack.account },
      ArnLike: {
        'aws:SourceArn': stack.formatArn({
          service: 'observabilityadmin',
          region: '*',
          resource: 'dataset-integration',
          resourceName: '*',
          arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
        }),
      },
    });
  }

  /**
   * Reference an existing dataset integration by its ARN.
   *
   * The reference has no execution role, so `addToRolePolicy()` adds nothing.
   */
  public static fromDatasetIntegrationArn(scope: Construct, id: string, datasetIntegrationArn: string): IDatasetIntegration {
    return DatasetIntegration.fromDatasetIntegrationAttributes(scope, id, { datasetIntegrationArn });
  }

  /**
   * Reference an existing dataset integration by its attributes.
   */
  public static fromDatasetIntegrationAttributes(scope: Construct, id: string, attrs: DatasetIntegrationAttributes): IDatasetIntegration {
    class Import extends cdk.Resource implements IDatasetIntegration {
      public readonly datasetIntegrationArn = attrs.datasetIntegrationArn;
      public readonly datasetIntegrationRef = { datasetIntegrationArn: attrs.datasetIntegrationArn };
      public readonly role = attrs.role;
      public readonly grantPrincipal: iam.IPrincipal = attrs.role?.grantPrincipal ?? new iam.UnknownPrincipal({ resource: this });

      public addToRolePolicy(statement: iam.PolicyStatement): void {
        this.grantPrincipal.addToPrincipalPolicy(statement);
      }
    }
    return new Import(scope, id, { environmentFromArn: attrs.datasetIntegrationArn });
  }

  /** The execution role in use: the one passed in `role`, or the one the construct created. */
  public readonly role?: iam.IRoleRef;

  /** The execution role's principal. */
  public readonly grantPrincipal: iam.IPrincipal;

  private readonly resource: CfnDatasetIntegration;

  constructor(scope: Construct, id: string, props: DatasetIntegrationProps = {}) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    if (props.excludeLogGroups?._isAll) {
      throw new cdk.ValidationError(lit`ExcludeAllLogGroups`, 'excludeLogGroups must not be LogGroupSelection.all(), which would stop every log group from being forwarded; delete the integration instead', this);
    }
    registerIntegration(this);

    const role = props.role ?? new iam.Role(this, 'Role', {
      assumedBy: DatasetIntegration.executionRolePrincipal(this),
    });
    this.role = role;
    this.grantPrincipal = role.grantPrincipal;

    this.resource = new CfnDatasetIntegration(this, 'Resource', {
      roleArn: role.roleRef.roleArn,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });

    this.grantForwarding(props);
  }

  public get datasetIntegrationRef(): DatasetIntegrationReference {
    return { datasetIntegrationArn: this.datasetIntegrationArn };
  }

  /**
   * The ARN of the dataset integration.
   *
   * @attribute
   */
  public get datasetIntegrationArn(): string {
    return this.resource.attrArn;
  }

  /**
   * The time the dataset integration was created, in ISO 8601 format.
   *
   * @attribute
   */
  public get datasetIntegrationCreatedAt(): string {
    return this.resource.attrCreatedAt;
  }

  /**
   * The time the dataset integration was last updated, in ISO 8601 format.
   *
   * @attribute
   */
  public get datasetIntegrationUpdatedAt(): string {
    return this.resource.attrUpdatedAt;
  }

  /**
   * Adds a statement to the execution role's identity policy.
   *
   * Adds nothing when the role cannot be modified. The integration is created after the policy.
   */
  @MethodMetadata()
  public addToRolePolicy(statement: iam.PolicyStatement): void {
    const result = this.grantPrincipal.addToPrincipalPolicy(statement);
    if (result.policyDependable) {
      this.resource.node.addDependency(result.policyDependable);
    }
  }

  /**
   * CreateDatasetIntegration checks the role, so the integration is created after the role's policy.
   */
  private grantForwarding(props: DatasetIntegrationProps): void {
    const stack = cdk.Stack.of(this);
    const logGroups = props.logGroups ?? LogGroupSelection.all();

    this.allow(['logs:IntegrateWithDataset'], logGroups._allowArns(this));
    if (props.excludeLogGroups) {
      this.addToRolePolicy(new iam.PolicyStatement({
        effect: iam.Effect.DENY,
        actions: ['logs:IntegrateWithDataset'],
        resources: props.excludeLogGroups._denyArns(this),
      }));
    }
    this.allow(['cloudwatch:PutRecords'], [stack.formatArn({
      service: 'cloudwatch',
      region: '*',
      resource: 'dataset',
      resourceName: '*',
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    })]);
    if (props.datasetEncryptionKey) {
      this.allow(['kms:Decrypt'], [props.datasetEncryptionKey.keyRef.keyArn], {
        StringEquals: {
          'kms:EncryptionContext:aws:cloudwatch:arn': stack.formatArn({
            service: 'cloudwatch',
            resource: 'dataset',
            resourceName: 'default',
            arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
          }),
          'kms:ViaService': `cloudwatch.${stack.region}.amazonaws.com`,
        },
      });
    }
  }

  private allow(actions: string[], resourceArns: string[], conditions?: Record<string, Record<string, unknown>>): void {
    iam.Grant.addToPrincipal({ grantee: this, actions, resourceArns, conditions }).applyBefore(this.resource);
  }
}

interface RegisteredIntegration {
  readonly integration: DatasetIntegration;
  readonly stack: cdk.Stack;
}

const integrationsByApp = new WeakMap<IConstruct, RegisteredIntegration[]>();

/**
 * Throws when the app already has a dataset integration for the same account and Region.
 *
 * Two integrations are known to share an account and Region when they are in the same stack, or
 * when both stacks have the same resolved account and Region. Environment-agnostic stacks in
 * different stacks may deploy to different accounts, so they are not compared.
 */
function registerIntegration(integration: DatasetIntegration): void {
  const root = integration.node.root;
  const stack = cdk.Stack.of(integration);
  const registered = integrationsByApp.get(root) ?? [];

  const duplicate = registered.find((other) => other.stack === stack || (
    isResolved(stack.account) && isResolved(stack.region) &&
    other.stack.account === stack.account && other.stack.region === stack.region
  ));
  if (duplicate) {
    const where = duplicate.stack === stack
      ? `in the same stack ${stack.node.path}`
      : `for account ${stack.account} and Region ${stack.region}`;
    throw new cdk.ValidationError(lit`DuplicateDatasetIntegration`,
      `an account and Region can have only one dataset integration, and ${duplicate.integration.node.path} already forwards ${where}; remove one of them`,
      integration);
  }

  registered.push({ integration, stack });
  integrationsByApp.set(root, registered);
}

function isResolved(value: string): boolean {
  return !cdk.Token.isUnresolved(value);
}
