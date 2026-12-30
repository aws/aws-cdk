import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as route53 from 'aws-cdk-lib/aws-route53';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';

/*
 * Stack verification steps:
 * * The AWS::Route53::HealthCheckSource reaches CREATE_COMPLETED (CloudFormation stabilizes on it, which takes a few minutes).
 * * The health check is created with EndpointType PRIVATE and references the source.
 *
 * The stack creates a VPC, a health check source with its default security group, and a health check,
 * and destroys them again. The role that CloudFormation uses to deploy needs iam:CreateServiceLinkedRole.
 */

const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});
const stack = new cdk.Stack(app, 'aws-cdk-route53-health-check-source');

// Named Availability Zones instead of maxAzs: a VPC in an environment-agnostic stack gets only two
// Availability Zones, and a health check source needs three subnets in most Regions.
const vpc = new ec2.Vpc(stack, 'Vpc', {
  ipAddresses: ec2.IpAddresses.cidr('10.0.0.0/16'),
  availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
  natGateways: 0,
  restrictDefaultSecurityGroup: false,
  subnetConfiguration: [{ name: 'isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED }],
});

// Every default: the isolated subnets, one per Availability Zone, and a new security group
// without outbound rules.
const source = new route53.HealthCheckSource(stack, 'HealthCheckSource', {
  vpc,
  tags: { purpose: 'integ' },
});

// An address inside the VPC; nothing answers there, so the health check is unhealthy but exists.
const privateHealthCheck = new route53.HealthCheck(stack, 'PrivateHealthCheck', {
  type: route53.HealthCheckType.HTTP,
  ipAddress: '10.0.0.10',
  port: 80,
  resourcePath: '/health',
  healthCheckSource: source,
});

source.connections.allowTo(ec2.Peer.ipv4(vpc.vpcCidrBlock), ec2.Port.tcp(80));

const integ = new IntegTest(app, 'integ-test', {
  testCases: [stack],
  diffAssets: true,
  regions: ['us-east-1'],
});

// The assertions read the resources through the Cloud Control API, which returns the properties as a
// JSON string. The SDK that the assertion function runs with can be older than the Route 53 operations
// and properties of private endpoint health checks.
const readPolicy = {
  Effect: 'Allow',
  Action: ['cloudformation:GetResource', 'route53:GetHealthCheckSource', 'route53:GetHealthCheck', 'route53:ListTagsForResource'],
  Resource: ['*'],
};

const sourceCreated = integ.assertions.awsApiCall('CloudControl', 'GetResource', {
  TypeName: 'AWS::Route53::HealthCheckSource',
  Identifier: source.healthCheckSourceArn,
});
sourceCreated.provider.addToRolePolicy(readPolicy);
sourceCreated.expect(ExpectedResult.objectLike({
  ResourceDescription: Match.objectLike({
    Properties: Match.stringLikeRegexp('"HealthCheckSourceStatus":"CREATE_COMPLETED"'),
  }),
}));

const healthCheckCreated = integ.assertions.awsApiCall('CloudControl', 'GetResource', {
  TypeName: 'AWS::Route53::HealthCheck',
  Identifier: privateHealthCheck.healthCheckId,
});
healthCheckCreated.provider.addToRolePolicy(readPolicy);
healthCheckCreated.expect(ExpectedResult.objectLike({
  ResourceDescription: Match.objectLike({
    Properties: Match.stringLikeRegexp('"EndpointType":"PRIVATE"'),
  }),
}));

app.synth();
