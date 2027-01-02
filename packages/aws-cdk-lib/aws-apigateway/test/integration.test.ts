import { Match, Template } from '../../assertions';
import * as apigwv2 from '../../aws-apigatewayv2';
import * as ec2 from '../../aws-ec2';
import * as elbv2 from '../../aws-elasticloadbalancingv2';
import * as iam from '../../aws-iam';
import * as cdk from '../../core';
import * as apigw from '../lib';

describe('integration', () => {
  test('integration "credentialsRole" and "credentialsPassthrough" are mutually exclusive', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const role = new iam.Role(stack, 'MyRole', { assumedBy: new iam.ServicePrincipal('foo') });

    // THEN
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.AWS_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        credentialsPassthrough: true,
        credentialsRole: role,
      },
    })).toThrow(/'credentialsPassthrough' and 'credentialsRole' are mutually exclusive/);
  });

  test('integration connectionType VpcLink requires vpcLink to be set', () => {
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
      },
    })).toThrow(/'connectionType' of VPC_LINK requires 'vpcLink' or 'vpcLinkV2' prop to be set/);
  });

  test('uri is self determined from the NLB', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const link = new apigw.VpcLink(stack, 'link', {
      targets: [nlb],
    });
    const api = new apigw.RestApi(stack, 'restapi');
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
        vpcLink: link,
      },
    });
    api.root.addMethod('GET', integration);

    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Uri: {
          'Fn::Join': [
            '',
            [
              'http://',
              {
                'Fn::GetAtt': [
                  'NLB55158F82',
                  'DNSName',
                ],
              },
            ],
          ],
        },
      },
    });
  });

  test('uri must be set for VpcLink with multiple NLBs', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb1 = new elbv2.NetworkLoadBalancer(stack, 'NLB1', { vpc });
    const nlb2 = new elbv2.NetworkLoadBalancer(stack, 'NLB2', { vpc });
    const link = new apigw.VpcLink(stack, 'link', {
      targets: [nlb1, nlb2],
    });
    const api = new apigw.RestApi(stack, 'restapi');
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
        vpcLink: link,
      },
    });
    api.root.addMethod('GET', integration);
    expect(() => app.synth()).toThrow(/'uri' is required when there are more than one NLBs in the VPC Link/);
  });

  test('uri must be set when using an imported VpcLink', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app);
    const link = apigw.VpcLink.fromVpcLinkId(stack, 'link', 'vpclinkid');
    const api = new apigw.RestApi(stack, 'restapi');
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
        vpcLink: link,
      },
    });
    api.root.addMethod('GET', integration);
    expect(() => app.synth()).toThrow(/'uri' is required when the 'connectionType' is VPC_LINK/);
  });

  test('connectionType of INTERNET and vpcLink are mutually exclusive', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', {
      vpc,
    });
    const link = new apigw.VpcLink(stack, 'link', {
      targets: [nlb],
    });

    // THEN
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.INTERNET,
        vpcLink: link,
      },
    })).toThrow(/cannot set 'vpcLink' or 'vpcLinkV2' where 'connectionType' is INTERNET/);
  });

  test('vpcLink and vpcLinkV2 are mutually exclusive', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const link = new apigw.VpcLink(stack, 'link', { targets: [nlb] });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });

    // THEN
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        vpcLink: link,
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    })).toThrow(/'vpcLink' and 'vpcLinkV2' are mutually exclusive/);
  });

  test('connectionType of INTERNET and vpcLinkV2 are mutually exclusive', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });

    // THEN
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.INTERNET,
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    })).toThrow(/cannot set 'vpcLink' or 'vpcLinkV2' where 'connectionType' is INTERNET/);
  });

  test.each([
    apigw.IntegrationType.AWS,
    apigw.IntegrationType.AWS_PROXY,
    apigw.IntegrationType.MOCK,
  ])('vpcLinkV2 is rejected for %s integrations', (type) => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });

    // THEN
    expect(() => new apigw.Integration({
      type,
      integrationHttpMethod: 'POST',
      uri: 'arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn/invocations',
      options: {
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    })).toThrow(`'vpcLinkV2' can only be used with HTTP or HTTP_PROXY integrations, got: ${type}`);
  });

  test('vpcLinkV2 is accepted for HTTP integrations', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    api.root.addMethod('GET', new apigw.Integration({
      type: apigw.IntegrationType.HTTP,
      integrationHttpMethod: 'GET',
      uri: 'http://example.com',
      options: {
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        Type: 'HTTP',
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: 'linkV297272677' },
      },
    });
  });

  test('vpcLink renders ConnectionId without IntegrationTarget', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const link = new apigw.VpcLink(stack, 'link', { targets: [nlb] });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    api.root.addMethod('GET', new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
        vpcLink: link,
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: stack.getLogicalId(link.node.defaultChild as cdk.CfnElement) },
        IntegrationTarget: Match.absent(),
      },
    });
  });

  test('vpcLinkV2 works with an explicit connectionType of VPC_LINK', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    api.root.addMethod('GET', new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      uri: 'http://example.com',
      options: {
        connectionType: apigw.ConnectionType.VPC_LINK,
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: 'linkV297272677' },
        IntegrationTarget: { Ref: 'NLB55158F82' },
      },
    });
  });

  test('vpcLinkV2 requires uri', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });

    // THEN
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    })).toThrow(/'vpcLinkV2' requires 'uri' to be set/);
  });

  test('vpcLinkV2 configures a VPC_LINK connection to the integration target', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', { vpc });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    api.root.addMethod('GET', new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      uri: 'http://example.com',
      options: {
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        ConnectionType: 'VPC_LINK',
        ConnectionId: { Ref: 'linkV297272677' },
        IntegrationTarget: { Ref: 'NLB55158F82' },
        Uri: 'http://example.com',
      },
    });
  });

  test('vpcLinkV2.integrationTarget accepts an imported load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = elbv2.NetworkLoadBalancer.fromNetworkLoadBalancerAttributes(stack, 'ImportedNLB', {
      loadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/net/my-nlb/abc',
    });
    const linkV2 = new apigwv2.VpcLink(stack, 'linkV2', { vpc });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    api.root.addMethod('GET', new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      uri: 'http://example.com',
      options: {
        vpcLinkV2: { vpcLink: linkV2, integrationTarget: nlb },
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      Integration: {
        IntegrationTarget: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/net/my-nlb/abc',
      },
    });
  });

  test('connectionType is Match.absent() when vpcLink is not specified', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
    });
    api.root.addMethod('ANY', integration);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'ANY',
      Integration: {
        ConnectionType: Match.absent(),
      },
    });
  });

  test('connectionType defaults to VPC_LINK if vpcLink is configured', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'VPC');
    const nlb = new elbv2.NetworkLoadBalancer(stack, 'NLB', {
      vpc,
    });
    const link = new apigw.VpcLink(stack, 'link', {
      targets: [nlb],
    });
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        vpcLink: link,
      },
    });
    api.root.addMethod('ANY', integration);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'ANY',
      Integration: {
        ConnectionType: 'VPC_LINK',
      },
    });
  });

  test('validates timeout is valid', () => {
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        timeout: cdk.Duration.millis(2),
      },
    })).toThrow(/Integration timeout must be greater than 50 milliseconds/);

    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        timeout: cdk.Duration.seconds(50),
      },
    })).not.toThrow();
  });

  test('sets timeout', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const api = new apigw.RestApi(stack, 'restapi');

    // WHEN
    const integration = new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      integrationHttpMethod: 'ANY',
      options: {
        timeout: cdk.Duration.seconds(1),
      },
    });
    api.root.addMethod('ANY', integration);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'ANY',
      Integration: {
        TimeoutInMillis: 1000,
      },
    });
  });

  test('validates integrationHttpMethod is required for non-MOCK integration types', () => {
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.HTTP_PROXY,
      options: {
        timeout: cdk.Duration.seconds(15),
      },
    })).toThrow(/integrationHttpMethod is required for non-mock integration types/);
  });

  test('integrationHttpMethod can be omitted for MOCK integration type', () => {
    expect(() => new apigw.Integration({
      type: apigw.IntegrationType.MOCK,
      options: {
        timeout: cdk.Duration.seconds(15),
      },
    })).not.toThrow();
  });

  describe('responseTransferMode', () => {
    test.each([
      [apigw.ResponseTransferMode.STREAM, 'STREAM'],
      [apigw.ResponseTransferMode.BUFFERED, 'BUFFERED'],
      [undefined, Match.absent()],
    ])('responseTransferMode %s sets expected value (%s)', (transferMode, expectedMode) => {
      // GIVEN
      const stack = new cdk.Stack();
      const api = new apigw.RestApi(stack, 'my-api');

      // WHEN
      const integration = new apigw.Integration({
        type: apigw.IntegrationType.AWS_PROXY,
        integrationHttpMethod: 'ANY',
        options: {
          responseTransferMode: transferMode,
        },
      });
      api.root.addMethod('ANY', integration);

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        HttpMethod: 'ANY',
        Integration: {
          ResponseTransferMode: expectedMode,
        },
      });
    });
  });

  test.each([
    apigw.IntegrationType.AWS_PROXY,
    apigw.IntegrationType.HTTP_PROXY,
  ])('allows responseTransferMode STREAM with supported integration type %s', (integrationType) => {
    expect(() => new apigw.Integration({
      type: integrationType,
      integrationHttpMethod: 'ANY',
      options: {
        responseTransferMode: apigw.ResponseTransferMode.STREAM,
      },
    })).not.toThrow();
  });

  test.each([
    apigw.IntegrationType.AWS,
    apigw.IntegrationType.HTTP,
    apigw.IntegrationType.MOCK,
  ])('throws when responseTransferMode STREAM is used with unsupported integration type %s', (integrationType) => {
    expect(() => new apigw.Integration({
      type: integrationType,
      integrationHttpMethod: 'ANY',
      options: {
        responseTransferMode: apigw.ResponseTransferMode.STREAM,
      },
    })).toThrow(/ResponseTransferMode STREAM is only supported for AWS_PROXY and HTTP_PROXY integration types/);
  });
});
