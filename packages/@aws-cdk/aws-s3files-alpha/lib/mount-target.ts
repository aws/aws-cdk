import { type IResource, Resource, ValidationError } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { CfnMountTarget } from 'aws-cdk-lib/aws-s3files';
import type { IFileSystemRef, IMountTargetRef, MountTargetReference } from 'aws-cdk-lib/aws-s3files';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { IpAddressType } from './file-system';

/**
 * Options shared by `MountTargetOptions` and `MountTargetProps`.
 *
 * `securityGroups` is deliberately not here: it is optional on
 * `MountTargetOptions`, where `addMountTarget()` supplies the file system's
 * groups, and required on `MountTargetProps`, where nothing can default it.
 */
export interface MountTargetCommonOptions {
  /**
   * The subnet to place the mount target in.
   *
   * S3 Files allows only one mount target per Availability Zone.
   * `fileSystem.addMountTarget()` enforces this; constructing `MountTarget`
   * directly does not, since the file system's other mount targets may live
   * outside this app.
   *
   * [disable-awslint:prefer-ref-interface] the availability zone is read to
   * enforce the one mount target per zone rule, and ISubnetRef carries only
   * identifiers.
   */
  readonly subnet: ec2.ISubnet;

  /**
   * The IPv4 address to assign to the mount target.
   *
   * @default - an address is chosen from the subnet when the IP address type supports IPv4
   */
  readonly ipv4Address?: string;

  /**
   * The IPv6 address to assign to the mount target.
   *
   * @default - an address is chosen from the subnet when the IP address type supports IPv6
   */
  readonly ipv6Address?: string;

  /**
   * The IP address type for this mount target.
   *
   * @default - with `fileSystem.addMountTarget()`, the file system's
   * `vpcConfiguration.ipAddressType`; constructed directly, the service default
   * of `IpAddressType.IPV4_ONLY`
   */
  readonly ipAddressType?: IpAddressType;
}

/**
 * Options for a mount target added with `fileSystem.addMountTarget()`.
 */
export interface MountTargetOptions extends MountTargetCommonOptions {
  /**
   * Security groups for this mount target.
   *
   * [disable-awslint:prefer-ref-interface] same type as
   * `vpcConfiguration.securityGroups`, which feeds `ec2.Connections`.
   *
   * This applies to security groups defined in the same CDK app. For groups
   * imported with `ec2.SecurityGroup.fromSecurityGroupId()`,
   * `lambda.FileSystem.fromS3FilesAccessPoint` cannot find them in the construct
   * tree and silently adds no NFS ingress, so allow the traffic yourself, for
   * example `fileSystem.connections.allowDefaultPortFrom(fn)`.
   *
   * @default - the file system's security groups
   */
  readonly securityGroups?: ec2.ISecurityGroup[];
}

/**
 * Properties for a MountTarget.
 */
export interface MountTargetProps extends MountTargetCommonOptions {
  /**
   * The file system to create the mount target on.
   *
   * Accepts a reference, so a mount target can be added to a file system that
   * this app does not own.
   */
  readonly fileSystem: IFileSystemRef;

  /**
   * Security groups for this mount target.
   *
   * A mount target with no security groups falls back to the VPC's default
   * group, which NFS clients cannot reach, so there is no useful default here.
   * `fileSystem.addMountTarget()` can leave this out because it supplies the
   * file system's groups.
   *
   * [disable-awslint:prefer-ref-interface] feeds `ec2.Connections`, which
   * requires `ISecurityGroup`.
   *
   * This applies to security groups defined in the same CDK app. For groups
   * imported with `ec2.SecurityGroup.fromSecurityGroupId()`,
   * `lambda.FileSystem.fromS3FilesAccessPoint` cannot find them in the construct
   * tree and silently adds no NFS ingress, so allow the traffic yourself, for
   * example `fileSystem.connections.allowDefaultPortFrom(fn)`.
   */
  readonly securityGroups: ec2.ISecurityGroup[];
}

/**
 * Attributes for importing a MountTarget.
 */
export interface MountTargetAttributes {
  /**
   * The ID of the mount target.
   */
  readonly mountTargetId: string;

  /**
   * The security groups attached to the mount target.
   *
   * Only needed to use `connections` on the imported mount target.
   *
   * [disable-awslint:prefer-ref-interface] feeds `ec2.Connections`, which
   * requires `ISecurityGroup`.
   *
   * @default - `connections` throws `MountTargetConnectionsUnavailable`
   */
  readonly securityGroups?: ec2.ISecurityGroup[];
}

/**
 * Represents an S3 Files MountTarget.
 */
export interface IMountTarget extends IMountTargetRef, IResource, ec2.IConnectable {
  /**
   * The ID of the mount target.
   *
   * @attribute
   */
  readonly mountTargetId: string;
}

const MOUNT_TARGET_SYMBOL = Symbol.for('@aws-cdk/aws-s3files-alpha.MountTarget');

/**
 * Shared implementation for owned and imported mount targets.
 */
abstract class MountTargetBase extends Resource implements IMountTarget {
  /**
   * The ID of the mount target.
   *
   * @attribute
   */
  public abstract readonly mountTargetId: string;

  /**
   * Network connections to this mount target, for allowing NFS from clients.
   */
  public abstract readonly connections: ec2.Connections;

  /**
   * A reference to this mount target.
   */
  public get mountTargetRef(): MountTargetReference {
    return { mountTargetId: this.mountTargetId };
  }
}

/**
 * An S3 Files MountTarget.
 *
 * One mount target is allowed per Availability Zone. Prefer
 * `fileSystem.addMountTarget()`, which enforces that rule and keeps the mount
 * target in step with the file system's security groups.
 *
 * @resource AWS::S3Files::MountTarget
 * @stateless
 */
export class MountTarget extends MountTargetBase {
  /**
   * Whether the given object is a `MountTarget`.
   *
   * Prefer this to `instanceof`, which fails across duplicate copies of this
   * package and across jsii language boundaries.
   */
  public static isMountTarget(x: any): x is MountTarget {
    return x !== null && typeof x === 'object' && MOUNT_TARGET_SYMBOL in x;
  }

  /**
   * Import an existing mount target from its ID.
   */
  public static fromMountTargetId(scope: Construct, id: string, mountTargetId: string): IMountTarget {
    return MountTarget.fromMountTargetAttributes(scope, id, { mountTargetId });
  }

  /**
   * Import an existing mount target from its attributes.
   */
  public static fromMountTargetAttributes(scope: Construct, id: string, attrs: MountTargetAttributes): IMountTarget {
    class Import extends MountTargetBase {
      public readonly mountTargetId = attrs.mountTargetId;
      // An empty Connections would accept `allowDefaultPortFrom` and add no
      // rule. Throw instead, as an imported file system's does.
      private readonly _connections = attrs.securityGroups && attrs.securityGroups.length > 0
        ? new ec2.Connections({
          securityGroups: attrs.securityGroups,
          defaultPort: ec2.Port.tcp(MountTarget.NFS_PORT),
        })
        : undefined;

      public get connections(): ec2.Connections {
        if (!this._connections) {
          throw new ValidationError(
            lit`MountTargetConnectionsUnavailable`,
            'connections is unavailable on a mount target imported without securityGroups. Pass securityGroups to ' +
            'fromMountTargetAttributes, or allow the traffic on the security group directly.',
            this);
        }
        return this._connections;
      }
    }

    return new Import(scope, id);
  }

  private static readonly NFS_PORT = 2049;

  /**
   * The ID of the mount target.
   *
   * @attribute
   */
  public readonly mountTargetId: string;

  /**
   * The ID of the mount target's network interface.
   *
   * @attribute
   */
  public readonly mountTargetNetworkInterfaceId: string;

  /**
   * The Availability Zone ID the mount target sits in.
   *
   * @attribute
   */
  public readonly mountTargetAvailabilityZoneId: string;

  /**
   * The AWS account that owns the mount target.
   *
   * @attribute
   */
  public readonly mountTargetOwnerId: string;

  /**
   * The ID of the VPC the mount target is in.
   *
   * @attribute
   */
  public readonly mountTargetVpcId: string;

  /**
   * The lifecycle state of the mount target.
   *
   * @attribute
   */
  public readonly mountTargetStatus: string;

  /**
   * Additional information about the mount target's status.
   *
   * @attribute
   */
  public readonly mountTargetStatusMessage: string;

  /**
   * Network connections to this mount target, for allowing NFS from clients.
   */
  public readonly connections: ec2.Connections;

  private readonly _resource: CfnMountTarget;

  constructor(scope: Construct, id: string, props: MountTargetProps) {
    super(scope, id);

    // Without groups the service falls back to the VPC's default security
    // group, which usually allows nothing, and
    // `lambda.FileSystem.fromS3FilesAccessPoint` then throws
    // `MountTargetMissingSecurityGroups` at synth. Fail here instead, where the
    // cause is obvious. `fileSystem.addMountTarget()` always supplies groups.
    if (props.securityGroups === undefined || props.securityGroups.length === 0) {
      throw new ValidationError(
        lit`MountTargetSecurityGroupsRequired`,
        'securityGroups is required: a mount target with no security groups uses the VPC default group, ' +
        'which cannot be reached by NFS clients. Pass securityGroups, or use fileSystem.addMountTarget(), ' +
        'which supplies the file system\'s groups.',
        this);
    }

    this.connections = new ec2.Connections({
      securityGroups: props.securityGroups,
      defaultPort: ec2.Port.tcp(MountTarget.NFS_PORT),
    });

    this._resource = new CfnMountTarget(this, 'Resource', {
      // The L1 accepts either the file system ARN or its `fs-` id.
      fileSystemId: props.fileSystem.fileSystemRef.fileSystemArn,
      subnetId: props.subnet.subnetId,
      ipv4Address: props.ipv4Address,
      ipv6Address: props.ipv6Address,
      ipAddressType: props.ipAddressType,
      securityGroups: props.securityGroups.map(sg => sg.securityGroupId),
    });

    this.mountTargetId = this._resource.attrMountTargetId;
    this.mountTargetNetworkInterfaceId = this._resource.attrNetworkInterfaceId;
    this.mountTargetAvailabilityZoneId = this._resource.attrAvailabilityZoneId;
    this.mountTargetOwnerId = this._resource.attrOwnerId;
    this.mountTargetVpcId = this._resource.attrVpcId;
    this.mountTargetStatus = this._resource.attrStatus;
    this.mountTargetStatusMessage = this._resource.attrStatusMessage;

    Object.defineProperty(this, MOUNT_TARGET_SYMBOL, { value: true });
  }

  /**
   * The underlying CloudFormation resource.
   *
   * @internal
   */
  public get _cfnMountTarget(): CfnMountTarget {
    return this._resource;
  }
}
