import { Annotations, Match, Template } from '../../assertions';
import * as ec2 from '../../aws-ec2';
import * as ssm from '../../aws-ssm';
import * as cdk from '../../core';
import { HealthCheckSource } from '../lib';

const ENV = { account: '123456789012', region: 'us-east-1' };
const SIX_ZONES = {
  'availability-zones:account=123456789012:region=us-east-1': [
    'us-east-1a', 'us-east-1b', 'us-east-1c', 'us-east-1d', 'us-east-1e', 'us-east-1f',
  ],
};
const ALL_SUBNET_TYPES = [ec2.SubnetType.PUBLIC, ec2.SubnetType.PRIVATE_WITH_EGRESS, ec2.SubnetType.PRIVATE_ISOLATED];

interface StackWithVpcOptions {
  readonly maxAzs?: number;
  readonly environmentAgnostic?: boolean;
  readonly context?: { [key: string]: any };
}

/** A stack with a VPC that has one subnet group per given type, named g0, g1, ... */
function stackWithVpc(subnetTypes: ec2.SubnetType[], options: StackWithVpcOptions = {}) {
  const app = new cdk.App({ context: options.context });
  const stack = new cdk.Stack(app, 'TestStack', options.environmentAgnostic ? {} : { env: ENV });
  const vpc = new ec2.Vpc(stack, 'Vpc', {
    maxAzs: options.maxAzs ?? 3,
    natGateways: subnetTypes.includes(ec2.SubnetType.PRIVATE_WITH_EGRESS) ? 1 : 0,
    subnetConfiguration: subnetTypes.map((subnetType, i) => ({ name: `g${i}`, subnetType })),
  });
  return { stack, vpc };
}

function importedStack(): cdk.Stack {
  return new cdk.Stack(new cdk.App(), 'TestStack', { env: ENV });
}

/** A stack with an imported VPC whose three isolated subnets have no Availability Zone ID. */
function stackWithImportedVpc() {
  const stack = importedStack();
  const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
    vpcId: 'vpc-1',
    availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
    isolatedSubnetIds: ['s-1', 's-2', 's-3'],
  });
  return { stack, vpc, subnets: vpc.isolatedSubnets };
}

function subnetConfigurationList(stack: cdk.Stack, index = 0): any[] {
  const sources = Template.fromStack(stack).findResources('AWS::Route53::HealthCheckSource');
  return (Object.values(sources)[index] as any).Properties.HealthCheckSourceConfig.SubnetConfigurationList;
}

function subnetLogicalIds(stack: cdk.Stack): string[] {
  return subnetConfigurationList(stack).map((entry) => entry.SubnetId.Ref);
}

describe('health check source', () => {
  test('renders every property that can be set together', () => {
    const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
    const securityGroup = new ec2.SecurityGroup(stack, 'Own', { vpc });

    new HealthCheckSource(stack, 'Source', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [securityGroup],
      tags: { team: 'network' },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Route53::HealthCheckSource', {
      HealthCheckSourceConfig: {
        VpcId: { Ref: Match.stringLikeRegexp('^Vpc') },
        SubnetConfigurationList: [1, 2, 3].map((n) => ({
          SubnetId: { Ref: Match.stringLikeRegexp(`^Vpcg1Subnet${n}Subnet`) },
          AvailabilityZoneId: { 'Fn::GetAtt': [Match.stringLikeRegexp(`^Vpcg1Subnet${n}Subnet`), 'AvailabilityZoneId'] },
          SecurityGroupIdList: [{ 'Fn::GetAtt': [Match.stringLikeRegexp('^Own'), 'GroupId'] }],
        })),
      },
      Tags: [{ Key: 'team', Value: 'network' }],
    });
    // the construct creates no security group of its own when it is given one
    template.resourceCountIs('AWS::EC2::SecurityGroup', 1);
  });

  describe('default subnets', () => {
    test('uses three isolated subnets, the Availability Zone ID of each subnet and one security group without outbound rules', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc });

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::Route53::HealthCheckSource', {
        HealthCheckSourceConfig: {
          VpcId: { Ref: Match.stringLikeRegexp('^Vpc') },
          SubnetConfigurationList: [1, 2, 3].map((n) => ({
            SubnetId: { Ref: Match.stringLikeRegexp(`^Vpcg2Subnet${n}Subnet`) },
            AvailabilityZoneId: { 'Fn::GetAtt': [Match.stringLikeRegexp(`^Vpcg2Subnet${n}Subnet`), 'AvailabilityZoneId'] },
            SecurityGroupIdList: [{ 'Fn::GetAtt': [Match.stringLikeRegexp('^SourceSecurityGroup'), 'GroupId'] }],
          })),
        },
        Tags: Match.absent(),
      });
      template.resourceCountIs('AWS::Route53::HealthCheckSource', 1);
      template.resourceCountIs('AWS::EC2::SecurityGroup', 1);
      // allowAllOutbound: false renders the placeholder rule that matches no traffic
      template.hasResourceProperties('AWS::EC2::SecurityGroup', {
        VpcId: { Ref: Match.stringLikeRegexp('^Vpc') },
        SecurityGroupEgress: [Match.objectLike({ CidrIp: '255.255.255.255/32' })],
      });
      Annotations.fromStack(stack).hasNoWarning('*', Match.anyValue());
    });

    test('falls back to private subnets with egress', () => {
      const { stack, vpc } = stackWithVpc([ec2.SubnetType.PUBLIC, ec2.SubnetType.PRIVATE_WITH_EGRESS]);

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(subnetLogicalIds(stack)).toHaveLength(3);
      expect(subnetLogicalIds(stack).every((id) => id.startsWith('Vpcg1Subnet'))).toBe(true);
    });

    test('falls back to public subnets', () => {
      const { stack, vpc } = stackWithVpc([ec2.SubnetType.PUBLIC]);

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(subnetLogicalIds(stack)).toHaveLength(3);
      expect(subnetLogicalIds(stack).every((id) => id.startsWith('Vpcg0Subnet'))).toBe(true);
    });

    test('uses the first three Availability Zones of a VPC with six', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 6, context: SIX_ZONES });
      expect(vpc.isolatedSubnets).toHaveLength(6);

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(subnetLogicalIds(stack)).toEqual(
        vpc.isolatedSubnets.slice(0, 3).map((subnet) => stack.getLogicalId(subnet.node.defaultChild as ec2.CfnSubnet)));
    });

    test('uses two subnets with a warning in an environment-agnostic stack', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { environmentAgnostic: true });

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(subnetLogicalIds(stack)).toHaveLength(2);
      Annotations.fromStack(stack).hasWarning('/TestStack/Source', Match.stringLikeRegexp('uses two subnets.*\\[ack: @aws-cdk/aws-route53:healthCheckSourceTwoSubnets\\]'));
    });

    test('fails when the VPC has one Availability Zone', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 1 });

      expect(() => new HealthCheckSource(stack, 'Source', { vpc })).toThrow(/at least 2 Availability Zones/);
    });

    test('fails for a looked-up VPC without subnetConfigurations, before the lookup is made', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromLookup(stack, 'Vpc', { vpcName: 'shared' });

      expect(() => new HealthCheckSource(stack, 'Source', { vpc }))
        .toThrow(/VPC that is looked up; list the subnets with subnetConfigurations/);
      expect(() => new HealthCheckSource(stack, 'PublicSource', { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC } }))
        .toThrow(/VPC that is looked up; list the subnets with subnetConfigurations/);
    });
  });

  describe('vpcSubnets', () => {
    test('selects by subnet type and by Availability Zone, three subnets each', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 6, context: SIX_ZONES });

      new HealthCheckSource(stack, 'ByType', { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC } });
      new HealthCheckSource(stack, 'ByZone', {
        vpc,
        vpcSubnets: {
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          availabilityZones: ['us-east-1d', 'us-east-1e', 'us-east-1f'],
        },
      });

      Template.fromStack(stack).resourceCountIs('AWS::Route53::HealthCheckSource', 2);
      expect(subnetConfigurationList(stack, 0)).toHaveLength(3);
      expect(subnetConfigurationList(stack, 1)).toHaveLength(3);
    });

    test('uses the default subnet type for a selection by Availability Zone only', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 6, context: SIX_ZONES });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        vpcSubnets: { availabilityZones: ['us-east-1d', 'us-east-1e', 'us-east-1f'] },
      });

      expect(subnetLogicalIds(stack)).toEqual(
        vpc.isolatedSubnets.slice(3, 6).map((subnet) => stack.getLogicalId(subnet.node.defaultChild as ec2.CfnSubnet)));
    });

    test('falls back to private subnets with egress for a selection by Availability Zone only', () => {
      const { stack, vpc } = stackWithVpc([ec2.SubnetType.PUBLIC, ec2.SubnetType.PRIVATE_WITH_EGRESS]);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { availabilityZones: vpc.availabilityZones } });

      expect(subnetLogicalIds(stack)).toHaveLength(3);
      expect(subnetLogicalIds(stack).every((id) => id.startsWith('Vpcg1Subnet'))).toBe(true);
    });

    test('uses the named subnet group', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnetGroupName: 'g1' } });

      expect(subnetLogicalIds(stack).every((id) => id.startsWith('Vpcg1Subnet'))).toBe(true);
    });

    test('uses the subnet group named with the deprecated subnetName', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnetName: 'g1' } });

      expect(subnetLogicalIds(stack).every((id) => id.startsWith('Vpcg1Subnet'))).toBe(true);
    });

    test('uses one subnet per Availability Zone when two subnet groups have the selected type', () => {
      const { stack, vpc } = stackWithVpc([ec2.SubnetType.PRIVATE_ISOLATED, ec2.SubnetType.PRIVATE_ISOLATED]);

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(vpc.isolatedSubnets).toHaveLength(6);
      expect(subnetLogicalIds(stack)).toHaveLength(3);
    });

    test('warns for a list of two subnets', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: vpc.isolatedSubnets.slice(0, 2) } });

      Annotations.fromStack(stack).hasWarning('/TestStack/Source', Match.stringLikeRegexp('uses two subnets.*\\[ack: @aws-cdk/aws-route53:healthCheckSourceTwoSubnets\\]'));
    });

    test('uses a list of subnets as given', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 6, context: SIX_ZONES });
      const isolated = vpc.isolatedSubnets;
      const picked = [isolated[5], isolated[1], isolated[3]];

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: picked } });

      expect(subnetLogicalIds(stack)).toEqual(
        picked.map((subnet) => stack.getLogicalId(subnet.node.defaultChild as ec2.CfnSubnet)));
    });

    test.each([
      ['subnetType', { subnetType: ec2.SubnetType.PUBLIC }],
      ['subnetGroupName', { subnetGroupName: 'g0' }],
      ['subnetName', { subnetName: 'g0' }],
      ['availabilityZones', { availabilityZones: ['us-east-1a'] }],
      ['subnetFilters', { subnetFilters: [ec2.SubnetFilter.byIds(['subnet-1'])] }],
    ])('fails for a list of subnets together with %s', (name, other) => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: vpc.isolatedSubnets, ...other } }))
        .toThrow(new RegExp(`vpcSubnets.subnets can't be combined with ${name}; a list of subnets is used as given`));
    });

    test('fails for a list with one subnet twice in an environment-agnostic stack', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { environmentAgnostic: true });
      const subnets = [vpc.isolatedSubnets[0], vpc.isolatedSubnets[0]];

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets } }))
        .toThrow(/must list each subnet once/);
    });

    test('fails for a list of four subnets', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { maxAzs: 6, context: SIX_ZONES });

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: vpc.isolatedSubnets.slice(0, 4) } }))
        .toThrow(/vpcSubnets.subnets must list 2 or 3 subnets, got 4/);
    });

    test('fails for a list of one subnet', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: vpc.isolatedSubnets.slice(0, 1) } }))
        .toThrow(/vpcSubnets.subnets must list 2 or 3 subnets, got 1/);
    });

    test('fails for a list with two subnets in the same Availability Zone', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const subnets = [vpc.isolatedSubnets[0], vpc.publicSubnets[0], vpc.isolatedSubnets[1]];

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets } }))
        .toThrow(/different Availability Zones/);
    });
  });

  describe('subnetConfigurations', () => {
    test('renders imported subnets with the given Availability Zone IDs', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromLookup(stack, 'Vpc', { vpcName: 'shared' });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetA', 'subnet-a'), availabilityZoneId: 'use1-az1' },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetB', 'subnet-b'), availabilityZoneId: 'use1-az2' },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetC', 'subnet-c'), availabilityZoneId: 'use1-az4' },
        ],
      });

      expect(subnetConfigurationList(stack).map((entry) => [entry.SubnetId, entry.AvailabilityZoneId])).toEqual([
        ['subnet-a', 'use1-az1'],
        ['subnet-b', 'use1-az2'],
        ['subnet-c', 'use1-az4'],
      ]);
    });

    test('warns for two entries', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', { vpcId: 'vpc-1', availabilityZones: ['us-west-1a', 'us-west-1c'] });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetA', 'subnet-a'), availabilityZoneId: 'usw1-az1' },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetB', 'subnet-b'), availabilityZoneId: 'usw1-az3' },
        ],
      });

      Annotations.fromStack(stack).hasWarning('/TestStack/Source', Match.stringLikeRegexp('uses two subnets.*\\[ack: @aws-cdk/aws-route53:healthCheckSourceTwoSubnets\\]'));
    });

    test('accepts a Local Zone ID', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', { vpcId: 'vpc-1', availabilityZones: ['us-west-2a', 'us-west-2b'] });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetA', 'subnet-a'), availabilityZoneId: 'usw2-az1' },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'SubnetB', 'subnet-b'), availabilityZoneId: 'usw2-lax1-az1' },
        ],
      });

      expect(subnetConfigurationList(stack).map((entry) => entry.AvailabilityZoneId)).toEqual(['usw2-az1', 'usw2-lax1-az1']);
    });

    test('synthesizes while the lookup of the VPC is pending, so that the lookup is made', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromLookup(stack, 'Vpc', { vpcName: 'shared' });
      const zoneIds: { [zone: string]: string } = { 'us-east-1a': 'use1-az1', 'us-east-1b': 'use1-az2', 'us-east-1c': 'use1-az4' };

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: vpc.isolatedSubnets.map((subnet) => ({ subnet, availabilityZoneId: zoneIds[subnet.availabilityZone] })),
      });

      expect(subnetConfigurationList(stack).map((entry) => entry.AvailabilityZoneId)).toEqual(['dummy1-az1', 'dummy1-az1']);
    });

    test('accepts Availability Zone IDs that are resolved at deployment', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
        vpcId: cdk.Fn.importValue('SharedVpcId'),
        availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
        isolatedSubnetIds: ['A', 'B', 'C'].map((suffix) => cdk.Fn.importValue(`SharedSubnetId${suffix}`)),
      });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: ['A', 'B', 'C'].map((suffix, i) => ({
          subnet: vpc.isolatedSubnets[i],
          availabilityZoneId: cdk.Fn.importValue(`SharedSubnetZoneId${suffix}`),
        })),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Route53::HealthCheckSource', {
        HealthCheckSourceConfig: {
          VpcId: { 'Fn::ImportValue': 'SharedVpcId' },
          SubnetConfigurationList: ['A', 'B', 'C'].map((suffix) => Match.objectLike({
            SubnetId: { 'Fn::ImportValue': `SharedSubnetId${suffix}` },
            AvailabilityZoneId: { 'Fn::ImportValue': `SharedSubnetZoneId${suffix}` },
          })),
        },
      });
    });

    test('ignores, with a warning, an Availability Zone ID given for a subnet that is defined in the app', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: vpc.isolatedSubnets.map((subnet) => ({ subnet, availabilityZoneId: 'use1-az6' })),
      });

      for (const entry of subnetConfigurationList(stack)) {
        expect(entry.AvailabilityZoneId).toEqual({ 'Fn::GetAtt': [entry.SubnetId.Ref, 'AvailabilityZoneId'] });
      }
      Annotations.fromStack(stack).hasWarning('/TestStack/Source', Match.stringLikeRegexp('availabilityZoneId is ignored'));
    });

    describe('validation', () => {
      test('fails when an imported subnet has no Availability Zone ID', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [{ subnet: subnets[0], availabilityZoneId: 'use1-az1' }, { subnet: subnets[1] }],
        })).toThrow(/cannot determine the Availability Zone ID of subnet "s-2",/);
      });

      test('fails when imported subnets are selected without subnetConfigurations', () => {
        const { stack, vpc } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', { vpc }))
          .toThrow(/cannot determine the Availability Zone ID/);
      });

      test('fails when vpcSubnets is also set', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          vpcSubnets: {},
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId: 'use1-az1' },
            { subnet: subnets[1], availabilityZoneId: 'use1-az2' },
          ],
        })).toThrow(/specify either vpcSubnets or subnetConfigurations, not both/);
      });

      test('fails for one entry', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [{ subnet: subnets[0], availabilityZoneId: 'use1-az1' }],
        })).toThrow(/subnetConfigurations must list 2 or 3 subnets, got 1/);
      });

      test('fails when two entries are in the same Availability Zone', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId: 'use1-az1' },
            { subnet: subnets[1], availabilityZoneId: 'use1-az1' },
          ],
        })).toThrow(/more than one has availabilityZoneId "use1-az1"/);
      });

      test('fails when an entry has no subnet', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId: 'use1-az1' },
            { subnet: subnets[5], availabilityZoneId: 'use1-az2' },
          ],
        })).toThrow(/subnetConfigurations has no subnet at index 1/);
      });

      test('fails when a subnet is listed twice', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId: 'use1-az1' },
            { subnet: subnets[0], availabilityZoneId: 'use1-az2' },
          ],
        })).toThrow(/must list each subnet once, but "s-1" is listed more than once/);
      });

      test('fails when two entries use the same Availability Zone ID that is resolved at deployment', () => {
        const { stack, vpc, subnets } = stackWithImportedVpc();
        const zoneId = cdk.Fn.importValue('zone-id');

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId: zoneId },
            { subnet: subnets[1], availabilityZoneId: zoneId },
          ],
        })).toThrow(/more than one has availabilityZoneId a value that is resolved at deployment/);
      });

      test.each(['us-east-1a', 'eu-central-1b', 'us-gov-west-1a', 'cn-north-1a', 'eu-isoe-west-1a', 'eusc-de-east-1a', ''])('fails for the Availability Zone name or empty value %p', (availabilityZoneId) => {
        const { stack, vpc, subnets } = stackWithImportedVpc();

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: subnets[0], availabilityZoneId },
            { subnet: subnets[1], availabilityZoneId: 'use1-az2' },
          ],
        })).toThrow(/availabilityZoneId must be an Availability Zone ID such as use1-az1/);
      });

      test('fails when two subnets imported by ID have the same Availability Zone ID', () => {
        const { stack, vpc } = stackWithImportedVpc();
        const byId = ['x', 'y', 'z'].map((suffix) => ec2.Subnet.fromSubnetId(stack, `ById${suffix}`, `subnet-${suffix}`));

        expect(() => new HealthCheckSource(stack, 'Source', {
          vpc,
          subnetConfigurations: [
            { subnet: byId[0], availabilityZoneId: 'use1-az1' },
            { subnet: byId[1], availabilityZoneId: 'use1-az2' },
            { subnet: byId[2], availabilityZoneId: 'use1-az1' },
          ],
        })).toThrow(/more than one has availabilityZoneId "use1-az1"/);
      });
    });
  });

  describe('security groups', () => {
    test('applies the given security groups to every subnet and creates none', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const first = new ec2.SecurityGroup(stack, 'First', { vpc });
      const second = new ec2.SecurityGroup(stack, 'Second', { vpc });

      new HealthCheckSource(stack, 'Source', { vpc, securityGroups: [first, second] });

      for (const entry of subnetConfigurationList(stack)) {
        expect(entry.SecurityGroupIdList).toEqual([
          { 'Fn::GetAtt': [stack.getLogicalId(first.node.defaultChild as ec2.CfnSecurityGroup), 'GroupId'] },
          { 'Fn::GetAtt': [stack.getLogicalId(second.node.defaultChild as ec2.CfnSecurityGroup), 'GroupId'] },
        ]);
      }
      Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroup', 2);
    });

    test('fails for an empty list', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, securityGroups: [] }))
        .toThrow(/between 1 and 10 security groups, got 0/);
    });

    test('fails for more than 10', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const securityGroup = new ec2.SecurityGroup(stack, 'SecurityGroup', { vpc });

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, securityGroups: Array.from({ length: 11 }, () => securityGroup) }))
        .toThrow(/between 1 and 10 security groups, got 11/);
    });

    test('connections.allowTo adds the outbound rule on the source and the inbound rule on the peer', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const peer = new ec2.SecurityGroup(stack, 'Peer', { vpc });
      const source = new HealthCheckSource(stack, 'Source', { vpc });

      source.connections.allowTo(peer, ec2.Port.tcp(443));
      source.connections.allowTo(ec2.Peer.ipv6('2001:db8:1234:1a00::/64'), ec2.Port.tcp(8443));

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::EC2::SecurityGroupEgress', 1);
      template.resourceCountIs('AWS::EC2::SecurityGroupIngress', 1);
      template.hasResourceProperties('AWS::EC2::SecurityGroupEgress', {
        GroupId: { 'Fn::GetAtt': [Match.stringLikeRegexp('^SourceSecurityGroup'), 'GroupId'] },
        DestinationSecurityGroupId: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Peer'), 'GroupId'] },
        FromPort: 443,
      });
      template.hasResourceProperties('AWS::EC2::SecurityGroup', {
        SecurityGroupEgress: [Match.objectLike({ CidrIpv6: '2001:db8:1234:1a00::/64', FromPort: 8443 })],
      });
    });
  });

  test('applies tags', () => {
    const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

    new HealthCheckSource(stack, 'Source', { vpc, tags: { team: 'network' } });

    Template.fromStack(stack).hasResourceProperties('AWS::Route53::HealthCheckSource', {
      Tags: [{ Key: 'team', Value: 'network' }],
    });
  });

  test('renders no Tags for an empty tags object', () => {
    const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

    new HealthCheckSource(stack, 'Source', { vpc, tags: {} });

    Template.fromStack(stack).hasResourceProperties('AWS::Route53::HealthCheckSource', {
      Tags: Match.absent(),
    });
  });

  describe('edge cases', () => {
    test('selects the subnets of the given subnet type', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC } });

      expect(subnetLogicalIds(stack)).toEqual(
        vpc.publicSubnets.map((subnet) => stack.getLogicalId(subnet.node.defaultChild as ec2.CfnSubnet)));
    });

    test('uses one subnet per Availability Zone when two subnet groups cover two zones', () => {
      const { stack, vpc } = stackWithVpc([ec2.SubnetType.PRIVATE_ISOLATED, ec2.SubnetType.PRIVATE_ISOLATED], { maxAzs: 2 });

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(vpc.isolatedSubnets).toHaveLength(4);
      expect(subnetLogicalIds(stack)).toEqual(
        vpc.isolatedSubnets.slice(0, 2).map((subnet) => stack.getLogicalId(subnet.node.defaultChild as ec2.CfnSubnet)));
    });

    test.each([
      ['undefined', { subnetType: undefined }],
      ['onePerAz', { onePerAz: false }],
      ['an empty list of filters', { subnetFilters: [] }],
      ['an empty list of zones', { availabilityZones: [] }],
    ])('accepts a list of subnets next to a selector that is %s', (_name, other) => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets: vpc.isolatedSubnets, ...other } });

      expect(subnetConfigurationList(stack)).toHaveLength(3);
    });

    test('fails when the last subnet of a list shares an Availability Zone with an earlier one', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const subnets = [vpc.isolatedSubnets[0], vpc.isolatedSubnets[1], vpc.publicSubnets[1]];

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets } }))
        .toThrow(new RegExp(`more than one is in ${JSON.stringify(vpc.publicSubnets[1].availabilityZone)}`));
    });

    test('fails for two subnets in one Availability Zone in an environment-agnostic stack', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES, { environmentAgnostic: true });
      const subnets = [vpc.isolatedSubnets[0], vpc.publicSubnets[0]];

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets } }))
        .toThrow(/must list subnets in different Availability Zones, but more than one is in a value that is resolved at deployment/);
    });

    test('fails for a list of imported subnets, which have no Availability Zone ID', () => {
      const { stack, vpc, subnets } = stackWithImportedVpc();

      expect(() => new HealthCheckSource(stack, 'Source', { vpc, vpcSubnets: { subnets } }))
        .toThrow(/cannot determine the Availability Zone ID of subnet "s-1",/);
    });

    test('fails when one deploy-time subnet ID is listed twice', () => {
      const { stack, vpc } = stackWithImportedVpc();
      const subnetId = cdk.Fn.importValue('SharedSubnetId');

      expect(() => new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: ec2.Subnet.fromSubnetId(stack, 'First', subnetId), availabilityZoneId: 'use1-az1' },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'Second', subnetId), availabilityZoneId: 'use1-az2' },
        ],
      })).toThrow(/must list each subnet once, but a value that is resolved at deployment is listed more than once/);
    });

    test('does not resolve values that are produced later', () => {
      const { stack, vpc } = stackWithImportedVpc();
      const values: { [name: string]: string } = {};
      const later = (name: string) => cdk.Lazy.string({ produce: () => values[name] });

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: ec2.Subnet.fromSubnetId(stack, 'First', later('subnetA')), availabilityZoneId: later('zoneA') },
          { subnet: ec2.Subnet.fromSubnetId(stack, 'Second', later('subnetB')), availabilityZoneId: later('zoneB') },
        ],
      });
      Object.assign(values, { subnetA: 'subnet-a', subnetB: 'subnet-b', zoneA: 'use1-az1', zoneB: 'use1-az2' });

      expect(subnetConfigurationList(stack).map((entry) => [entry.SubnetId, entry.AvailabilityZoneId]))
        .toEqual([['subnet-a', 'use1-az1'], ['subnet-b', 'use1-az2']]);
    });

    test('accepts an Availability Zone ID that is a placeholder of a pending lookup', () => {
      const { stack, vpc, subnets } = stackWithImportedVpc();

      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: subnets[0], availabilityZoneId: ssm.StringParameter.valueFromLookup(stack, '/network/us-east-1a') },
          { subnet: subnets[1], availabilityZoneId: ssm.StringParameter.valueFromLookup(stack, '/network/us-east-1b') },
        ],
      });

      expect(subnetConfigurationList(stack).map((entry) => entry.AvailabilityZoneId))
        .toEqual(['dummy-value-for-/network/us-east-1a', 'dummy-value-for-/network/us-east-1b']);
    });

    test('does not put the internal marker of a deploy-time subnet ID in the error message', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
        vpcId: 'vpc-1',
        availabilityZones: ['us-east-1a', 'us-east-1b'],
        isolatedSubnetIds: [cdk.Fn.importValue('SubnetA'), cdk.Fn.importValue('SubnetB')],
      });

      expect(() => new HealthCheckSource(stack, 'Source', { vpc }))
        .toThrow(/cannot determine the Availability Zone ID of subnet TestStack\/Vpc\/IsolatedSubnet1,/);
    });

    test('renders the placeholder subnets while the lookup of the VPC is pending', () => {
      const stack = importedStack();
      const vpc = ec2.Vpc.fromLookup(stack, 'Vpc', { vpcName: 'shared' });

      // The placeholder VPC has two subnets per group, so index 2 does not exist yet.
      new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: [
          { subnet: vpc.isolatedSubnets[0] },
          { subnet: vpc.isolatedSubnets[1], availabilityZoneId: 'use1-az2' },
          { subnet: vpc.isolatedSubnets[2], availabilityZoneId: 'use1-az4' },
        ],
      });

      expect(subnetConfigurationList(stack).map((entry) => [entry.SubnetId, entry.AvailabilityZoneId]))
        .toEqual([['p-12345', 'dummy1-az1'], ['p-67890', 'use1-az2']]);
    });

    test.each([1, 10])('accepts %d security groups', (count) => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const securityGroups = Array.from({ length: count }, (_, i) => new ec2.SecurityGroup(stack, `Group${i}`, { vpc }));

      new HealthCheckSource(stack, 'Source', { vpc, securityGroups });

      for (const entry of subnetConfigurationList(stack)) {
        expect(entry.SecurityGroupIdList).toHaveLength(count);
      }
    });

    test('connections.allowTo adds the outbound rule to every given security group', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const first = new ec2.SecurityGroup(stack, 'First', { vpc, allowAllOutbound: false });
      const second = new ec2.SecurityGroup(stack, 'Second', { vpc, allowAllOutbound: false });
      const peer = new ec2.SecurityGroup(stack, 'Peer', { vpc });
      const source = new HealthCheckSource(stack, 'Source', { vpc, securityGroups: [first, second] });

      source.connections.allowTo(peer, ec2.Port.tcp(443));

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::EC2::SecurityGroupEgress', 2);
      for (const group of [first, second]) {
        template.hasResourceProperties('AWS::EC2::SecurityGroupEgress', {
          GroupId: { 'Fn::GetAtt': [stack.getLogicalId(group.node.defaultChild as ec2.CfnSecurityGroup), 'GroupId'] },
          FromPort: 443,
        });
      }
    });

    test('describes the default security group with the path of the source', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      new HealthCheckSource(stack, 'Source', { vpc });

      Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
        GroupDescription: 'Route 53 health check source TestStack/Source',
      });
    });

    test('exposes the ID and the ARN of the source', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);

      const source = new HealthCheckSource(stack, 'Source', { vpc });

      const logicalId = stack.getLogicalId(source.node.defaultChild as cdk.CfnElement);
      expect(stack.resolve(source.healthCheckSourceId)).toEqual({ 'Fn::GetAtt': [logicalId, 'HealthCheckSourceId'] });
      expect(stack.resolve(source.healthCheckSourceArn)).toEqual({ 'Fn::GetAtt': [logicalId, 'Arn'] });
      expect(stack.resolve(source.healthCheckSourceStatus)).toEqual({ 'Fn::GetAtt': [logicalId, 'HealthCheckSourceStatus'] });
      expect(stack.resolve(source.healthCheckSourceRef.healthCheckSourceArn)).toEqual({ 'Fn::GetAtt': [logicalId, 'Arn'] });
    });

    test('acknowledging the two-subnet warning leaves the ignored Availability Zone ID warning', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const source = new HealthCheckSource(stack, 'Source', {
        vpc,
        subnetConfigurations: vpc.isolatedSubnets.slice(0, 2).map((subnet) => ({ subnet, availabilityZoneId: 'use1-az6' })),
      });

      cdk.Annotations.of(source).acknowledgeWarning('@aws-cdk/aws-route53:healthCheckSourceTwoSubnets');

      Annotations.fromStack(stack).hasNoWarning('/TestStack/Source', Match.stringLikeRegexp('uses two subnets'));
      Annotations.fromStack(stack).hasWarning('/TestStack/Source',
        Match.stringLikeRegexp('\\[ack: @aws-cdk/aws-route53:healthCheckSourceAvailabilityZoneIdIgnored\\]'));
    });

    test('merges the tags property with tags added through Tags.of', () => {
      const { stack, vpc } = stackWithVpc(ALL_SUBNET_TYPES);
      const source = new HealthCheckSource(stack, 'Source', { vpc, tags: { team: 'network' } });

      cdk.Tags.of(source).add('stage', 'prod');

      Template.fromStack(stack).hasResourceProperties('AWS::Route53::HealthCheckSource', {
        Tags: Match.arrayWith([{ Key: 'stage', Value: 'prod' }, { Key: 'team', Value: 'network' }]),
      });
    });

    test('supports property injection under its own ID', () => {
      class Injector implements cdk.IPropertyInjector {
        public readonly constructUniqueId = HealthCheckSource.PROPERTY_INJECTION_ID;
        public inject(originalProps: any) {
          return { ...originalProps, tags: { injected: 'yes' } };
        }
      }
      const stack = new cdk.Stack(new cdk.App({ propertyInjectors: [new Injector()] }), 'TestStack', { env: ENV });
      const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 3 });

      new HealthCheckSource(stack, 'Source', { vpc });

      expect(HealthCheckSource.PROPERTY_INJECTION_ID).toEqual('aws-cdk-lib.aws-route53.HealthCheckSource');
      Template.fromStack(stack).hasResourceProperties('AWS::Route53::HealthCheckSource', {
        Tags: [{ Key: 'injected', Value: 'yes' }],
      });
    });

    test('fromHealthCheckSourceArn fails for an ARN with an empty ID', () => {
      expect(() => HealthCheckSource.fromHealthCheckSourceArn(importedStack(), 'Source', 'arn:aws:route53:::healthchecksource/'))
        .toThrow(/has no resource name/);
    });

    test('fromHealthCheckSourceArn extracts the ID of an ARN that is resolved at deployment', () => {
      const stack = importedStack();

      const source = HealthCheckSource.fromHealthCheckSourceArn(stack, 'Source', cdk.Fn.importValue('SourceArn'));

      expect(stack.resolve(source.healthCheckSourceId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { 'Fn::ImportValue': 'SourceArn' }] }] }] }],
      });
    });
  });

  describe('referencing an existing source', () => {
    test('fromHealthCheckSourceId builds the ARN', () => {
      const stack = importedStack();

      const source = HealthCheckSource.fromHealthCheckSourceId(stack, 'Source', 'abc-123');

      expect(source.healthCheckSourceId).toEqual('abc-123');
      expect(stack.resolve(source.healthCheckSourceArn)).toEqual({
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':route53:::healthchecksource/abc-123']],
      });
      expect(stack.resolve(source.healthCheckSourceRef.healthCheckSourceArn)).toEqual(stack.resolve(source.healthCheckSourceArn));
    });

    test('fromHealthCheckSourceArn extracts the ID', () => {
      const stack = importedStack();

      const source = HealthCheckSource.fromHealthCheckSourceArn(stack, 'Source', 'arn:aws:route53:::healthchecksource/abc-123');

      expect(source.healthCheckSourceId).toEqual('abc-123');
      expect(source.healthCheckSourceArn).toEqual('arn:aws:route53:::healthchecksource/abc-123');
    });

    test('fromHealthCheckSourceArn fails for an ARN without an ID', () => {
      const stack = importedStack();

      expect(() => HealthCheckSource.fromHealthCheckSourceArn(stack, 'Source', 'arn:aws:route53:::healthchecksource'))
        .toThrow(/has no resource name/);
    });
  });
});
