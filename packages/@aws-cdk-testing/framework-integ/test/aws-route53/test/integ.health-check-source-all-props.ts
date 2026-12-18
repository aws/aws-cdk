import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';

/*
 * Stack verification steps:
 * * The AWS::Route53::HealthCheckSource reaches CREATE_COMPLETED (CloudFormation stabilizes on it, which takes a few minutes).
 * * The template places the source in the chosen subnet group with the security group that the stack passes to it.
 *
 * The stack creates a VPC with two subnet groups, a security group and a health check source that sets
 * every property, and destroys them again. The role that CloudFormation uses to deploy needs
 * iam:CreateServiceLinkedRole.
 */

const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const stack = new cdk.Stack(app, 'aws-cdk-route53-health-check-source-all-props');

// Named Availability Zones instead of maxAzs: a VPC in an environment-agnostic stack gets only two
// Availability Zones, and a health check source needs three subnets in most Regions.
const vpc = new ec2.Vpc(stack, 'Vpc', {
  ipAddresses: ec2.IpAddresses.cidr('10.0.0.0/16'),
  availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
  natGateways: 0,
  restrictDefaultSecurityGroup: false,
  subnetConfiguration: [
    { name: 'app', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
    { name: 'checks', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
  ],
});

const securityGroup = new ec2.SecurityGroup(stack, 'SourceSecurityGroup', {
  vpc,
  allowAllOutbound: false,
});

const source = new route53.HealthCheckSource(stack, 'HealthCheckSource', {
  vpc,
  vpcSubnets: { subnetGroupName: 'checks' },
  securityGroups: [securityGroup],
  tags: { purpose: 'integ' },
});

source.connections.allowTo(ec2.Peer.ipv4(vpc.vpcCidrBlock), ec2.Port.tcp(443));

const integ = new IntegTest(app, 'integ-test-all-props', {
  testCases: [stack],
  diffAssets: true,
  regions: ['us-east-1'],
});

// The assertion reads the source through the Cloud Control API, which returns the properties as a JSON
// string. The SDK that the assertion function runs with can be older than the Route 53 operations of
// health check sources.
const sourceCreated = integ.assertions.awsApiCall('CloudControl', 'GetResource', {
  TypeName: 'AWS::Route53::HealthCheckSource',
  Identifier: source.healthCheckSourceArn,
});
sourceCreated.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['cloudformation:GetResource', 'route53:GetHealthCheckSource', 'route53:ListTagsForResource'],
  Resource: ['*'],
});
sourceCreated.expect(ExpectedResult.objectLike({
  ResourceDescription: Match.objectLike({
    Properties: Match.stringLikeRegexp('"HealthCheckSourceStatus":"CREATE_COMPLETED"'),
  }),
}));

app.synth();
