import { Construct } from 'constructs';
import { Template } from '../../../assertions';
import * as apigwv2 from '../../../aws-apigatewayv2';
import * as ec2 from '../../../aws-ec2';
import * as elbv2 from '../../../aws-elasticloadbalancingv2';
import * as cdk from '../../../core';
import * as apigateway from '../../lib';

describe('AlbIntegration', () => {
  test('minimal setup with concrete listener auto-creates VPC link, security group, and listener ingress', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', {
      action: elbv2.ListenerAction.fixedResponse(200),
    });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    const integ = new apigateway.AlbIntegration(listener);
    api.root.addMethod('GET', integ);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      Integration: {
        Type: 'HTTP_PROXY',
        IntegrationHttpMethod: 'GET',
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: 'ApiVpcLinkc8fd940acb9a3f95ad0e87fb4c3a2482b1900ba1755BD81F6F' },
        IntegrationTarget: { Ref: 'Alb16C2F182' },
        Uri: {
          'Fn::Join': [
            '',
            [
              'http://',
              { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] },
              ':80',
            ],
          ],
        },
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ApiGatewayV2::VpcLink', {
      SecurityGroupIds: [
        { 'Fn::GetAtt': ['ApiVpcLinkSgc8fd940acb9a3f95ad0e87fb4c3a2482b1900ba175E55A2949', 'GroupId'] },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      IpProtocol: 'tcp',
      FromPort: 80,
      ToPort: 80,
      GroupId: { 'Fn::GetAtt': ['AlbSecurityGroup580F65A6', 'GroupId'] },
      SourceSecurityGroupId: { 'Fn::GetAtt': ['ApiVpcLinkSgc8fd940acb9a3f95ad0e87fb4c3a2482b1900ba175E55A2949', 'GroupId'] },
    });
  });

  test('with existing VPC Link skips auto security group wiring', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', {
      action: elbv2.ListenerAction.fixedResponse(200),
    });

    const vpcLink = new apigwv2.VpcLink(stack, 'VpcLink', { vpc });
    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    const integ = new apigateway.AlbIntegration(listener, { vpcLink });
    api.root.addMethod('GET', integ);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionId: { Ref: 'VpcLink42ED6FF0' },
        IntegrationTarget: { Ref: 'Alb16C2F182' },
      },
    });

    // Only the user-provided VPC Link exists; no auto-created one.
    Template.fromStack(stack).resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);

    // No SecurityGroupIngress should be created on the ALB SG since vpcLink was user-supplied.
    Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroupIngress', 0);
  });

  test('accepts a VPC Link reference such as the L1 CfnVpcLink', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', {
      action: elbv2.ListenerAction.fixedResponse(200),
    });

    const vpcLink = new apigwv2.CfnVpcLink(stack, 'CfnVpcLink', {
      name: 'MyVpcLink',
      subnetIds: vpc.privateSubnets.map((subnet) => subnet.subnetId),
    });
    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener, { vpcLink }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: 'CfnVpcLink' },
        IntegrationTarget: { Ref: 'Alb16C2F182' },
      },
    });
    Template.fromStack(stack).resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroupIngress', 0);
  });

  test('proxy mode can be disabled', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', {
      action: elbv2.ListenerAction.fixedResponse(200),
    });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    const integ = new apigateway.AlbIntegration(listener, { proxy: false });
    api.root.addMethod('GET', integ);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: { Type: 'HTTP' },
    });
  });

  test('custom HTTP method can be specified', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', {
      action: elbv2.ListenerAction.fixedResponse(200),
    });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    const integ = new apigateway.AlbIntegration(listener, { httpMethod: 'POST' });
    api.root.addMethod('GET', integ);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      Integration: { IntegrationHttpMethod: 'POST' },
    });
  });

  test('VPC Link and security group are reused across listeners in the same VPC', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb1 = new elbv2.ApplicationLoadBalancer(stack, 'Alb1', { vpc });
    const alb2 = new elbv2.ApplicationLoadBalancer(stack, 'Alb2', { vpc });
    const listener1 = alb1.addListener('Listener', { port: 80, open: false });
    listener1.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
    const listener2 = alb2.addListener('Listener', { port: 80, open: false });
    listener2.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener1));
    api.root.addMethod('POST', new apigateway.AlbIntegration(listener2));

    // THEN
    Template.fromStack(stack).resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    // Same auto-SG is reused across both integrations.
    Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroup', 1 + 2); // 1 VpcLink SG + 1 SG per ALB
    // One ingress rule per ALB listener.
    Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroupIngress', 2);
  });

  test('VPC Link and security group are not reused across different VPCs sharing a construct id', () => {
    // GIVEN - two VPCs in different scopes, both with the local construct id 'Vpc'
    const stack = new cdk.Stack();
    const vpc1 = new ec2.Vpc(new Construct(stack, 'Scope1'), 'Vpc');
    const vpc2 = new ec2.Vpc(new Construct(stack, 'Scope2'), 'Vpc');
    const alb1 = new elbv2.ApplicationLoadBalancer(stack, 'Alb1', { vpc: vpc1 });
    const alb2 = new elbv2.ApplicationLoadBalancer(stack, 'Alb2', { vpc: vpc2 });
    const listener1 = alb1.addListener('Listener', { port: 80, open: false });
    listener1.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
    const listener2 = alb2.addListener('Listener', { port: 80, open: false });
    listener2.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener1));
    api.root.addMethod('POST', new apigateway.AlbIntegration(listener2));

    // THEN - a dedicated VPC Link and security group per VPC, each scoped to its own VPC.
    Template.fromStack(stack).resourceCountIs('AWS::ApiGatewayV2::VpcLink', 2);
    Template.fromStack(stack).resourceCountIs('AWS::EC2::SecurityGroup', 2 + 2); // 1 VpcLink SG per VPC + 1 SG per ALB

    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'Automatic security group for API Gateway VPC Link',
      VpcId: { Ref: 'Scope1Vpc77A7F8AD' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'Automatic security group for API Gateway VPC Link',
      VpcId: { Ref: 'Scope2Vpc7DB58442' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ApiGatewayV2::VpcLink', {
      SecurityGroupIds: [
        { 'Fn::GetAtt': ['ApiVpcLinkSgc8e25fc2fc6fa933d3d982cec77d6102a544a53e41036DBE87', 'GroupId'] },
      ],
      SubnetIds: [
        { Ref: 'Scope1VpcPrivateSubnet1SubnetF9D63A69' },
        { Ref: 'Scope1VpcPrivateSubnet2SubnetBFD1CE1D' },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ApiGatewayV2::VpcLink', {
      SecurityGroupIds: [
        { 'Fn::GetAtt': ['ApiVpcLinkSgc8461cc2baba5b58933b430cf55b61157e54c75f48925AABA9', 'GroupId'] },
      ],
      SubnetIds: [
        { Ref: 'Scope2VpcPrivateSubnet1Subnet2FEA74AC' },
        { Ref: 'Scope2VpcPrivateSubnet2SubnetD7F79BA0' },
      ],
    });
  });

  test('integration options are passed through', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
      options: {
        timeout: cdk.Duration.seconds(10),
        cacheKeyParameters: ['method.request.querystring.foo'],
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        TimeoutInMillis: 10000,
        CacheKeyParameters: ['method.request.querystring.foo'],
      },
    });
  });

  test('HTTPS listener picks https scheme automatically', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', {
      port: 443,
      protocol: elbv2.ApplicationProtocol.HTTPS,
      open: false,
      defaultAction: elbv2.ListenerAction.fixedResponse(200),
      certificates: [{ certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/abc' }],
    });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: {
          'Fn::Join': [
            '',
            [
              'https://',
              { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] },
              ':443',
            ],
          ],
        },
      },
    });
  });

  test('explicit protocol overrides listener-derived scheme', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
      protocol: elbv2.ApplicationProtocol.HTTPS,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: { 'Fn::Join': ['', ['https://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':80']] },
      },
    });
  });

  test('non-default port is included in the URI', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 8080, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':8080']] },
      },
    });
  });

  test('path is appended to the URI', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

    const api = new apigateway.RestApi(stack, 'Api');

    // WHEN
    api.root.addResource('{proxy+}').addMethod('ANY', new apigateway.AlbIntegration(listener, {
      path: '/{proxy}',
      options: {
        requestParameters: {
          'integration.request.path.proxy': 'method.request.path.proxy',
        },
      },
    }), {
      requestParameters: {
        'method.request.path.proxy': true,
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':80/{proxy}']] },
        RequestParameters: {
          'integration.request.path.proxy': 'method.request.path.proxy',
        },
      },
    });
  });

  test('accepts a token path', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
    const api = new apigateway.RestApi(stack, 'Api');
    const path = new cdk.CfnParameter(stack, 'Path').valueAsString;

    // WHEN
    api.root.addMethod('GET', new apigateway.AlbIntegration(listener, { path }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':80', { Ref: 'Path' }]] },
      },
    });
  });

  test('fails when path does not start with a slash', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });

    // WHEN/THEN
    expect(() => new apigateway.AlbIntegration(listener, { path: 'items' }))
      .toThrow("'path' must start with '/', got: items");
  });

  describe('rejects options that the integration configures', () => {
    test.each([
      ['vpcLink', (stack: cdk.Stack) => ({ vpcLink: apigateway.VpcLink.fromVpcLinkId(stack, 'V1', 'v1-id') })],
      ['vpcLinkV2', (stack: cdk.Stack) => ({
        vpcLinkV2: {
          vpcLink: apigwv2.VpcLink.fromVpcLinkAttributes(stack, 'V2', { vpcLinkId: 'v2-id', vpc: new ec2.Vpc(stack, 'OtherVpc') }),
          integrationTarget: elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'OtherAlb', {
            loadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/other/abc',
            securityGroupId: 'sg-12345678',
          }),
        },
      })],
    ])('fails when options.%s is specified', (_name, makeOptions) => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });

      // WHEN/THEN
      expect(() => new apigateway.AlbIntegration(listener, { options: makeOptions(stack) }))
        .toThrow("'options.vpcLink' and 'options.vpcLinkV2' cannot be specified for AlbIntegration; use the 'vpcLink' prop instead");
    });

    test('fails when options.connectionType is INTERNET', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });

      // WHEN/THEN
      expect(() => new apigateway.AlbIntegration(listener, {
        options: { connectionType: apigateway.ConnectionType.INTERNET },
      })).toThrow("'options.connectionType' must be VPC_LINK for AlbIntegration, got: INTERNET");
    });

    test('accepts options.connectionType of VPC_LINK', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
        options: { connectionType: apigateway.ConnectionType.VPC_LINK },
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: { ConnectionType: 'VPC_LINK' },
      });
    });
  });

  test('treats a listener created in the app as concrete even when instanceof fails', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
    const listener = alb.addListener('Listener', { port: 80, open: false });
    listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
    const api = new apigateway.RestApi(stack, 'Api');
    // Simulate a listener from another copy of aws-cdk-lib.
    Object.defineProperty(elbv2.ApplicationListener, Symbol.hasInstance, { value: () => false, configurable: true });

    try {
      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener));
    } finally {
      delete (elbv2.ApplicationListener as any)[Symbol.hasInstance];
    }

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionType: 'VPC_LINK',
        Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':80']] },
      },
    });
  });

  describe('concrete listener with importedListener or loadBalancerDnsName', () => {
    test('fails when importedListener.loadBalancer is not the load balancer of the listener', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

      const api = new apigateway.RestApi(stack, 'Api');
      const integ = new apigateway.AlbIntegration(listener, {
        importedListener: { loadBalancer: new elbv2.ApplicationLoadBalancer(stack, 'OtherAlb', { vpc }), port: 80 },
      });

      // WHEN/THEN
      expect(() => api.root.addMethod('GET', integ))
        .toThrow('importedListener.loadBalancer does not match the load balancer of the Application Listener; omit importedListener for listeners created in the same CDK app');
    });

    test('loadBalancerDnsName override is honored on a concrete listener (e.g. Route53 alias for cert alignment)', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
        loadBalancerDnsName: 'alias.example.com',
      }));

      // THEN — URI uses the override, but integrationTarget still resolves from the concrete listener's ALB.
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          IntegrationTarget: { Ref: 'Alb16C2F182' },
          Uri: 'http://alias.example.com:80',
        },
      });
    });

    test('accepts loadBalancer and port that match the listener', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener, { importedListener: { loadBalancer: alb, port: 80 } }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          IntegrationTarget: { Ref: 'Alb16C2F182' },
          Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':80']] },
        },
      });
    });

    test('fails when port does not match the listener', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

      const api = new apigateway.RestApi(stack, 'Api');
      const integ = new apigateway.AlbIntegration(listener, {
        importedListener: { loadBalancer: alb, port: 8080 },
      });

      // WHEN/THEN
      expect(() => api.root.addMethod('GET', integ))
        .toThrow('importedListener.port 8080 does not match the Application Listener port 80; omit importedListener for listeners created in the same CDK app');
    });

    test('uses the token port of a listener created in the app and does not compare it with importedListener.port', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = new elbv2.ApplicationLoadBalancer(stack, 'Alb', { vpc });
      const port = new cdk.CfnParameter(stack, 'Port', { type: 'Number' });
      const listener = alb.addListener('Listener', {
        port: port.valueAsNumber,
        protocol: elbv2.ApplicationProtocol.HTTP,
        open: false,
      });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
        importedListener: { loadBalancer: alb, port: 8080 },
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          Uri: { 'Fn::Join': ['', ['http://', { 'Fn::GetAtt': ['Alb16C2F182', 'DNSName'] }, ':', { Ref: 'Port' }]] },
        },
      });
    });
  });

  describe('listener added to an imported load balancer', () => {
    const ALB_ARN = 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/my-alb/50dc6c495c0c9188';

    test('auto-creates a VPC link when the load balancer is imported with vpc and DNS name', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const alb = elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ImportedAlb', {
        loadBalancerArn: ALB_ARN,
        securityGroupId: 'sg-12345678',
        loadBalancerDnsName: 'my-alb.example.com',
        vpc,
      });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener));

      // THEN
      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          ConnectionType: 'VPC_LINK',
          IntegrationTarget: ALB_ARN,
          Uri: 'http://my-alb.example.com:80',
        },
      });
    });

    test('fails without vpcLink when the load balancer is imported without vpc', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const alb = elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ImportedAlb', {
        loadBalancerArn: ALB_ARN,
        securityGroupId: 'sg-12345678',
        loadBalancerDnsName: 'my-alb.example.com',
      });
      const listener = alb.addListener('Listener', { port: 80, open: false });
      listener.addAction('Default', { action: elbv2.ListenerAction.fixedResponse(200) });
      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN/THEN
      expect(() => api.root.addMethod('GET', new apigateway.AlbIntegration(listener)))
        .toThrow('Cannot determine the VPC of the load balancer. Provide vpcLink to AlbIntegration, or import the load balancer with a vpc.');
    });
  });

  describe('imported listener', () => {
    const LISTENER_ARN = 'arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/my-alb/50dc6c495c0c9188/abc';
    const ALB_ARN = 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/my-alb/50dc6c495c0c9188';

    function importListener(stack: cdk.Stack) {
      return elbv2.ApplicationListener.fromApplicationListenerAttributes(stack, 'ImportedListener', {
        listenerArn: LISTENER_ARN,
        securityGroup: ec2.SecurityGroup.fromSecurityGroupId(stack, 'ImportedListenerSg', 'sg-12345678'),
      });
    }

    function importAlb(stack: cdk.Stack, vpc?: ec2.IVpc) {
      return elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ImportedAlb', {
        loadBalancerArn: ALB_ARN,
        securityGroupId: 'sg-12345678',
        loadBalancerDnsName: 'my-alb.example.com',
        vpc,
      });
    }

    test('fails when importedListener is missing', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const vpcLink = new apigwv2.VpcLink(stack, 'VpcLink', { vpc });

      const api = new apigateway.RestApi(stack, 'Api');
      const integ = new apigateway.AlbIntegration(importListener(stack), {
        vpcLink,
      });

      // WHEN/THEN
      expect(() => api.root.addMethod('GET', integ))
        .toThrow('importedListener must be specified when using an imported Application Listener');
    });

    test('fails when neither vpcLink nor the VPC of the load balancer is available', () => {
      // GIVEN
      const stack = new cdk.Stack();

      const api = new apigateway.RestApi(stack, 'Api');
      const integ = new apigateway.AlbIntegration(importListener(stack), {
        importedListener: { loadBalancer: importAlb(stack), port: 80 },
      });

      // WHEN/THEN
      expect(() => api.root.addMethod('GET', integ))
        .toThrow('Cannot determine the VPC of the load balancer. Provide vpcLink to AlbIntegration, or import the load balancer with a vpc.');
    });

    test('works with a vpcLink', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const vpcLink = new apigwv2.VpcLink(stack, 'VpcLink', { vpc });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(importListener(stack), {
        vpcLink,
        importedListener: { loadBalancer: importAlb(stack), port: 80 },
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          Type: 'HTTP_PROXY',
          ConnectionType: 'VPC_LINK',
          ConnectionId: { Ref: 'VpcLink42ED6FF0' },
          IntegrationTarget: ALB_ARN,
          Uri: 'http://my-alb.example.com:80',
        },
      });
    });

    test('creates a VPC link when the load balancer is imported with a vpc', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(importListener(stack), {
        importedListener: { loadBalancer: importAlb(stack, vpc), port: 8080 },
      }));

      // THEN
      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
        GroupId: 'sg-12345678',
        FromPort: 8080,
        ToPort: 8080,
      });
      template.hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          ConnectionType: 'VPC_LINK',
          IntegrationTarget: ALB_ARN,
          Uri: 'http://my-alb.example.com:8080',
        },
      });
    });

    test('loadBalancerDnsName overrides the DNS name of the imported load balancer', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(importListener(stack), {
        importedListener: { loadBalancer: importAlb(stack, vpc), port: 80 },
        loadBalancerDnsName: 'alias.example.com',
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          Uri: 'http://alias.example.com:80',
        },
      });
    });

    test('renders a token port as a reference in the URI', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const port = new cdk.CfnParameter(stack, 'Port', { type: 'Number' });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(importListener(stack), {
        importedListener: { loadBalancer: importAlb(stack, vpc), port: port.valueAsNumber },
      }));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          Uri: { 'Fn::Join': ['', ['http://my-alb.example.com:', { Ref: 'Port' }]] },
        },
      });
    });

    describe('load balancer imported without a DNS name', () => {
      function importAlbWithoutDnsName(stack: cdk.Stack) {
        return elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ImportedAlb', {
          loadBalancerArn: ALB_ARN,
          securityGroupId: 'sg-12345678',
          vpc: new ec2.Vpc(stack, 'Vpc'),
        });
      }

      test('uses loadBalancerDnsName', () => {
        // GIVEN
        const stack = new cdk.Stack();
        const api = new apigateway.RestApi(stack, 'Api');

        // WHEN
        api.root.addMethod('GET', new apigateway.AlbIntegration(importListener(stack), {
          importedListener: { loadBalancer: importAlbWithoutDnsName(stack), port: 80 },
          loadBalancerDnsName: 'alias.example.com',
        }));

        // THEN
        Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
          Integration: { Uri: 'http://alias.example.com:80' },
        });
      });

      test('fails when loadBalancerDnsName is missing', () => {
        // GIVEN
        const stack = new cdk.Stack();
        const api = new apigateway.RestApi(stack, 'Api');
        const integ = new apigateway.AlbIntegration(importListener(stack), {
          importedListener: { loadBalancer: importAlbWithoutDnsName(stack), port: 80 },
        });

        // WHEN/THEN
        expect(() => api.root.addMethod('GET', integ)).toThrow(/'loadBalancerDnsName' was not provided/);
      });
    });

    test('works with a listener from ApplicationListener.fromLookup', () => {
      // GIVEN
      const stack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const listener = elbv2.ApplicationListener.fromLookup(stack, 'LookedUpListener', {
        listenerArn: LISTENER_ARN,
      });

      const api = new apigateway.RestApi(stack, 'Api');

      // WHEN
      api.root.addMethod('GET', new apigateway.AlbIntegration(listener, {
        importedListener: { loadBalancer: importAlb(stack, vpc), port: 80 },
      }));

      // THEN
      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          ConnectionType: 'VPC_LINK',
          IntegrationTarget: ALB_ARN,
          Uri: 'http://my-alb.example.com:80',
        },
      });
    });

    test.each([
      ['includes a resolved load balancer ARN', ALB_ARN, { loadBalancerArn: ALB_ARN, vpcLinkId: 'vpclink-id' }],
      ['omits an unresolved load balancer ARN', cdk.Fn.importValue('AlbArn'), { vpcLinkId: 'vpclink-id' }],
    ])('deploymentToken %s', (_, loadBalancerArn, expected) => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');
      const method = new apigateway.RestApi(stack, 'Api').root.addMethod('GET');
      const integ = new apigateway.AlbIntegration(importListener(stack), {
        vpcLink: apigwv2.VpcLink.fromVpcLinkAttributes(stack, 'VpcLink', { vpcLinkId: 'vpclink-id', vpc }),
        importedListener: {
          loadBalancer: elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ImportedAlb', {
            loadBalancerArn,
            securityGroupId: 'sg-12345678',
            loadBalancerDnsName: 'my-alb.example.com',
          }),
          port: 80,
        },
      });

      // THEN
      expect(JSON.parse(integ.bind(method).deploymentToken!)).toEqual(expected);
    });
  });
});
