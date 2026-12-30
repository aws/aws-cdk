import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as cdk from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'integ-cloudfront-origin-http-version');

// VPC origins need an internet gateway in the VPC. No NAT gateway is needed.
const vpc = new ec2.Vpc(stack, 'Vpc', {
  ipAddresses: ec2.IpAddresses.cidr('10.0.0.0/16'),
  natGateways: 0,
  subnetConfiguration: [
    { name: 'public', subnetType: ec2.SubnetType.PUBLIC },
    { name: 'isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
  ],
});

const alb = new elbv2.ApplicationLoadBalancer(stack, 'ALB', {
  vpc,
  internetFacing: false,
  vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
});
alb.addListener('HTTP', {
  protocol: elbv2.ApplicationProtocol.HTTP,
  defaultAction: elbv2.ListenerAction.fixedResponse(200, { messageBody: 'ok' }),
  open: false,
});

new cloudfront.Distribution(stack, 'Distribution', {
  // CustomOriginConfig.OriginHttpVersion = http2
  defaultBehavior: {
    origin: new origins.HttpOrigin('www.example.com', {
      originHttpVersion: cloudfront.OriginHttpVersion.HTTP2,
    }),
  },
  additionalBehaviors: {
    // CustomOriginConfig.OriginHttpVersion = http1.1
    '/http1/*': {
      origin: new origins.HttpOrigin('www.example.org', {
        originHttpVersion: cloudfront.OriginHttpVersion.HTTP1_1,
      }),
    },
    // VpcOriginConfig.OriginHttpVersion = http1.1 (the ALB listens on HTTP only)
    '/vpc/*': {
      origin: origins.VpcOrigin.withApplicationLoadBalancer(alb, {
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
        originHttpVersion: cloudfront.OriginHttpVersion.HTTP1_1,
      }),
    },
  },
});

// TODO: Remove this acknowledge once the bundled CFN validation schema includes OriginHttpVersion
cdk.Validations.of(stack).acknowledge({ id: 'CloudFormation-Validate::F3002', reason: 'OriginHttpVersion is a newly launched property not yet in the bundled schema' });

new IntegTest(app, 'cloudfront-origin-http-version-integ', {
  testCases: [stack],
});

app.synth();
