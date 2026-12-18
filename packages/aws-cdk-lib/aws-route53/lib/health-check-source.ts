import type { Construct } from 'constructs';
import { CfnHealthCheckSource } from './route53.generated';
import * as ec2 from '../../aws-ec2';
import type { IResource } from '../../core';
import { Annotations, Arn, ArnFormat, Resource, Stack, Token } from '../../core';
import { ValidationError } from '../../core/lib/errors';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';
import type { HealthCheckSourceReference, IHealthCheckSourceRef } from '../../interfaces/generated/aws-route53-interfaces.generated';

/**
 * A Route 53 health check source.
 */
export interface IHealthCheckSource extends IResource, IHealthCheckSourceRef {
  /**
   * The ID of the health check source.
   *
   * @attribute
   */
  readonly healthCheckSourceId: string;

  /**
   * The ARN of the health check source.
   *
   * @attribute
   */
  readonly healthCheckSourceArn: string;
}

/**
 * A subnet of a health check source.
 */
export interface HealthCheckSourceSubnetConfiguration {
  /**
   * The subnet.
   */
  readonly subnet: ec2.ISubnet;

  /**
   * The ID of the Availability Zone of the subnet, for example `use1-az1`.
   *
   * Required for a subnet that is not defined in this app. Ignored, with a
   * warning, for a subnet that is. The value can be resolved at deployment,
   * for example with `Fn.importValue()`. An Availability Zone name, such as
   * `us-east-1a`, is not an Availability Zone ID.
   *
   * @default - read from the subnet if the subnet is defined in this app;
   * otherwise the property is required
   */
  readonly availabilityZoneId?: string;
}

/**
 * Properties of a health check source.
 */
export interface HealthCheckSourceProps {
  /**
   * The VPC in which Route 53 creates the network interfaces of the source.
   */
  readonly vpc: ec2.IVpc;

  /**
   * Which subnets of the VPC to use.
   *
   * The construct uses one subnet per Availability Zone and at most three
   * Availability Zones, whatever `onePerAz` says. The selection must cover at
   * least two Availability Zones.
   *
   * A list of `subnets` is used as given: it must have two or three subnets in
   * different Availability Zones, and it can't be combined with `subnetType`,
   * `subnetGroupName`, `subnetName`, `availabilityZones` or `subnetFilters`.
   *
   * Only for subnets that are defined in this app, because the construct
   * reads the Availability Zone ID from the subnet. For a VPC that is looked
   * up or imported, list the subnets with `subnetConfigurations` instead.
   *
   * A selection that names no subnet type, subnet group or subnets, such as
   * one that only sets `availabilityZones`, uses the default subnet type.
   *
   * The default depends on the subnets of the VPC, and choosing other subnets
   * replaces the source. Set `subnetType` or `subnetGroupName` to keep the
   * source on the same subnets when subnet groups are added to the VPC.
   *
   * @default - PRIVATE_ISOLATED subnets if the VPC has any, otherwise
   * PRIVATE_WITH_EGRESS subnets, otherwise PUBLIC subnets
   */
  readonly vpcSubnets?: ec2.SubnetSelection;

  /**
   * The subnets to use, each with its Availability Zone ID.
   *
   * Two or three entries. Can't be used together with `vpcSubnets`.
   *
   * @default - subnets are selected with `vpcSubnets`
   */
  readonly subnetConfigurations?: HealthCheckSourceSubnetConfiguration[];

  /**
   * The security groups of the network interfaces.
   *
   * Between 1 and 10, applied to every subnet.
   *
   * The security groups must allow outbound traffic to the endpoints that the
   * health checks monitor. The default security group allows none, so every
   * health check that uses the source is unhealthy until you add a rule, for
   * example with `source.connections.allowTo()`.
   *
   * @default - a new security group with no outbound rules
   */
  readonly securityGroups?: ec2.ISecurityGroup[];

  /**
   * Tags of the health check source.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/** A subnet together with the Availability Zone ID to render for it. */
interface ResolvedSubnet {
  readonly subnetId: string;
  readonly availabilityZoneId: string;
}

const MIN_SUBNETS = 2;
const MAX_SUBNETS = 3;
const MIN_SECURITY_GROUPS = 1;
const MAX_SECURITY_GROUPS = 10;
/** An Availability Zone name, for example `us-east-1a`: the usual mistake for an Availability Zone ID. */
const AVAILABILITY_ZONE_NAME_PATTERN = /^[a-z]{2,4}(-[a-z]+)+-\d[a-z]$/;
/** Rendered while the lookup of the VPC is pending; never deployed. */
const PENDING_LOOKUP_AVAILABILITY_ZONE_ID = 'dummy1-az1';

/**
 * A Route 53 health check source: a set of network interfaces that Route 53
 * creates in subnets of a VPC and from which it sends the requests of private
 * endpoint health checks.
 *
 * The VPC, subnets and security groups of a health check source can't change
 * after creation; changing any of them replaces the source.
 */
@propertyInjectable
export class HealthCheckSource extends Resource implements IHealthCheckSource, ec2.IConnectable {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-route53.HealthCheckSource';

  /**
   * Reference an existing health check source by its ID.
   */
  public static fromHealthCheckSourceId(scope: Construct, id: string, healthCheckSourceId: string): IHealthCheckSource {
    const healthCheckSourceArn = Stack.of(scope).formatArn({
      service: 'route53',
      region: '',
      account: '',
      resource: 'healthchecksource',
      resourceName: healthCheckSourceId,
    });
    return new ImportedHealthCheckSource(scope, id, healthCheckSourceId, healthCheckSourceArn);
  }

  /**
   * Reference an existing health check source by its ARN,
   * `arn:<partition>:route53:::healthchecksource/<id>`.
   */
  public static fromHealthCheckSourceArn(scope: Construct, id: string, healthCheckSourceArn: string): IHealthCheckSource {
    const healthCheckSourceId = Arn.split(healthCheckSourceArn, ArnFormat.SLASH_RESOURCE_NAME).resourceName;
    if (healthCheckSourceId === undefined || healthCheckSourceId === '') {
      throw new ValidationError(lit`InvalidHealthCheckSourceArn`,
        `health check source ARN ${JSON.stringify(healthCheckSourceArn)} has no resource name; expected arn:<partition>:route53:::healthchecksource/<id>`,
        scope);
    }
    return new ImportedHealthCheckSource(scope, id, healthCheckSourceId, healthCheckSourceArn);
  }

  public readonly healthCheckSourceId: string;

  public readonly healthCheckSourceArn: string;

  /**
   * The status of the health check source, such as `CREATE_COMPLETED`.
   *
   * A referenced health check source does not have it.
   *
   * @attribute
   */
  public readonly healthCheckSourceStatus: string;

  /**
   * The security groups of the health check source.
   *
   * Use it to allow traffic from the source to the endpoints that its health
   * checks monitor.
   */
  public readonly connections: ec2.Connections;

  public get healthCheckSourceRef(): HealthCheckSourceReference {
    return {
      healthCheckSourceArn: this.healthCheckSourceArn,
    };
  }

  constructor(scope: Construct, id: string, props: HealthCheckSourceProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const count = props.securityGroups?.length;
    if (count !== undefined && (count < MIN_SECURITY_GROUPS || count > MAX_SECURITY_GROUPS)) {
      throw new ValidationError(lit`SecurityGroupCount`,
        `securityGroups must contain between ${MIN_SECURITY_GROUPS} and ${MAX_SECURITY_GROUPS} security groups, got ${count}`, this);
    }
    const securityGroups = props.securityGroups ?? [
      new ec2.SecurityGroup(this, 'SecurityGroup', {
        vpc: props.vpc,
        description: `Route 53 health check source ${this.node.path}`,
        allowAllOutbound: false,
      }),
    ];
    this.connections = new ec2.Connections({ securityGroups });

    const subnets = this.resolveSubnets(props);
    const securityGroupIdList = securityGroups.map((securityGroup) => securityGroup.securityGroupId);

    const resource = new CfnHealthCheckSource(this, 'Resource', {
      healthCheckSourceConfig: {
        vpcId: props.vpc.vpcId,
        subnetConfigurationList: subnets.map((subnet) => ({
          subnetId: subnet.subnetId,
          availabilityZoneId: subnet.availabilityZoneId,
          securityGroupIdList,
        })),
      },
      tags: renderTags(props.tags),
    });

    this.healthCheckSourceArn = resource.attrArn;
    this.healthCheckSourceId = resource.attrHealthCheckSourceId;
    this.healthCheckSourceStatus = resource.attrHealthCheckSourceStatus;
  }

  private resolveSubnets(props: HealthCheckSourceProps): ResolvedSubnet[] {
    if (props.subnetConfigurations !== undefined && props.vpcSubnets !== undefined) {
      throw new ValidationError(lit`SubnetSelectionConflict`,
        'specify either vpcSubnets or subnetConfigurations, not both', this);
    }

    // The subnets of a VPC whose lookup is pending are placeholders. Render them as they are,
    // without validation, so that synthesis succeeds and the lookup is made.
    const isPendingLookup = props.vpc.selectSubnets({ subnets: [] }).isPendingLookup === true;

    if (props.subnetConfigurations !== undefined) {
      const entries = props.subnetConfigurations;
      if (isPendingLookup) {
        return entries.filter((entry) => entry.subnet !== undefined).map((entry) => ({
          subnetId: entry.subnet.subnetId,
          availabilityZoneId: entry.availabilityZoneId ?? PENDING_LOOKUP_AVAILABILITY_ZONE_ID,
        }));
      }
      this.validateExplicitList('subnetConfigurations', entries.map((entry) => entry.subnet));
      this.warnIfTwoSubnets(entries.length);
      const resolved = entries.map((entry) => ({
        subnetId: entry.subnet.subnetId,
        availabilityZoneId: this.availabilityZoneIdOf(entry.subnet, entry.availabilityZoneId),
      }));
      this.validateDistinctZoneIds(resolved);
      return resolved;
    }

    if (props.vpcSubnets?.subnets !== undefined) {
      const { subnets, subnetType, subnetGroupName, subnetName, availabilityZones, subnetFilters } = props.vpcSubnets;
      // A list of subnets is used as given, so a selector that would narrow it is a contradiction.
      const conflicting = Object.entries({ subnetType, subnetGroupName, subnetName, availabilityZones, subnetFilters })
        .filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))
        .map(([name]) => name);
      if (conflicting.length > 0) {
        throw new ValidationError(lit`SubnetListWithOtherSelectors`,
          `vpcSubnets.subnets can't be combined with ${conflicting.join(', ')}; a list of subnets is used as given`, this);
      }
      this.validateExplicitList('vpcSubnets.subnets', subnets);
      this.warnIfTwoSubnets(subnets.length);
      return subnets.map((subnet) => ({
        subnetId: subnet.subnetId,
        availabilityZoneId: this.availabilityZoneIdOf(subnet),
      }));
    }

    // A selection that names no subnet type or group, such as one with only
    // availabilityZones, gets the same default subnet type as no selection.
    const vpcSubnets = props.vpcSubnets ?? {};
    const namesSubnets = vpcSubnets.subnetType !== undefined
      || vpcSubnets.subnetGroupName !== undefined
      || vpcSubnets.subnetName !== undefined;
    const selection = props.vpc.selectSubnets({
      ...vpcSubnets,
      ...(namesSubnets ? {} : { subnetType: defaultSubnetType(props.vpc) }),
      onePerAz: true,
    });
    const subnets = selection.subnets.slice(0, MAX_SUBNETS);

    if (selection.isPendingLookup) {
      // A VPC lookup returns Availability Zone names, never IDs, so this would fail
      // once the lookup has resolved. Fail now, before the lookup is made.
      throw new ValidationError(lit`MissingAvailabilityZoneId`,
        'cannot determine the Availability Zone IDs of the subnets of a VPC that is looked up; ' +
        'list the subnets with subnetConfigurations and give the availabilityZoneId of each one',
        this);
    }

    if (subnets.length < MIN_SUBNETS) {
      throw new ValidationError(lit`TooFewAvailabilityZones`,
        `a health check source needs subnets in at least ${MIN_SUBNETS} Availability Zones, ` +
        `but the selection covers ${subnets.length}; choose other subnets with vpcSubnets or subnetConfigurations`,
        this);
    }
    this.warnIfTwoSubnets(subnets.length);
    return subnets.map((subnet) => ({
      subnetId: subnet.subnetId,
      availabilityZoneId: this.availabilityZoneIdOf(subnet),
    }));
  }

  /** A hand-picked list must be two or three subnets, each in a different Availability Zone. */
  private validateExplicitList(propertyName: string, subnets: ec2.ISubnet[]): void {
    const missing = subnets.findIndex((subnet) => subnet === undefined);
    if (missing !== -1) {
      throw new ValidationError(lit`MissingSubnet`,
        `${propertyName} has no subnet at index ${missing}; check that the VPC has as many subnets as the list expects`, this);
    }
    if (subnets.length < MIN_SUBNETS || subnets.length > MAX_SUBNETS) {
      throw new ValidationError(lit`SubnetConfigurationCount`,
        `${propertyName} must list ${MIN_SUBNETS} or ${MAX_SUBNETS} subnets, got ${subnets.length}`, this);
    }
    // Two uses of one token compare equal, so one subnet of this app listed twice is caught.
    // Equal values behind different tokens are not detected and are left to Route 53.
    const subnetIds = new Set<string>();
    for (const subnet of subnets) {
      if (subnetIds.has(subnet.subnetId)) {
        throw new ValidationError(lit`DuplicateSubnet`,
          `${propertyName} must list each subnet once, but ${describeValue(subnet.subnetId)} is listed more than once`, this);
      }
      subnetIds.add(subnet.subnetId);
    }
    const seen = new Set<string>();
    for (const subnet of subnets) {
      const zone = availabilityZoneNameOf(subnet);
      if (zone === undefined) {
        continue;
      }
      if (seen.has(zone)) {
        throw new ValidationError(lit`SubnetsNotInDistinctZones`,
          `${propertyName} must list subnets in different Availability Zones, but more than one is in ${describeValue(zone)}`, this);
      }
      seen.add(zone);
    }
  }

  /**
   * The zone name of a subnet that is imported by ID only is not known, so for
   * `subnetConfigurations` the Availability Zone IDs are compared as well. Two
   * uses of one token compare equal; equal values behind different tokens are
   * not detected and are left to Route 53.
   */
  private validateDistinctZoneIds(subnets: ResolvedSubnet[]): void {
    const seen = new Set<string>();
    for (const subnet of subnets) {
      const zoneId = subnet.availabilityZoneId;
      if (seen.has(zoneId)) {
        throw new ValidationError(lit`SubnetsNotInDistinctZones`,
          `subnetConfigurations must list subnets in different Availability Zones, but more than one has availabilityZoneId ${describeValue(zoneId)}`,
          this);
      }
      seen.add(zoneId);
    }
  }

  private warnIfTwoSubnets(count: number): void {
    if (count === MIN_SUBNETS) {
      Annotations.of(this).addWarningV2(
        '@aws-cdk/aws-route53:healthCheckSourceTwoSubnets',
        'This health check source uses two subnets. Most Regions require three, one in each Availability Zone that ' +
        'Route 53 uses for private endpoint health checks. If the VPC has only two Availability Zones because its ' +
        'stack has no account and Region, set env on the stack.');
    }
  }

  /**
   * The Availability Zone ID to render for a subnet: the subnet's own attribute when the
   * subnet is defined in this app, otherwise the value the user gave.
   */
  private availabilityZoneIdOf(subnet: ec2.ISubnet, given?: string): string {
    const cfnSubnet = subnet.node.defaultChild;
    if (cfnSubnet !== undefined && ec2.CfnSubnet.isCfnSubnet(cfnSubnet)) {
      if (given !== undefined) {
        Annotations.of(this).addWarningV2(
          '@aws-cdk/aws-route53:healthCheckSourceAvailabilityZoneIdIgnored',
          `availabilityZoneId is ignored for subnet ${subnet.node.path}: the subnet is defined in this app, ` +
          'so its own Availability Zone ID is used.');
      }
      return cfnSubnet.attrAvailabilityZoneId;
    }
    if (given === undefined) {
      throw new ValidationError(lit`MissingAvailabilityZoneId`,
        `cannot determine the Availability Zone ID of subnet ${Token.isUnresolved(subnet.subnetId) ? subnet.node.path : JSON.stringify(subnet.subnetId)}, because it is not defined in this app; ` +
        'list the subnets with subnetConfigurations and give the availabilityZoneId of each one',
        this);
    }
    if (!Token.isUnresolved(given) && (given === '' || AVAILABILITY_ZONE_NAME_PATTERN.test(given))) {
      throw new ValidationError(lit`InvalidAvailabilityZoneId`,
        `availabilityZoneId must be an Availability Zone ID such as use1-az1, not an Availability Zone name such as us-east-1a, got ${JSON.stringify(given)}`,
        this);
    }
    return given;
  }
}

class ImportedHealthCheckSource extends Resource implements IHealthCheckSource {
  public readonly healthCheckSourceId: string;
  public readonly healthCheckSourceArn: string;

  constructor(scope: Construct, id: string, healthCheckSourceId: string, healthCheckSourceArn: string) {
    super(scope, id);
    this.healthCheckSourceId = healthCheckSourceId;
    this.healthCheckSourceArn = healthCheckSourceArn;
  }

  public get healthCheckSourceRef(): HealthCheckSourceReference {
    return {
      healthCheckSourceArn: this.healthCheckSourceArn,
    };
  }
}

/** The tags as the L1 expects them, or undefined when there are none. */
function renderTags(tags?: { [key: string]: string }): { key: string; value: string }[] | undefined {
  const entries = Object.entries(tags ?? {});
  return entries.length > 0 ? entries.map(([key, value]) => ({ key, value })) : undefined;
}

/** Isolated subnets first, then private subnets with egress, then public subnets. */
function defaultSubnetType(vpc: ec2.IVpc): ec2.SubnetType {
  if (vpc.isolatedSubnets.length > 0) {
    return ec2.SubnetType.PRIVATE_ISOLATED;
  }
  if (vpc.privateSubnets.length > 0) {
    return ec2.SubnetType.PRIVATE_WITH_EGRESS;
  }
  return ec2.SubnetType.PUBLIC;
}

/**
 * The Availability Zone name of a subnet that is defined in this app.
 *
 * In an environment-agnostic stack the name is a token, and two subnets of a
 * `Vpc` in one zone have the same token, so the names still compare. Undefined
 * for a subnet
 * that is not defined in this app: it may not know its zone name, so it is
 * compared by Availability Zone ID instead.
 */
function availabilityZoneNameOf(subnet: ec2.ISubnet): string | undefined {
  const cfnSubnet = subnet.node.defaultChild;
  if (cfnSubnet === undefined || !ec2.CfnSubnet.isCfnSubnet(cfnSubnet)) {
    return undefined;
  }
  return subnet.availabilityZone;
}

/** A value as it reads in an error message. A token would read as its internal marker. */
function describeValue(value: string): string {
  return Token.isUnresolved(value) ? 'a value that is resolved at deployment' : JSON.stringify(value);
}
