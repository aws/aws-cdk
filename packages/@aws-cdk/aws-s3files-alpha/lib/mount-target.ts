import { type IResource, Resource } from 'aws-cdk-lib';
import type * as ec2 from 'aws-cdk-lib/aws-ec2';
import { CfnMountTarget } from 'aws-cdk-lib/aws-s3files';
import type { IMountTargetRef, MountTargetReference } from 'aws-cdk-lib/aws-s3files';
import type { Construct } from 'constructs';
import type { IFileSystem, IpAddressType } from './file-system';

/**
 * Options for a single mount target.
 */
export interface MountTargetOptions {
  /**
   * The subnet to place the mount target in.
   *
   * S3 Files allows only one mount target per Availability Zone.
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

  /**
   * Security groups for this mount target.
   *
   * [disable-awslint:prefer-ref-interface] same type as
   * `vpcConfiguration.securityGroups`, which feeds `ec2.Connections`.
   *
   * @default - with `fileSystem.addMountTarget()`, the file system's security
   * groups. Constructed directly, no groups are set and the service uses the
   * VPC's default security group, which
   * `lambda.FileSystem.fromS3FilesAccessPoint` then rejects at synth with
   * `MountTargetMissingSecurityGroups`. Pass groups explicitly.
   */
  readonly securityGroups?: ec2.ISecurityGroup[];
}

/**
 * Properties for a MountTarget.
 */
export interface MountTargetProps extends MountTargetOptions {
  /**
   * The file system to create the mount target on.
   *
   * [disable-awslint:prefer-ref-interface] the mount target is created with the
   * file system's id, which IFileSystemRef does not expose.
   */
  readonly fileSystem: IFileSystem;
}

/**
 * Attributes for importing a MountTarget.
 */
export interface MountTargetAttributes {
  /**
   * The ID of the mount target.
   */
  readonly mountTargetId: string;
}

/**
 * Represents an S3 Files MountTarget.
 */
export interface IMountTarget extends IMountTargetRef, IResource {
  /**
   * The ID of the mount target.
   *
   * @attribute
   */
  readonly mountTargetId: string;
}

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
    }

    return new Import(scope, id);
  }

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

  private readonly _resource: CfnMountTarget;

  constructor(scope: Construct, id: string, props: MountTargetProps) {
    super(scope, id);

    this._resource = new CfnMountTarget(this, 'Resource', {
      fileSystemId: props.fileSystem.fileSystemId,
      subnetId: props.subnet.subnetId,
      ipv4Address: props.ipv4Address,
      ipv6Address: props.ipv6Address,
      ipAddressType: props.ipAddressType,
      securityGroups: props.securityGroups?.map(sg => sg.securityGroupId),
    });

    this.mountTargetId = this._resource.attrMountTargetId;
    this.mountTargetNetworkInterfaceId = this._resource.attrNetworkInterfaceId;
    this.mountTargetAvailabilityZoneId = this._resource.attrAvailabilityZoneId;
    this.mountTargetOwnerId = this._resource.attrOwnerId;
    this.mountTargetVpcId = this._resource.attrVpcId;
    this.mountTargetStatus = this._resource.attrStatus;
    this.mountTargetStatusMessage = this._resource.attrStatusMessage;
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
