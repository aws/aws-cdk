import { Arn, type Duration, type IResource, RemovalPolicy, Resource, type Size, Stack, Token, ValidationError } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as kms from 'aws-cdk-lib/aws-kms';
import type * as s3 from 'aws-cdk-lib/aws-s3';
import { CfnFileSystem, CfnMountTarget, CfnFileSystemPolicy } from 'aws-cdk-lib/aws-s3files';
import type { IFileSystemRef, FileSystemReference } from 'aws-cdk-lib/aws-s3files';
import { Box, type IArrayBox, lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import { type Construct, DependencyGroup, type IDependable } from 'constructs';
import { AccessPoint } from './access-point';
import type { AccessPointOptions } from './access-point';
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
   * Security group for the mount targets in this VPC.
   *
   * @default - a new security group is created
   */
  readonly securityGroup?: ec2.ISecurityGroup;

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
   * Must be empty (matches all objects) or end with '/'.
   */
  readonly prefix: string;

  /**
   * Maximum object size to import.
   * Objects larger than this are not imported.
   * Must not exceed 52,673,613,135,872 bytes (about 47.9 TiB), the CloudFormation maximum.
   * `Size.tebibytes(47)` stays within that bound and effectively imports all objects.
   */
  readonly sizeLessThan: Size;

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
   * Must contain between 1 and 10 rules. Each rule's prefix
   * must be empty or end with '/'.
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
   */
  readonly bucket: s3.IBucket;

  /**
   * VPC configuration for mount targets.
   */
  readonly vpcConfiguration: VpcConfiguration;

  /**
   * IAM role assumed by the S3 Files service to access the bucket on behalf of the file system.
   *
   * @default - a new role is created with required policies
   */
  readonly role?: iam.IRole;

  /**
   * The KMS key used to encrypt the file system.
   *
   * @default - a service-owned key is used to encrypt the file system
   */
  readonly kmsKey?: kms.IKeyRef;

  /**
   * Whether to acknowledge the S3 Files bucket-sharing warning on your behalf.
   *
   * Enabling S3 Files on a bucket with a very large number of objects triggers a
   * one-time import that can take a long time and incur request costs.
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
   * S3 key prefix to scope the file system to within the bucket.
   *
   * @default - the entire bucket
   */
  readonly prefix?: string;

  /**
   * Synchronization configuration controlling data import and expiration.
   *
   * @default - no synchronization configuration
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
   * @default RemovalPolicy.RETAIN
   */
  readonly removalPolicy?: RemovalPolicy;
}

/**
 * Properties that describe an existing S3 Files file system.
 */
export interface FileSystemAttributes {
  /**
   * The security group of the file system.
   */
  readonly securityGroup: ec2.ISecurityGroup;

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
  readonly role?: iam.IRole;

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
   * Add a statement to the policy of the role the S3 Files service assumes.
   *
   * Does nothing when the role is not available, which is the case for an
   * imported file system.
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
  public abstract readonly role?: iam.IRole;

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
    this.role?.addToPrincipalPolicy(statement);
  }

  public addAccessPoint(id: string, options: AccessPointOptions = {}): AccessPoint {
    return new AccessPoint(this, id, {
      fileSystem: this,
      ...options,
    });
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

/**
 * An S3 Files FileSystem.
 *
 * @resource AWS::S3Files::FileSystem
 */
export class FileSystem extends FileSystemBase {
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
      public readonly connections: ec2.Connections;
      public readonly mountTargetsAvailable: IDependable = new DependencyGroup();
      public readonly grantPrincipal: iam.IPrincipal = new iam.UnknownPrincipal({ resource: this });
      public readonly role = undefined;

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

        this.connections = new ec2.Connections({
          securityGroups: [attrs.securityGroup],
          defaultPort: ec2.Port.tcp(FileSystem.DEFAULT_PORT),
        });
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
  public readonly role?: iam.IRole;

  /**
   * The AWS account that owns the file system.
   *
   * @attribute
   */
  public readonly ownerId: string;

  /**
   * The time the file system was created.
   *
   * @attribute
   */
  public readonly creationTime: string;

  private readonly _resource: CfnFileSystem;
  private _resourcePolicy?: CfnFileSystemPolicy;
  /**
   * Statements added through `addToResourcePolicy`. Kept separate from any
   * caller-supplied document so that document is never mutated, and merged with
   * it when the policy resolves.
   */
  private readonly _addedStatements: IArrayBox<iam.PolicyStatement> = Box.fromArray<iam.PolicyStatement>([], { omitEmpty: false });
  private _basePolicy?: iam.PolicyDocument;
  private readonly _mountTargetsAvailable = new DependencyGroup();

  constructor(scope: Construct, id: string, props: FileSystemProps) {
    super(scope, id);

    this.validateProps(props);

    const role = props.role ?? this.createServiceRole(props);
    this.role = role;
    this.grantPrincipal = role.grantPrincipal;

    const securityGroup = props.vpcConfiguration.securityGroup ?? new ec2.SecurityGroup(this, 'SecurityGroup', {
      vpc: props.vpcConfiguration.vpc,
      description: 'Security group for S3 Files mount targets',
    });

    this.connections = new ec2.Connections({
      securityGroups: [securityGroup],
      defaultPort: ec2.Port.tcp(FileSystem.DEFAULT_PORT),
    });

    this._resource = new CfnFileSystem(this, 'Resource', {
      bucket: props.bucket.bucketArn,
      roleArn: role.roleArn,
      kmsKeyId: props.kmsKey?.keyRef.keyArn,
      prefix: props.prefix,
      acceptBucketWarning: props.acceptBucketWarning ?? true,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
      synchronizationConfiguration: props.synchronizationConfiguration
        ? this.renderSyncConfig(props.synchronizationConfiguration)
        : undefined,
    });

    // S3 Files checks bucket access while creating the file system, so the
    // role's policies must exist first. Depending on the role construct covers
    // its child policy resources too.
    this._resource.node.addDependency(role);

    this._resource.applyRemovalPolicy(props.removalPolicy ?? RemovalPolicy.RETAIN);

    // Use `ref` (rather than the `FileSystemArn` attribute) for the ARN. `ref`
    // resolves to the file system ARN (its primary identifier) and matches the
    // token the L1 `fileSystemRef` exposes, which downstream reflection (e.g.
    // `lambda.FileSystem.fromS3FilesAccessPoint`) relies on to locate the file system.
    this.fileSystemArn = this._resource.ref;
    this.fileSystemId = this._resource.attrFileSystemId;
    this.ownerId = this._resource.attrOwnerId;
    this.creationTime = this._resource.attrCreationTime;

    // Create mount targets. S3 Files allows only one mount target per
    // Availability Zone, so reject a subnet selection with two subnets in the
    // same AZ early rather than failing at deploy time.
    const subnets = props.vpcConfiguration.vpc.selectSubnets(props.vpcConfiguration.vpcSubnets).subnets;
    // Compare the raw `availabilityZone` values. Two subnets with the same
    // value — whether a concrete AZ or the identical unresolved token — are in
    // the same AZ, which S3 Files rejects. Distinct tokens that happen to
    // resolve to the same AZ can't be detected at synth time.
    const seenAzs = new Set<string>();
    subnets.forEach((subnet, index) => {
      const az = tryGetAvailabilityZone(subnet);
      if (az !== undefined) {
        if (seenAzs.has(az)) {
          throw new ValidationError(
            lit`DuplicateMountTargetAz`,
            'Only one mount target is allowed per Availability Zone, but the subnet selection includes multiple subnets in the same Availability Zone',
            this);
        }
        seenAzs.add(az);
      }
      // Prefer the subnet's node id, which keeps the logical id stable and
      // independent of the order of the selection. When that id is a token its
      // text varies between synths, so fall back to the subnet's position,
      // which is fixed for a given selection.
      const subnetUniqueId = Token.isUnresolved(subnet.node.id) ? `${index}` : subnet.node.id;
      const mountTarget = new CfnMountTarget(this, `MountTarget-${subnetUniqueId}`, {
        fileSystemId: this.fileSystemId,
        subnetId: subnet.subnetId,
        securityGroups: [securityGroup.securityGroupId],
        ipAddressType: props.vpcConfiguration.ipAddressType,
      });
      this._mountTargetsAvailable.add(mountTarget);
    });
    this.mountTargetsAvailable = this._mountTargetsAvailable;

    // File system policy
    this._basePolicy = props.fileSystemPolicy;
    if (props.fileSystemPolicy) {
      this.createResourcePolicy();
    }
  }

  public addToResourcePolicy(statement: iam.PolicyStatement): iam.AddToResourcePolicyResult {
    this._addedStatements.push(statement);
    if (!this._resourcePolicy) {
      this.createResourcePolicy();
    }
    return { statementAdded: true, policyDependable: this._resourcePolicy };
  }

  private renderSyncConfig(config: SynchronizationConfiguration): CfnFileSystem.SynchronizationConfigurationProperty {
    return {
      importDataRules: config.importDataRules.map(rule => ({
        prefix: rule.prefix,
        sizeLessThan: rule.sizeLessThan.toBytes(),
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
      // rather than copying or modifying it.
      policy: this._addedStatements.derive(added => {
        const base = this._basePolicy?.toJSON();
        const extra = added && added.length > 0
          ? new iam.PolicyDocument({ statements: [...added] }).toJSON()
          : undefined;
        if (base === undefined) return extra;
        if (extra === undefined) return base;
        return {
          ...base,
          Statement: [...(base.Statement ?? []), ...(extra.Statement ?? [])],
        };
      }),
    });
  }

  private createServiceRole(props: FileSystemProps): iam.IRole {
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

      let rootRules = 0;
      for (const rule of importDataRules) {
        if (!Token.isUnresolved(rule.prefix)) {
          if (rule.prefix !== '' && !rule.prefix.endsWith('/')) {
            throw new ValidationError(lit`ImportDataRulePrefixInvalid`, `importDataRule prefix must be empty or end with '/': '${rule.prefix}'`, this);
          }
          if (rule.prefix === '') {
            rootRules++;
          }
        }

        const bytes = rule.sizeLessThan.toBytes();
        if (!Token.isUnresolved(bytes) && bytes > FileSystem.MAX_IMPORT_SIZE_BYTES) {
          throw new ValidationError(
            lit`ImportDataRuleSizeInvalid`,
            `importDataRule sizeLessThan must not exceed ${FileSystem.MAX_IMPORT_SIZE_BYTES} bytes, got: ${bytes}`,
            this);
        }
      }

      // S3 Files requires exactly one rule covering the root of the bucket.
      // Skip when any prefix is a token, since those can't be compared.
      const allPrefixesResolved = importDataRules.every(rule => !Token.isUnresolved(rule.prefix));
      if (allPrefixesResolved && rootRules !== 1) {
        throw new ValidationError(
          lit`ImportDataRuleRootMissing`,
          `importDataRules must contain exactly one rule with the root prefix '', got ${rootRules}`,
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
