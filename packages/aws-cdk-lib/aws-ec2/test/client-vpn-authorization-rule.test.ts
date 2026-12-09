import { Template } from '../../assertions';
import { App, Stack } from '../../core';
import type { IClientVpnEndpoint } from '../lib';
import { Connections } from '../lib';
import { ClientVpnAuthorizationRule } from '../lib/client-vpn-authorization-rule';

let stack: Stack;
beforeEach(() => {
  const app = new App({
    context: {
      '@aws-cdk/core:newStyleStackSynthesis': false,
    },
  });
  stack = new Stack(app);
});

describe('ClientVpnAuthorizationRule constructor', () => {
  test('normal usage', () => {
    const clientVpnEndpoint: IClientVpnEndpoint = {
      endpointId: 'myClientVpnEndpoint',
      targetNetworksAssociated: [],
      stack,
      env: { account: 'myAccount', region: 'us-east-1' },
      connections: new Connections(),
      node: stack.node,
      applyRemovalPolicy: () => { },
      with: () => clientVpnEndpoint,
      clientVpnEndpointRef: {
        clientVpnEndpointId: 'myClientVpnEndpoint',
      },
    };
    new ClientVpnAuthorizationRule(stack, 'NormalRule', {
      cidr: '10.0.10.0/32',
      clientVpnEndpoint,
    });
    Template.fromStack(stack).resourceCountIs('AWS::EC2::ClientVpnAuthorizationRule', 1);
    expect(stack.node.children.length).toBe(1);
  });
  test('clientVpnEndpoint is required', () => {
    expect(() => {
      new ClientVpnAuthorizationRule(stack, 'RuleNoEndointNoEndpoint', {
        cidr: '10.0.10.0/32',
      });
    }).toThrow(
      new Error(
        'ClientVpnAuthorizationRule: clientVpnEndpoint must be specified',
      ),
    );
  });
  test('invalid constructor calls should not add anything to the stack', () => {
    expect(() => {
      new ClientVpnAuthorizationRule(stack, 'RuleNoEndointNoEndpoint', {
        cidr: '10.0.10.0/32',
      });
    }).toThrow();
    expect(stack.node.children.length).toBe(0);
  });
});
