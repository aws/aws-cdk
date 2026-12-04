import { Arn, type Duration, type IResource, Names, RemovalPolicy, Resource, type Size, Stack, Token, ValidationError } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as kms from 'aws-cdk-lib/aws-kms';
import type * as s3 from 'aws-cdk-lib/aws-s3';
import { CfnFileSystem, CfnMountTarget, CfnFileSystemPolicy } from 'aws-cdk-lib/aws-s3files';
import type { IFileSystemRef, FileSystemReference } from 'aws-cdk-lib/aws-s3files';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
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
   * Use `Size.tebibytes(48)` to effectively import all objects.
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
  readonly kmsKey?: kms.IKey;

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

  /**
   * The principal to grant permissions to. This is the IAM role the S3 Files
   * service assumes to access the bucket on behalf of the file system.
   */
  public abstract readonly grantPrincipal: iam.IPrincipal;

  public get fileSystemRef(): FileSystemReference {
    return { fileSystemArn: this.fileSystemArn };
  }

  public readonly grants = FileSystemGrants.fromFileSystem(this);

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

  public readonly fileSystemArn: string;
  public readonly fileSystemId: string;
  public readonly connections: ec2.Connections;
  public readonly mountTargetsAvailable: IDependable;
  public readonly grantPrincipal: iam.IPrincipal;

  private readonly _resource: CfnFileSystem;
  private _resourcePolicy?: CfnFileSystemPolicy;
  private readonly _policyDocument: iam.PolicyDocument;
  private readonly _mountTargetsAvailable = new DependencyGroup();

  constructor(scope: Construct, id: string, props: FileSystemProps) {
    super(scope, id, {
      physicalName: id,
    });

    this.validateProps(props);

    const role = props.role ?? this.createServiceRole(props);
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
      kmsKeyId: props.kmsKey?.keyArn,
      prefix: props.prefix,
      acceptBucketWarning: true,
      synchronizationConfiguration: props.synchronizationConfiguration
        ? this.renderSyncConfig(props.synchronizationConfiguration)
        : undefined,
    });

    this._resource.applyRemovalPolicy(props.removalPolicy ?? RemovalPolicy.RETAIN);

    // Use `ref` (rather than the `FileSystemArn` attribute) for the ARN. `ref`
    // resolves to the file system ARN (its primary identifier) and matches the
    // token the L1 `fileSystemRef` exposes, which downstream reflection (e.g.
    // `lambda.FileSystem.fromS3FilesAccessPoint`) relies on to locate the file system.
    this.fileSystemArn = this._resource.ref;
    this.fileSystemId = this._resource.attrFileSystemId;

    // Create mount targets. S3 Files allows only one mount target per
    // Availability Zone, so reject a subnet selection with two subnets in the
    // same AZ early rather than failing at deploy time.
    const subnets = props.vpcConfiguration.vpc.selectSubnets(props.vpcConfiguration.vpcSubnets).subnets;
    // Compare the raw `availabilityZone` values. Two subnets with the same
    // value — whether a concrete AZ or the identical unresolved token — are in
    // the same AZ, which S3 Files rejects. Distinct tokens that happen to
    // resolve to the same AZ can't be detected at synth time.
    const seenAzs = new Set<string>();
    for (const subnet of subnets) {
      if (seenAzs.has(subnet.availabilityZone)) {
        throw new ValidationError(
          lit`DuplicateMountTargetAz`,
          'Only one mount target is allowed per Availability Zone, but the subnet selection includes multiple subnets in the same Availability Zone',
          this);
      }
      seenAzs.add(subnet.availabilityZone);
      // An imported subnet can have a token for its node id, which would make
      // the construct id (and so the logical id) unstable and able to collide.
      const subnetUniqueId = Token.isUnresolved(subnet.node.id)
        ? Names.uniqueResourceName(subnet, { maxLength: 16 })
        : subnet.node.id;
      const mountTarget = new CfnMountTarget(this, `MountTarget-${subnetUniqueId}`, {
        fileSystemId: this.fileSystemId,
        subnetId: subnet.subnetId,
        securityGroups: [securityGroup.securityGroupId],
        ipAddressType: props.vpcConfiguration.ipAddressType,
      });
      this._mountTargetsAvailable.add(mountTarget);
    }
    this.mountTargetsAvailable = this._mountTargetsAvailable;

    // File system policy
    this._policyDocument = props.fileSystemPolicy ?? new iam.PolicyDocument();
    if (props.fileSystemPolicy) {
      this.createResourcePolicy();
    }
  }

  public addToResourcePolicy(statement: iam.PolicyStatement): iam.AddToResourcePolicyResult {
    this._policyDocument.addStatements(statement);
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
      policy: this._policyDocument,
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

    // Object-level permissions, including versioning, tagging and multipart
    // uploads. Scope to the configured prefix when one is provided.
    const objectResource = props.prefix !== undefined
      ? props.bucket.arnForObjects(`${props.prefix}*`)
      : props.bucket.arnForObjects('*');
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        's3:GetObject',
        's3:GetObjectVersion',
        's3:GetObjectTagging',
        's3:GetObjectVersionTagging',
        's3:PutObject',
        's3:PutObjectTagging',
        's3:DeleteObject',
        's3:DeleteObjectVersion',
        's3:DeleteObjectTagging',
        's3:DeleteObjectVersionTagging',
        's3:ListMultipartUploadParts',
        's3:AbortMultipartUpload',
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

    // Grant KMS permissions for every key the service must use to read/write
    // objects. This includes the bucket's own SSE-KMS key (if any) — without it
    // s3:HeadObject/GetObject fail with access denied when the bucket is
    // encrypted with a customer-managed key — as well as any explicitly provided
    // file system key.
    const kmsKeyArns = new Set<string>();
    if (props.bucket.encryptionKey) {
      kmsKeyArns.add(props.bucket.encryptionKey.keyArn);
    }
    if (props.kmsKey) {
      kmsKeyArns.add(props.kmsKey.keyArn);
    }
    if (kmsKeyArns.size > 0) {
      role.addToPolicy(new iam.PolicyStatement({
        actions: [
          'kms:GenerateDataKey',
          'kms:Encrypt',
          'kms:Decrypt',
          'kms:ReEncryptFrom',
          'kms:ReEncryptTo',
        ],
        resources: Array.from(kmsKeyArns),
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

      for (const rule of importDataRules) {
        if (!Token.isUnresolved(rule.prefix) && rule.prefix !== '' && !rule.prefix.endsWith('/')) {
          throw new ValidationError(lit`ImportDataRulePrefixInvalid`, `importDataRule prefix must be empty or end with '/': '${rule.prefix}'`, this);
        }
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
