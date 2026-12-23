import { CidrBlock, NetworkUtils } from './network-util';
import type { ISubnet } from './vpc';
import { Token, UnscopedValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';
/**
 * Contains logic which chooses a set of subnets from a larger list, in conjunction
 * with SubnetSelection, to determine where to place AWS resources such as VPC
 * endpoints, EC2 instances, etc.
 */
export abstract class SubnetFilter {
  /**
   * Chooses subnets by id.
   *
   * Only subnets of the selected type are considered. To choose public subnets, or
   * isolated subnets in a VPC that also has private subnets, set `subnetType` as well.
   */
  public static byIds(subnetIds: string[]): SubnetFilter {
    return new SubnetIdSubnetFilter(subnetIds);
  }

  /**
   * Chooses subnets which are in one of the given availability zones.
   */
  public static availabilityZones(availabilityZones: string[]): SubnetFilter {
    return new AvailabilityZoneSubnetFilter(availabilityZones);
  }

  /**
   * Chooses subnets such that there is at most one per availability zone.
   */
  public static onePerAz(): SubnetFilter {
    return new OnePerAZSubnetFilter();
  }

  /**
   * Chooses subnets which contain any of the specified IP addresses.
   */
  public static containsIpAddresses(ipv4addrs: string[]): SubnetFilter {
    return new ContainsIpAddressesSubnetFilter(ipv4addrs);
  }

  /**
   * Chooses subnets which have the provided CIDR netmask.
   */
  public static byCidrMask(mask: number): SubnetFilter {
    return new CidrMaskSubnetFilter(mask);
  }

  /**
   * Chooses subnets which are inside any of the specified CIDR range.
   * @param cidrs - List of CIDR ranges to filter subnets from
   */
  public static byCidrRanges(cidrs: string[]): SubnetFilter {
    return new CidrRangesSubnetFilter(cidrs);
  }

  /**
   * Executes the subnet filtering logic, returning a filtered set of subnets.
   */
  public selectSubnets(_subnets: ISubnet[]): ISubnet[] {
    throw new UnscopedValidationError(lit`CannotSelectSubnetsAbstractSubnet`, 'Cannot select subnets with an abstract SubnetFilter. `selectSubnets` needs to be implmemented.');
  }

  /**
   * The subnet ids the user asked for, if this filter chooses subnets by id.
   *
   * @internal
   */
  public get _requestedSubnetIds(): string[] | undefined {
    return undefined;
  }
}

/**
 * Chooses subnets which are in one of the given availability zones.
 */
class AvailabilityZoneSubnetFilter extends SubnetFilter {
  private readonly availabilityZones: string[];

  constructor(availabilityZones: string[]) {
    super();
    this.availabilityZones = availabilityZones;
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return subnets.filter(s => this.availabilityZones.includes(s.availabilityZone));
  }
}

/**
 * Chooses subnets such that there is at most one per availability zone.
 */
class OnePerAZSubnetFilter extends SubnetFilter {
  constructor() {
    super();
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return this.retainOnePerAz(subnets);
  }

  private retainOnePerAz(subnets: ISubnet[]): ISubnet[] {
    const azsSeen = new Set<string>();
    return subnets.filter(subnet => {
      if (azsSeen.has(subnet.availabilityZone)) { return false; }
      azsSeen.add(subnet.availabilityZone);
      return true;
    });
  }
}

/**
 * Chooses subnets which contain any of the specified IP addresses.
 */
class ContainsIpAddressesSubnetFilter extends SubnetFilter {
  private readonly ipAddresses: string[];

  constructor(ipAddresses: string[]) {
    super();
    this.ipAddresses = ipAddresses;
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return this.retainByIp(subnets, this.ipAddresses);
  }

  private retainByIp(subnets: ISubnet[], ips: string[]): ISubnet[] {
    const cidrBlockObjs = ips.map(ip => {
      const ipNum = NetworkUtils.ipToNum(ip);
      return new CidrBlock(ipNum, 32);
    });
    return subnets.filter(s => {
      const subnetCidrBlock = new CidrBlock(s.ipv4CidrBlock);
      return cidrBlockObjs.some(cidr => subnetCidrBlock.containsCidr(cidr));
    });
  }
}

/**
 * Chooses subnets based on the subnetId
 */
class SubnetIdSubnetFilter extends SubnetFilter {
  private readonly subnetIds: string[];

  constructor(subnetIds: string[]) {
    super();
    this.subnetIds = subnetIds;
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return subnets.filter(subnet => this.subnetIds.includes(Token.asString(subnet.subnetId)));
  }

  /**
   * @internal
   */
  public get _requestedSubnetIds(): string[] | undefined {
    return this.subnetIds;
  }
}

/**
 * Chooses subnets based on the CIDR Netmask
 */
class CidrMaskSubnetFilter extends SubnetFilter {
  private readonly mask: number;

  constructor(mask: number) {
    super();
    this.mask = mask;
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return subnets.filter(subnet => {
      const subnetCidr = new CidrBlock(subnet.ipv4CidrBlock);
      return subnetCidr.mask === this.mask;
    });
  }
}

/**
 * Chooses subnets which are inside any of the specified CIDR range.
 */
class CidrRangesSubnetFilter extends SubnetFilter {
  private readonly cidrRanges: string[];

  constructor(cidrRanges: string[]) {
    super();
    this.cidrRanges = cidrRanges;
  }

  /**
   * Executes the subnet filtering logic.
   */
  public selectSubnets(subnets: ISubnet[]): ISubnet[] {
    return this.checkCidrRanges(subnets, this.cidrRanges);
  }

  private checkCidrRanges(subnets: ISubnet[], cidrRanges: string[]): ISubnet[] {
    const cidrs = cidrRanges.map(cidr => new CidrBlock(cidr));
    return subnets.filter(s => {
      const subnetCidrBlock = new CidrBlock(s.ipv4CidrBlock);
      return cidrs.some(cidr => cidr.containsCidr(subnetCidrBlock));
    });
  }
}
