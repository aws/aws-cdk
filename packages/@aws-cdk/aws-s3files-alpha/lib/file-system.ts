import { Annotations, Arn, type CfnResource, type Duration, type IResource, RemovalPolicy, Resource, Size, Stack, Token, ValidationError } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { CfnFileSystem, CfnFileSystemPolicy } from 'aws-cdk-lib/aws-s3files';
import type { CfnMountTarget, IFileSystemRef, FileSystemReference } from 'aws-cdk-lib/aws-s3files';
import { Box, type IArrayBox, lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import { type Construct, DependencyGroup, type IDependable } from 'constructs';
import { AccessPoint } from './access-point';
import type { AccessPointOptions } from './access-point';
import { MountTarget } from './mount-target';
import type { MountTargetOptions } from './mount-target';
import { FileSystemGrants } from './s3files-grants.generated';

/**
 * Trigger type for import data rules.
 */
export enum ImportDataRuleTrigger {
  /**
   * Import data whenever a directory is first accessed.
   */
  ON_DIRECTORY_FIRST_ACCESS = 'ON_DIRECTORY_FIRST_ACCESS',

  /**
   * Import data whenever a file is accessed.
   */
  ON_FILE_ACCESS = 'ON_FILE_ACCESS',
}

/**
 * IP address type for mount targets.
 */
export enum IpAddressType {
  /**
   * IPv4 only.
   */
  IPV4_ONLY = 'IPV4_ONLY',

  /**
   * IPv6 only.
   */
  IPV6_ONLY = 'IPV6_ONLY',

  /**
   * Dual-stack (IPv4 and IPv6).
   */
  DUAL_STACK = 'DUAL_STACK',
}

/**
 * Configuration for mount targets in a VPC.
 */
export interface VpcConfiguration {
  /**
   * The VPC to create mount targets in.
   */
  readonly vpc: ec2.IVpc;

  /**
   * Selection of subnets to place mount targets in.
   * Only create mount targets in subnets where clients will connect from.
   */
  readonly vpcSubnets: ec2.SubnetSelection;

  /**
   * Security groups for the mount targets in this VPC.
   *
   * To add more after construction, use `fileSystem.addSecurityGroup()`.
   *
   * This applies to security groups defined in the same CDK app. For groups
   * imported with `ec2.SecurityGroup.fromSecurityGroupId()`,
   * `lambda.FileSystem.fromS3FilesAccessPoint` cannot find them in the construct
   * tree and silently adds no NFS ingress, so allow the traffic yourself, for
   * example `fileSystem.connections.allowDefaultPortFrom(fn)`.
   *
   * @default - a new security group is created
   */
  readonly securityGroups?: ec2.ISecurityGroup[];

  /**
   * The IP address type for the mount targets.
   *
   * @default IpAddressType.IPV4_ONLY
   */
  readonly ipAddressType?: IpAddressType;
}

/**
 * Rule controlling how data is imported from S3.
 */
export interface ImportDataRule {
  /**
   * The S3 key prefix for this rule.
   * Must be empty (matches all objects) or end with '/', and must start with
   * the file system's own `prefix`.
   */
  readonly prefix: string;

  /**
   * Maximum object size to import.
   * Objects larger than this are not imported.
   * Must not exceed 52,673,613,135,872 bytes (about 47.9 TiB), the CloudFormation maximum.
   *
   * A larger limit imports more data on first access, which raises request
   * costs. `Size.tebibytes(47)` stays within the bound and effectively imports
   * every object.
   *
   * @default Size.kibibytes(128)
   */
  readonly sizeLessThan?: Size;

  /**
   * The trigger that causes data to be imported.
   *
   * @default ImportDataRuleTrigger.ON_DIRECTORY_FIRST_ACCESS
   */
  readonly trigger?: ImportDataRuleTrigger;
}

/**
 * Configuration for data import and expiration behavior.
 */
export interface SynchronizationConfiguration {
  /**
   * Rules controlling how data is imported from S3.
   * Must contain between 1 and 10 rules. Each rule's prefix must be empty or
   * end with '/', and must start with the file system's own `prefix`. Exactly
   * one rule must use that prefix itself.
   */
  readonly importDataRules: ImportDataRule[];

  /**
   * How long after last access before cached data expires.
   * Must be a whole number of days between 1 and 365.
   */
  readonly dataExpiration: Duration;
}

/**
 * Properties for creating an S3 Files FileSystem.
 */
export interface FileSystemProps {
  /**
   * The S3 bucket that backs this file system.
   *
   * Changing this value replaces the file system, and with it its mount
   * targets and access points.
   */
  readonly bucket: s3.IBucket;

  /**
   * VPC configuration for mount targets.
   */
  readonly vpcConfiguration: VpcConfiguration;

  /**
   * IAM role assumed by the S3 Files service to access the bucket on behalf of the file system.
   *
   * Changing this value replaces the file system, and with it its mount targets
   * and access points.
   *
   * @default - a new role is created with required policies
   */
  readonly role?: iam.IRoleRef & iam.IGrantable;

  /**
   * The KMS key used to encrypt the file system.
   *
   * Changing this value replaces the file system, and with it its mount targets
   * and access points.
   *
   * @default - a service-owned key is used to encrypt the file system
   */
  readonly kmsKey?: kms.IKeyRef;

  /**
   * Whether to accept the warnings S3 Files raises about the bucket's
   * configuration, on your behalf.
   *
   * The CreateFileSystem API accepts any such warning. The documented one is
   * raised when the file system is scoped to a prefix holding so many objects
   * (around 12 million) that renaming or moving a directory under it can take
   * up to 4 hours: S3 has no atomic rename, so S3 Files writes and deletes one
   * object per file. Data itself is imported on first access, not up front.
   *
   * Changing this value replaces the file system.
   *
   * @default true
   */
  readonly acceptBucketWarning?: boolean;

  /**
   * Tags to apply to the file system.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };

  /**
   * A unique, case-sensitive identifier that makes creation idempotent, between
   * 1 and 64 characters.
   *
   * Changing this value replaces the file system, and with it its mount targets
   * and access points.
   *
   * @default - CloudFormation generates one
   */
  readonly clientToken?: string;

  /**
   * S3 key prefix to scope the file system to within the bucket.
   *
   * Every `synchronizationConfiguration.importDataRules` prefix must start with
   * this value, and exactly one must equal it.
   *
   * Changing this value replaces the file system, and with it its mount targets
   * and access points.
   *
   * @default - the entire bucket
   */
  readonly prefix?: string;

  /**
   * Synchronization configuration controlling data import and expiration.
   *
   * @default - S3 Files applies its own defaults: data for files smaller than
   * 128 KiB is imported when their directory is first accessed, larger files
   * are read directly from S3, and data is removed from the file system 30 days
   * after it was last read
   */
  readonly synchronizationConfiguration?: SynchronizationConfiguration;

  /**
   * Resource policy to attach at creation.
   * Additional policies can be added with `addToResourcePolicy` later.
   *
   * @default - none
   */
  readonly fileSystemPolicy?: iam.PolicyDocument;

  /**
   * The removal policy to apply to the file system.
   *
   * The service role this construct creates, and that role's policy, get the
   * same removal policy: S3 Files uses the role to go on syncing the file
   * system with its bucket, so a retained file system keeps its role. A role
   * passed in through `role` is left alone.
   *
   * @default RemovalPolicy.RETAIN
   */
  readonly removalPolicy?: RemovalPolicy;
}

/**
 * Properties that describe an existing S3 Files file system.
 */
export interface FileSystemAttributes {
  /**
   * The security group of the file system's mount targets.
   *
   * Only needed to use `connections` on the imported file system. Importing
   * without it still supports `addAccessPoint` and `grants`; reading
   * `connections` then throws. `addToResourcePolicy` adds nothing to an
   * imported file system.
   *
   * @default - `connections` is unavailable
   */
  readonly securityGroup?: ec2.ISecurityGroup;

  /**
   * The file system ID.
   *
   * @default - determined based on fileSystemArn
   */
  readonly fileSystemId?: string;

  /**
   * The file system ARN.
   *
   * @default - determined based on fileSystemId
   */
  readonly fileSystemArn?: string;
}

/**
 * Represents an S3 Files FileSystem.
 */
export interface IFileSystem extends IResource, ec2.IConnectable, iam.IResourceWithPolicyV2, iam.IGrantable, IFileSystemRef {
  /**
   * The ARN of the file system.
   *
   * @attribute
   */
  readonly fileSystemArn: string;

  /**
   * The ID of the file system.
   *
   * @attribute
   */
  readonly fileSystemId: string;

  /**
   * The grants facade for this file system.
   */
  readonly grants: FileSystemGrants;

  /**
   * The IAM role the S3 Files service assumes to access the bucket on behalf of
   * this file system.
   *
   * @default - no role is available on an imported file system
   */
  readonly role?: iam.IRoleRef;

  /**
   * Dependable that can be depended upon to ensure the mount targets
   * of the file system are ready.
   *
   * Add this to the dependencies of any resource (e.g. an EC2 instance
   * or Lambda function) that mounts the file system, to ensure it is
   * not deployed before the mount targets are available.
   */
  readonly mountTargetsAvailable: IDependable;

  /**
   * Add an access point to this file system.
   */
  addAccessPoint(id: string, options?: AccessPointOptions): AccessPoint;

  /**
   * Add a mount target to this file system.
   *
   * On an imported file system the security group given to
   * `fromFileSystemAttributes` is used when `options.securityGroups` is
   * omitted; without either, this throws.
   */
  addMountTarget(id: string, options: MountTargetOptions): MountTarget;

  /**
   * Add a statement to the policy of the role the S3 Files service assumes.
   *
   * On an imported file system no role is available, so the statement is not
   * added and a `@aws-cdk/aws-iam:unknownPrincipalAddStatementToRole` warning
   * is emitted instead.
   */
  addToRolePolicy(statement: iam.PolicyStatement): void;

  /**
   * Return the given named metric for this file system.
   */
  metric(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Bytes read from the file system. Default statistic: Sum. */
  metricDataReadBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Bytes written to the file system. Default statistic: Sum. */
  metricDataWriteBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Metadata bytes read from the file system. Default statistic: Sum. */
  metricMetadataReadBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Metadata bytes written to the file system. Default statistic: Sum. */
  metricMetadataWriteBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Total size of the file system in bytes. Emitted every 15 minutes. Default statistic: Average. */
  metricStorageBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Total number of inodes in the file system. Emitted every 15 minutes. Default statistic: Sum. */
  metricInodes(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Number of files and directories pending export to the S3 bucket. Default statistic: Sum. */
  metricPendingExports(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Number of objects that failed to import after retries. Default statistic: Sum. */
  metricImportFailures(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Number of files and directories that failed export and will not be retried. Default statistic: Sum. */
  metricExportFailures(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Age of in-progress imports from the linked S3 bucket, in seconds. Default statistic: Maximum. */
  metricImportAge(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Age of in-progress exports to the linked S3 bucket, in seconds. Default statistic: Maximum. */
  metricExportAge(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Number of files in the lost+found directory. Default statistic: Sum. */
  metricLostAndFoundFiles(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /** Number of active client connections to the file system. Default statistic: Sum. */
  metricClientConnections(props?: cloudwatch.MetricOptions): cloudwatch.Metric;
}

abstract class FileSystemBase extends Resource implements IFileSystem {
  public abstract readonly fileSystemArn: string;
  public abstract readonly fileSystemId: string;
  public abstract readonly connections: ec2.Connections;
  public abstract readonly mountTargetsAvailable: IDependable;
  public abstract readonly role?: iam.IRoleRef;

  /**
   * The principal to grant permissions to. This is the IAM role the S3 Files
   * service assumes to access the bucket on behalf of the file system.
   */
  public abstract readonly grantPrincipal: iam.IPrincipal;

  public readonly grants = FileSystemGrants.fromFileSystem(this);

  public get fileSystemRef(): FileSystemReference {
    return { fileSystemArn: this.fileSystemArn };
  }

  public addToRolePolicy(statement: iam.PolicyStatement): void {
    this.grantPrincipal.addToPrincipalPolicy(statement);
  }

  public addAccessPoint(id: string, options: AccessPointOptions = {}): AccessPoint {
    return new AccessPoint(this, id, {
      fileSystem: this,
      ...options,
    });
  }

  public addMountTarget(id: string, options: MountTargetOptions): MountTarget {
    return new MountTarget(this, id, {
      ...options,
      fileSystem: this,
      securityGroups: options.securityGroups ?? this.mountTargetSecurityGroups(),
    });
  }

  /**
   * The groups `addMountTarget` falls back to. Reading `connections` throws on
   * a file system imported without a security group, which is the right error
   * here too, but say what the caller can do about it.
   */
  protected mountTargetSecurityGroups(): ec2.ISecurityGroup[] {
    try {
      return this.connections.securityGroups;
    } catch {
      throw new ValidationError(
        lit`MountTargetSecurityGroupsRequired`,
        'securityGroups is required when adding a mount target to a file system imported without a ' +
        'securityGroup. Pass securityGroups to addMountTarget(), or import with ' +
        'FileSystem.fromFileSystemAttributes({ ..., securityGroup }).',
        this);
    }
  }

  public addToResourcePolicy(_statement: iam.PolicyStatement): iam.AddToResourcePolicyResult {
    return { statementAdded: false };
  }

  public metric(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return new cloudwatch.Metric({
      namespace: 'AWS/S3/Files',
      metricName,
      dimensionsMap: {
        FileSystemId: this.fileSystemId,
      },
      ...props,
    });
  }

  public metricDataReadBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('DataReadBytes', { statistic: 'Sum', ...props });
  }

  public metricDataWriteBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('DataWriteBytes', { statistic: 'Sum', ...props });
  }

  public metricMetadataReadBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('MetadataReadBytes', { statistic: 'Sum', ...props });
  }

  public metricMetadataWriteBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('MetadataWriteBytes', { statistic: 'Sum', ...props });
  }

  public metricStorageBytes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('StorageBytes', { statistic: 'Average', ...props });
  }

  public metricInodes(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('Inodes', { statistic: 'Sum', ...props });
  }

  public metricPendingExports(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('PendingExports', { statistic: 'Sum', ...props });
  }

  public metricImportFailures(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('ImportFailures', { statistic: 'Sum', ...props });
  }

  public metricExportFailures(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('ExportFailures', { statistic: 'Sum', ...props });
  }

  public metricImportAge(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('ImportAge', { statistic: 'Maximum', ...props });
  }

  public metricExportAge(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('ExportAge', { statistic: 'Maximum', ...props });
  }

  public metricLostAndFoundFiles(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('LostAndFoundFiles', { statistic: 'Sum', ...props });
  }

  public metricClientConnections(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('ClientConnections', { statistic: 'Sum', ...props });
  }
}

const FILE_SYSTEM_SYMBOL = Symbol.for('@aws-cdk/aws-s3files-alpha.FileSystem');

/**
 * An S3 Files FileSystem.
 *
 * @resource AWS::S3Files::FileSystem
 * @stateful
 */
export class FileSystem extends FileSystemBase {
  /**
   * Whether the given object is a `FileSystem`.
   *
   * Prefer this to `instanceof`, which fails across duplicate copies of this
   * package and across jsii language boundaries.
   */
  public static isFileSystem(x: any): x is FileSystem {
    return x !== null && typeof x === 'object' && FILE_SYSTEM_SYMBOL in x;
  }

  /**
   * Import an existing file system from its ARN.
   *
   * The imported file system has no security group, so `connections` is
   * unavailable. Use `fromFileSystemAttributes` with a `securityGroup` to
   * control network access to the mount targets.
   */
  public static fromFileSystemArn(scope: Construct, id: string, fileSystemArn: string): IFileSystem {
    return FileSystem.fromFileSystemAttributes(scope, id, { fileSystemArn });
  }

  /**
   * Import an existing file system from its attributes.
   */
  public static fromFileSystemAttributes(scope: Construct, id: string, attrs: FileSystemAttributes): IFileSystem {
    if (!attrs.fileSystemArn && !attrs.fileSystemId) {
      throw new ValidationError(lit`FileSystemImportInvalid`, 'One of fileSystemArn or fileSystemId must be provided', scope);
    }

    class Import extends FileSystemBase {
      public readonly fileSystemArn: string;
      public readonly fileSystemId: string;
      public readonly mountTargetsAvailable: IDependable = new DependencyGroup();
      public readonly grantPrincipal: iam.IPrincipal = new iam.UnknownPrincipal({ resource: this });
      public readonly role = undefined;

      private readonly _connections?: ec2.Connections;

      /**
       * Throws rather than returning an empty `Connections`, which would make
       * `allowDefaultPortFrom` and friends silently do nothing.
       */
      public get connections(): ec2.Connections {
        if (!this._connections) {
          throw new ValidationError(
            lit`FileSystemConnectionsUnavailable`,
            'connections is unavailable on a file system imported without a securityGroup. ' +
            'Import with FileSystem.fromFileSystemAttributes({ ..., securityGroup }) to use it.',
            this);
        }
        return this._connections;
      }

      constructor() {
        super(scope, id);

        if (attrs.fileSystemArn) {
          this.fileSystemArn = attrs.fileSystemArn;
          const resourceName = Arn.extractResourceName(attrs.fileSystemArn, 'file-system');
          // A nested resource name means an invalid file system ARN was passed.
          if (!Token.isUnresolved(resourceName) && resourceName.includes('/')) {
            throw new ValidationError(
              lit`FileSystemArnInvalid`,
              'fileSystemArn must be of the form arn:<partition>:s3files:<region>:<account>:' +
              `file-system/<fileSystemId>, got: '${attrs.fileSystemArn}'`,
              scope);
          }
          this.fileSystemId = resourceName;
        } else {
          this.fileSystemId = attrs.fileSystemId!;
          this.fileSystemArn = Stack.of(scope).formatArn({
            service: 's3files',
            resource: 'file-system',
            resourceName: attrs.fileSystemId,
          });
        }

        this._connections = attrs.securityGroup
          ? new ec2.Connections({
            securityGroups: [attrs.securityGroup],
            defaultPort: ec2.Port.tcp(FileSystem.DEFAULT_PORT),
          })
          : undefined;
      }
    }

    return new Import();
  }

  /**
   * The default port NFS clients use to connect to S3 Files mount targets.
   */
  private static readonly DEFAULT_PORT = 2049;

  /**
   * The CloudFormation maximum for `ImportDataRule.SizeLessThan`, in bytes.
   */
  private static readonly MAX_IMPORT_SIZE_BYTES = 52673613135872;

  /**
   * The service default for `ImportDataRule.SizeLessThan`.
   */
  private static readonly DEFAULT_IMPORT_SIZE = Size.kibibytes(128);

  public readonly fileSystemArn: string;
  public readonly fileSystemId: string;
  public readonly connections: ec2.Connections;
  public readonly mountTargetsAvailable: IDependable;
  public readonly grantPrincipal: iam.IPrincipal;
  /**
   * The IAM role the S3 Files service assumes to access the bucket.
   *
   * Always set on a file system created by this construct. Declared optional to
   * match `IFileSystem`, where an imported file system has no role.
   */
  public readonly role?: iam.IRoleRef;

  /**
   * The AWS account that owns the file system.
   *
   * @attribute
   */
  public readonly fileSystemOwnerId: string;

  /**
   * The time the file system was created.
   *
   * @attribute
   */
  public readonly fileSystemCreationTime: string;

  /**
   * The lifecycle status of the file system.
   *
   * @attribute
   */
  public readonly fileSystemStatus: string;

  /**
   * A message describing the file system's status.
   *
   * @attribute
   */
  public readonly fileSystemStatusMessage: string;

  /**
   * The version number of the most recently applied synchronization configuration.
   *
   * @attribute
   */
  public readonly fileSystemSynchronizationConfigurationLatestVersionNumber: number;

  private readonly _resource: CfnFileSystem;
  private _resourcePolicy?: CfnFileSystemPolicy;
  /**
   * Statements added through `addToResourcePolicy`. Kept separate from any
   * caller-supplied document so that document is never mutated, and merged with
   * it when the policy resolves.
   */
  // `omitEmpty: false` so the box still resolves (and the merge below still
  // runs) when no statement was added through `addToResourcePolicy`.
  private readonly _addedStatements: IArrayBox<iam.PolicyStatement> =
    Box.fromArray<iam.PolicyStatement>([], { omitEmpty: false });
  private _basePolicy?: iam.PolicyDocument;
  private readonly _mountTargetsAvailable = new DependencyGroup();
  /** Availability zones that already have a mount target. */
  private readonly _mountTargetAzs = new Set<string>();
  private readonly _mountTargets: CfnMountTarget[] = [];
  private readonly _defaultIpAddressType?: IpAddressType;

  constructor(scope: Construct, id: string, props: FileSystemProps) {
    super(scope, id);

    this.validateProps(props);

    // Kept separately from `role`: only a role this construct created is known
    // to be a construct in this tree, so only that one can be depended on.
    const createdRole = props.role ? undefined : this.createServiceRole(props);
    const role: iam.IRoleRef & iam.IGrantable = props.role ?? createdRole!;
    this.role = role;
    this.grantPrincipal = role.grantPrincipal;

    const securityGroups = props.vpcConfiguration.securityGroups ?? [
      new ec2.SecurityGroup(this, 'SecurityGroup', {
        vpc: props.vpcConfiguration.vpc,
        description: 'Security group for S3 Files mount targets',
      }),
    ];

    this.connections = new ec2.Connections({
      securityGroups,
      defaultPort: ec2.Port.tcp(FileSystem.DEFAULT_PORT),
    });
    this._defaultIpAddressType = props.vpcConfiguration.ipAddressType;

    this._resource = new CfnFileSystem(this, 'Resource', {
      bucket: props.bucket.bucketArn,
      roleArn: role.roleRef.roleArn,
      kmsKeyId: props.kmsKey?.keyRef.keyArn,
      prefix: props.prefix,
      acceptBucketWarning: props.acceptBucketWarning ?? true,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
      clientToken: props.clientToken,
      synchronizationConfiguration: props.synchronizationConfiguration
        ? this.renderSyncConfig(props.synchronizationConfiguration)
        : undefined,
    });

    // S3 Files checks bucket access while creating the file system, so the
    // role's policies must exist first. Depending on the role construct covers
    // its child policy resources too, which `RoleArn`'s GetAtt does not.
    this._resource.node.addDependency(role);

    const removalPolicy = props.removalPolicy ?? RemovalPolicy.RETAIN;
    this._resource.applyRemovalPolicy(removalPolicy);

    // S3 Files uses the role for as long as the file system runs, to sync it
    // with the bucket. A retained file system whose role was deleted with the
    // stack stops syncing, so the role we create follows the file system.
    if (createdRole) {
      createdRole.applyRemovalPolicy(removalPolicy);
      const defaultPolicy = createdRole.node.tryFindChild('DefaultPolicy') as iam.Policy | undefined;
      (defaultPolicy?.node.defaultChild as CfnResource | undefined)?.applyRemovalPolicy(removalPolicy);
    }

    // Use `ref` (rather than the `FileSystemArn` attribute) for the ARN. `ref`
    // resolves to the file system ARN (its primary identifier) and matches the
    // token the L1 `fileSystemRef` exposes, which downstream reflection (e.g.
    // `lambda.FileSystem.fromS3FilesAccessPoint`) relies on to locate the file system.
    this.fileSystemArn = this._resource.ref;
    this.fileSystemId = this._resource.attrFileSystemId;
    this.fileSystemOwnerId = this._resource.attrOwnerId;
    this.fileSystemCreationTime = this._resource.attrCreationTime;
    this.fileSystemStatus = this._resource.attrStatus;
    this.fileSystemStatusMessage = this._resource.attrStatusMessage;
    this.fileSystemSynchronizationConfigurationLatestVersionNumber =
      this._resource.attrSynchronizationConfigurationLatestVersionNumber;

    // Create a mount target per selected subnet.
    const subnets = props.vpcConfiguration.vpc.selectSubnets(props.vpcConfiguration.vpcSubnets).subnets;
    this.mountTargetsAvailable = this._mountTargetsAvailable;
    subnets.forEach((subnet, index) => {
      // Prefer the subnet's node id, which keeps the logical id stable and
      // independent of the order of the selection. When that id is a token its
      // text varies between synths, so fall back to the subnet's position,
      // which is fixed for a given selection.
      const subnetUniqueId = Token.isUnresolved(subnet.node.id) ? `${index}` : subnet.node.id;
      this.addMountTarget(`MountTarget-${subnetUniqueId}`, { subnet });
    });

    // File system policy. Create the resource whenever a document is passed,
    // even an empty one: the document is read again at resolve time, so the
    // caller may still add statements to it. Deciding here would drop those
    // silently. An empty document at synth is reported by the validation below.
    this._basePolicy = props.fileSystemPolicy;
    if (props.fileSystemPolicy) {
      this.createResourcePolicy();
    }

    // A resource-based policy must name a principal. Without this the statement
    // synthesizes cleanly and only fails when CloudFormation deploys it.
    //
    // Resources are skipped: the policy attaches to one file system, so its
    // resource is implicit and statements routinely omit it.
    const policyValidation: iam.ResourcePolicyValidationOptions = { skipResourceValidation: true };
    this.node.addValidation({
      validate: () => {
        this.warnOnPublicAccess();
        return [
          // `Policy` is required on the L1, so an empty document renders a
          // resource CloudFormation rejects at deploy. Say so at synth.
          ...(this._resourcePolicy && this.isResourcePolicyEmpty()
            ? ['fileSystemPolicy is empty. Add a statement to it, or to addToResourcePolicy(), or omit the property.']
            : []),
          ...(this._basePolicy?.validateForResourcePolicy(policyValidation) ?? []),
          ...new iam.PolicyDocument({
            statements: [...this._addedStatements],
          }).validateForResourcePolicy(policyValidation),
        ];
      },
    });

    Object.defineProperty(this, FILE_SYSTEM_SYMBOL, { value: true });
  }

  /**
   * Add a mount target to this file system.
   *
   * S3 Files allows only one mount target per Availability Zone, so a subnet in
   * an Availability Zone that already has one is rejected at synth time.
   */
  public addMountTarget(id: string, options: MountTargetOptions): MountTarget {
    // Compare the raw `availabilityZone` values. Two subnets with the same
    // value — whether a concrete AZ or the identical unresolved token — are in
    // the same AZ, which S3 Files rejects. Distinct tokens that happen to
    // resolve to the same AZ can't be detected at synth time.
    const az = tryGetAvailabilityZone(options.subnet);
    if (az !== undefined) {
      if (this._mountTargetAzs.has(az)) {
        throw new ValidationError(
          lit`DuplicateMountTargetAz`,
          `Only one mount target is allowed per Availability Zone, but '${az}' already has one`,
          this);
      }
      this._mountTargetAzs.add(az);
    }

    // Concrete groups, not a deferred list: `lambda.FileSystem.fromS3FilesAccessPoint`
    // resolves the mount target's security groups by matching these entries
    // against each CfnSecurityGroup's `attrGroupId`, and silently attaches no
    // NFS ingress when it can't find a match. A deferred value never matches.
    const mountTarget = super.addMountTarget(id, {
      ...options,
      ipAddressType: options.ipAddressType ?? this._defaultIpAddressType,
    });
    // Only track mount targets that follow the file system's groups;
    // `addSecurityGroup` must leave deliberately scoped ones alone.
    if (options.securityGroups === undefined) {
      this._mountTargets.push(mountTarget._cfnMountTarget);
    }
    this._mountTargetsAvailable.add(mountTarget);
    return mountTarget;
  }

  /**
   * Attach an additional security group to this file system and to the mount
   * targets that follow its groups.
   *
   * Use this rather than `connections.addSecurityGroup()`, which updates only
   * the `connections` object and leaves the mount targets untouched.
   *
   * Mount targets given their own `securityGroups` through `addMountTarget()`,
   * and any built directly with `new MountTarget(...)`, are left alone. Use
   * `mountTarget.connections` for those.
   *
   * @param securityGroup the group to attach [disable-awslint:prefer-ref-interface] passed to
   * `ec2.Connections.addSecurityGroup`, which requires `ISecurityGroup`.
   */
  public addSecurityGroup(securityGroup: ec2.ISecurityGroup): void {
    if (this.connections.securityGroups.includes(securityGroup)) {
      return;
    }
    this.connections.addSecurityGroup(securityGroup);
    for (const mountTarget of this._mountTargets) {
      const existing = mountTarget.securityGroups ?? [];
      if (existing.includes(securityGroup.securityGroupId)) continue;
      mountTarget.securityGroups = [...existing, securityGroup.securityGroupId];
    }
  }

  public addToResourcePolicy(statement: iam.PolicyStatement): iam.AddToResourcePolicyResult {
    this._addedStatements.push(statement);
    if (!this._resourcePolicy) {
      this.createResourcePolicy();
    }
    return { statementAdded: true, policyDependable: this._resourcePolicy };
  }

  private isResourcePolicyEmpty(): boolean {
    return (this._basePolicy === undefined || this._basePolicy.isEmpty) && this._addedStatements.length === 0;
  }

  /**
   * Warn when the file system policy grants mount access to any principal with
   * nothing narrowing it. Within an account an `Allow` in this policy is enough
   * on its own, so such a statement opens the file system to every principal
   * that can reach a mount target.
   */
  private warnOnPublicAccess(): void {
    const statements = [
      ...((this._basePolicy?.toJSON()?.Statement ?? []) as any[]),
      ...((this._addedStatements.length > 0
        ? new iam.PolicyDocument({ statements: [...this._addedStatements] }).toJSON()?.Statement ?? []
        : []) as any[]),
    ];

    for (const statement of statements) {
      if (statement?.Effect !== 'Allow') continue;
      // Only a condition on the caller narrows who can mount. The condition
      // keys S3 Files supports on the Client* actions — s3files:AccessPointArn,
      // s3files:AccessedViaMountTarget, s3files:AccessedViaRegionalEndpoint and
      // aws:ResourceTag/* — restrict how the file system is reached, not by whom.
      if (narrowsPrincipal(statement.Condition)) continue;
      const principal = statement.Principal;
      // NotPrincipal on an Allow grants every principal except those named.
      const isWildcard = statement.NotPrincipal !== undefined
        || principal === '*'
        || principal?.AWS === '*'
        || (Array.isArray(principal?.AWS) && principal.AWS.includes('*'));
      if (isWildcard) {
        Annotations.of(this).addWarningV2(
          '@aws-cdk/aws-s3files-alpha:publicFileSystemPolicy',
          'The file system policy allows any principal without a condition on the caller. An Allow in this ' +
          'policy grants access on its own, so every principal that can reach a mount target can mount the ' +
          'file system. Name the principals you intend to allow, or add a condition on the caller such as ' +
          'aws:PrincipalAccount or aws:PrincipalOrgID. Conditions such as s3files:AccessPointArn restrict how ' +
          'the file system is reached, not who may reach it.',
        );
        return;
      }
    }
  }

  /**
   * S3 Files requires a versioned bucket and rejects the file system at deploy
   * otherwise. Only buckets this app defines can be checked: an imported
   * bucket's versioning is unknown, and a token could resolve either way.
   */
  private validateBucketVersioning(bucket: s3.IBucket): void {
    const cfnBucket = bucket.node.defaultChild;
    if (!(cfnBucket instanceof s3.CfnBucket)) return;

    const versioning = cfnBucket.versioningConfiguration;
    if (versioning === undefined) {
      throw new ValidationError(
        lit`BucketVersioningRequired`,
        'S3 Files requires a versioned bucket. Create it with `new s3.Bucket(this, \'Bucket\', { versioned: true })`.',
        this);
    }

    if (Token.isUnresolved(versioning)) return;
    const status = (versioning as s3.CfnBucket.VersioningConfigurationProperty).status;
    if (Token.isUnresolved(status)) return;
    if (status !== 'Enabled') {
      throw new ValidationError(
        lit`BucketVersioningRequired`,
        `S3 Files requires a versioned bucket, but the bucket's versioning status is '${status}'.`,
        this);
    }
  }

  private renderSyncConfig(config: SynchronizationConfiguration): CfnFileSystem.SynchronizationConfigurationProperty {
    return {
      importDataRules: config.importDataRules.map(rule => ({
        prefix: rule.prefix,
        sizeLessThan: (rule.sizeLessThan ?? FileSystem.DEFAULT_IMPORT_SIZE).toBytes(),
        trigger: rule.trigger ?? ImportDataRuleTrigger.ON_DIRECTORY_FIRST_ACCESS,
      })),
      expirationDataRules: [{
        daysAfterLastAccess: config.dataExpiration.toDays(),
      }],
    };
  }

  private createResourcePolicy(): void {
    this._resourcePolicy = new CfnFileSystemPolicy(this, 'Policy', {
      fileSystemId: this.fileSystemId,
      // Merge at resolve time, reading the caller's document as it stands then
      // rather than copying or modifying it. The merged statements go back
      // through a PolicyDocument so that `PolicyDocument.resolve()` runs over
      // them: without it sids are not assigned, `minimize` and the
      // `@aws-cdk/aws-iam:minimizePolicies` flag do not merge statements, and
      // duplicates are not removed.
      policy: this._addedStatements.derive(added => {
        const base = this._basePolicy?.toJSON();
        const extra = added && added.length > 0
          ? new iam.PolicyDocument({ statements: [...added] }).toJSON()
          : undefined;
        // Nothing added: hand back the caller's own document so its
        // `assignSids` and `minimize` settings survive.
        if (extra === undefined) return this._basePolicy;
        if (base === undefined) return new iam.PolicyDocument({ statements: [...added!] });
        // Merging loses the caller document's assignSids/minimize settings:
        // PolicyDocument exposes no way to read them back.
        return iam.PolicyDocument.fromJson({
          ...base,
          Statement: [...(base.Statement ?? []), ...(extra.Statement ?? [])],
        });
      }),
    });
  }

  private createServiceRole(props: FileSystemProps): iam.Role {
    const role = new iam.Role(this, 'ServiceRole', {
      assumedBy: new iam.ServicePrincipal('elasticfilesystem.amazonaws.com', {
        conditions: {
          StringEquals: {
            'aws:SourceAccount': Stack.of(this).account,
          },
          ArnLike: {
            'aws:SourceArn': Stack.of(this).formatArn({
              service: 's3files',
              resource: 'file-system',
              resourceName: '*',
            }),
          },
        },
      }),
    });

    // Restrict bucket access to the account that owns the bucket, per the
    // S3 Files IAM prerequisites.
    const bucketAccountCondition = {
      StringEquals: {
        'aws:ResourceAccount': props.bucket.env.account,
      },
    };

    // Bucket-level permissions. S3 Files requires S3 Versioning on the bucket.
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        's3:ListBucket',
        's3:ListBucketVersions',
        's3:GetBucketLocation',
      ],
      resources: [props.bucket.bucketArn],
      conditions: bucketAccountCondition,
    }));

    // Object-level permissions. The wildcards match the S3 Files prerequisite
    // policy and cover the versioned and tagging variants the service uses.
    // Scope to the configured prefix when one is provided.
    const objectResource = props.prefix !== undefined
      ? props.bucket.arnForObjects(`${props.prefix}*`)
      : props.bucket.arnForObjects('*');
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        's3:AbortMultipartUpload',
        's3:DeleteObject*',
        's3:GetObject*',
        's3:List*',
        's3:PutObject*',
      ],
      resources: [objectResource],
      conditions: bucketAccountCondition,
    }));

    role.addToPolicy(new iam.PolicyStatement({
      sid: 'EventBridgeManage',
      actions: [
        'events:DeleteRule',
        'events:DisableRule',
        'events:EnableRule',
        'events:PutRule',
        'events:PutTargets',
        'events:RemoveTargets',
      ],
      resources: [
        Stack.of(this).formatArn({
          service: 'events',
          resource: 'rule',
          resourceName: 'DO-NOT-DELETE-S3-Files*',
          region: '*',
          account: '*',
        }),
      ],
      conditions: {
        StringEquals: { 'events:ManagedBy': 'elasticfilesystem.amazonaws.com' },
      },
    }));

    role.addToPolicy(new iam.PolicyStatement({
      sid: 'EventBridgeRead',
      actions: [
        'events:DescribeRule',
        'events:ListRuleNamesByTarget',
        'events:ListRules',
        'events:ListTargetsByRule',
      ],
      resources: [
        Stack.of(this).formatArn({
          service: 'events',
          resource: 'rule',
          resourceName: '*',
          region: '*',
          account: '*',
        }),
      ],
    }));

    // Grant the bucket's own SSE-KMS key (if any). Without it
    // s3:HeadObject/GetObject fail with access denied when the bucket is
    // encrypted with a customer-managed key.
    //
    // The file system's own `kmsKey` deliberately does not appear here: it is
    // not used through S3, so the `kms:ViaService` and S3 encryption context
    // conditions below could never match it. The prerequisite policy grants
    // only the bucket's key.
    if (props.bucket.encryptionKey) {
      role.addToPolicy(new iam.PolicyStatement({
        actions: [
          'kms:GenerateDataKey',
          'kms:Encrypt',
          'kms:Decrypt',
          'kms:ReEncryptFrom',
          'kms:ReEncryptTo',
        ],
        resources: [props.bucket.encryptionKey.keyArn],
        conditions: {
          // The encryption context pins the key use to this bucket. S3 sets it
          // to the object ARN, or to the bucket ARN when S3 Bucket Keys are
          // enabled, so both forms are listed.
          StringLike: {
            'kms:ViaService': 's3.*.amazonaws.com',
            'kms:EncryptionContext:aws:s3:arn': [
              props.bucket.bucketArn,
              objectResource,
            ],
          },
        },
      }));
    }

    return role;
  }

  private validateProps(props: FileSystemProps): void {
    this.validateBucketVersioning(props.bucket);

    // The file system prefix must end with '/' (or be empty) to denote a
    // directory. Skip validation for unresolved tokens.
    if (props.prefix !== undefined && !Token.isUnresolved(props.prefix)
      && props.prefix !== '' && !props.prefix.endsWith('/')) {
      throw new ValidationError(lit`PrefixInvalid`, `prefix must be empty or end with '/': '${props.prefix}'`, this);
    }

    if (props.synchronizationConfiguration) {
      const { importDataRules, dataExpiration } = props.synchronizationConfiguration;

      if (importDataRules.length < 1 || importDataRules.length > 10) {
        throw new ValidationError(lit`ImportDataRulesCountInvalid`, 'importDataRules must contain between 1 and 10 rules', this);
      }

      // Every rule's prefix must sit under the file system's own prefix, and
      // exactly one rule must cover that prefix itself. The service rejects
      // anything else with "Prefix must start with the file system prefix".
      const fileSystemPrefix = props.prefix !== undefined && !Token.isUnresolved(props.prefix)
        ? props.prefix
        : undefined;

      let rootRules = 0;
      for (const rule of importDataRules) {
        if (!Token.isUnresolved(rule.prefix)) {
          if (rule.prefix !== '' && !rule.prefix.endsWith('/')) {
            throw new ValidationError(lit`ImportDataRulePrefixInvalid`, `importDataRule prefix must be empty or end with '/': '${rule.prefix}'`, this);
          }
          if (fileSystemPrefix !== undefined) {
            if (!rule.prefix.startsWith(fileSystemPrefix)) {
              throw new ValidationError(
                lit`ImportDataRulePrefixOutsideFileSystem`,
                `importDataRule prefix must start with the file system prefix '${fileSystemPrefix}', got: '${rule.prefix}'`,
                this);
            }
            if (rule.prefix === fileSystemPrefix) {
              rootRules++;
            }
          } else if (rule.prefix === '') {
            rootRules++;
          }
        }

        const bytes = (rule.sizeLessThan ?? FileSystem.DEFAULT_IMPORT_SIZE).toBytes();
        if (!Token.isUnresolved(bytes) && bytes > FileSystem.MAX_IMPORT_SIZE_BYTES) {
          throw new ValidationError(
            lit`ImportDataRuleSizeInvalid`,
            `importDataRule sizeLessThan must not exceed ${FileSystem.MAX_IMPORT_SIZE_BYTES} bytes, got: ${bytes}`,
            this);
        }
      }

      // Skip when any prefix is a token, including the file system's own:
      // without it the rules are compared against the wrong root.
      const allPrefixesResolved = (props.prefix === undefined || !Token.isUnresolved(props.prefix))
        && importDataRules.every(rule => !Token.isUnresolved(rule.prefix));
      if (allPrefixesResolved && rootRules !== 1) {
        const expected = fileSystemPrefix ?? '';
        throw new ValidationError(
          lit`ImportDataRuleRootMissing`,
          `importDataRules must contain exactly one rule with the file system's own prefix '${expected}', got ${rootRules}`,
          this);
      }

      // Only range-check resolved values. `toDays` guards against fractional
      // days but not against token-based durations, so skip the bound check
      // when the value is unresolved.
      const days = dataExpiration.toDays();
      if (!Token.isUnresolved(days) && (days < 1 || days > 365)) {
        throw new ValidationError(lit`DataExpirationInvalid`, 'dataExpiration must be between 1 and 365 days', this);
      }
    }
  }
}

/**
 * Whether a statement's conditions restrict which principal may call, as
 * opposed to how the file system is reached.
 */
function narrowsPrincipal(condition: any): boolean {
  if (condition === undefined) return false;
  const principalKeys = [
    'aws:principalarn', 'aws:principalaccount', 'aws:principalorgid',
    'aws:principalorgpaths', 'aws:principaltag', 'aws:principalistype',
    'aws:principalservicename', 'aws:userid', 'aws:username', 'aws:sourcearn',
    'aws:sourceaccount', 'aws:sourceorgid', 'aws:sourceorgpaths',
  ];
  for (const [operator, operands] of Object.entries(condition as Record<string, any>)) {
    const op = operator.toLowerCase();
    // Negated, IfExists and Null operators all let through callers the key does
    // not name, so they narrow nothing.
    if (op.includes('not') || op.endsWith('ifexists') || op === 'null') continue;
    for (const [key, value] of Object.entries(operands ?? {})) {
      const k = key.toLowerCase();
      if (!principalKeys.some(p => k === p || k.startsWith(`${p}/`))) continue;
      // A wildcard in the value matches any caller.
      const values = Array.isArray(value) ? value : [value];
      if (values.every(v => typeof v === 'string' && !v.includes('*') && !v.includes('?'))) return true;
    }
  }
  return false;
}

/**
 * Subnets created by `ec2.Subnet.fromSubnetId()` have no availability zone and
 * throw when it is read. Treat the zone as unknown instead of surfacing an
 * unrelated `aws-ec2` error.
 */
function tryGetAvailabilityZone(subnet: ec2.ISubnet): string | undefined {
  try {
    return subnet.availabilityZone;
  } catch {
    return undefined;
  }
}
