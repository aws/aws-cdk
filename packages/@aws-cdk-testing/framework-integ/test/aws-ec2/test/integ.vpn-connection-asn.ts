import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { EC2_RESTRICT_DEFAULT_SECURITY_GROUP, EC2_VPN_CONNECTION_ASN_ONLY_FOR_CUSTOMER_GATEWAY } from 'aws-cdk-lib/cx-api';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';

/*
 * A VpnConnection that creates the VPN gateway of its VPC used to give the VPN gateway the
 * ASN of the customer gateway, so both sides had the same ASN and creating the VPN connection failed.
 * With the feature flag enabled, `asn` is only used for the customer gateway.
 */

const app = new cdk.App({
  postCliContext: {
    [EC2_VPN_CONNECTION_ASN_ONLY_FOR_CUSTOMER_GATEWAY]: true,
    [EC2_RESTRICT_DEFAULT_SECURITY_GROUP]: false,
  },
});
const stack = new cdk.Stack(app, 'aws-cdk-ec2-vpn-connection-asn');

function isolatedVpc(id: string) {
  return new ec2.Vpc(stack, id, {
    maxAzs: 1,
    natGateways: 0,
    subnetConfiguration: [{ name: 'Isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED }],
  });
}

// The VPN gateway gets the default Amazon side ASN
const defaultVpc = isolatedVpc('DefaultAmazonSideAsnVpc');
new ec2.VpnConnection(stack, 'DefaultAmazonSideAsn', {
  vpc: defaultVpc,
  ip: '52.85.255.164',
  asn: 65001,
});

// The VPN gateway gets the Amazon side ASN given to the connection
const customVpc = isolatedVpc('CustomAmazonSideAsnVpc');
new ec2.VpnConnection(stack, 'CustomAmazonSideAsn', {
  vpc: customVpc,
  ip: '52.85.255.197',
  asn: 65001,
  amazonSideAsn: 64600,
});

const test = new IntegTest(app, 'VpnConnectionAsnTest', {
  testCases: [stack],
});

test.assertions.awsApiCall('EC2', 'describeVpnGateways', {
  VpnGatewayIds: [defaultVpc.vpnGatewayId],
}).expect(ExpectedResult.objectLike({
  VpnGateways: [{ AmazonSideAsn: 64512 }],
}));

test.assertions.awsApiCall('EC2', 'describeVpnGateways', {
  VpnGatewayIds: [customVpc.vpnGatewayId],
}).expect(ExpectedResult.objectLike({
  VpnGateways: [{ AmazonSideAsn: 64600 }],
}));

app.synth();
