import { Template } from '../../assertions';
import { SamlMetadataDocument, SamlProvider } from '../../aws-iam';
import { App, Stack } from '../../core';
import * as ec2 from '../lib';
import {
  ClientVpnRoute,
  ClientVpnRouteTarget,
  ClientVpnUserBasedAuthentication,
} from '../lib';

const dummySamlMetadata = '<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.com">' + 'x'.repeat(1000) + '</md:EntityDescriptor>';

let stack: Stack;
let vpc: ec2.IVpc;
beforeEach(() => {
  const app = new App({
    context: {
      '@aws-cdk/core:newStyleStackSynthesis': false,
    },
  });
  stack = new Stack(app);
  vpc = new ec2.Vpc(stack, 'Vpc');
});

describe('ClientVpnRoute constructor', () => {
  test('normal usage', () => {
    const samlProvider = new SamlProvider(stack, 'Provider', {
      metadataDocument: SamlMetadataDocument.fromXml(dummySamlMetadata),
    });
    const clientVpnEndpoint = vpc.addClientVpnEndpoint('Endpoint', {
      cidr: '10.100.0.0/16',
      serverCertificateArn: 'server-certificate-arn',
      clientCertificateArn: 'client-certificate-arn',
      clientConnectionHandler: {
        functionArn: 'function-arn',
        functionName: 'AWSClientVPN-function-name',
      },
      dnsServers: ['8.8.8.8', '8.8.4.4'],
      userBasedAuthentication: ClientVpnUserBasedAuthentication.federated(samlProvider),
    });
    new ClientVpnRoute(stack, 'NormalRoute', {
      clientVpnEndpoint,
      cidr: '0.0.0.0/0',
      target: ClientVpnRouteTarget.local(),
    });
    Template.fromStack(stack).resourceCountIs('AWS::EC2::VPC', 1);
    Template.fromStack(stack).resourceCountIs('AWS::EC2::ClientVpnEndpoint', 1);
    Template.fromStack(stack).resourceCountIs('AWS::EC2::ClientVpnRoute', 1);
    expect(stack.node.children.length).toBe(3);
  });
  test('clientVpnEndpoint is required', () => {
    expect(() => {
      new ClientVpnRoute(stack, 'RouteNoEndointOrEndpoint', {
        cidr: '0.0.0.0/0',
        target: ClientVpnRouteTarget.local(),
      });
    }).toThrow(
      new Error(
        'ClientVpnRoute: clientVpnEndpoint must be specified',
      ),
    );
  });
  test('invalid constructor calls should not add anything to the stack', () => {
    expect(() => {
      new ClientVpnRoute(stack, 'RouteNoEndointOrEndpoint', {
        cidr: '0.0.0.0/0',
        target: ClientVpnRouteTarget.local(),
      });
    }).toThrow();
    Template.fromStack(stack).resourceCountIs('AWS::EC2::VPC', 1);
    expect(stack.node.children.length).toBe(1);
  });
});
