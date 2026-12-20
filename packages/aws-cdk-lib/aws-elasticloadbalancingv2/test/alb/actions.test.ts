import { Annotations, Match, Template } from '../../../assertions';
import * as cognito from '../../../aws-cognito';
import * as ec2 from '../../../aws-ec2';
import * as cdk from '../../../core';
import * as elbv2 from '../../lib';

let stack: cdk.Stack;
let group1: elbv2.ApplicationTargetGroup;
let group2: elbv2.ApplicationTargetGroup;
let lb: elbv2.ApplicationLoadBalancer;

beforeEach(() => {
  stack = new cdk.Stack();
  const vpc = new ec2.Vpc(stack, 'Stack');
  group1 = new elbv2.ApplicationTargetGroup(stack, 'TargetGroup1', { vpc, port: 80 });
  group2 = new elbv2.ApplicationTargetGroup(stack, 'TargetGroup2', { vpc, port: 80 });
  lb = new elbv2.ApplicationLoadBalancer(stack, 'LB', { vpc });
});

describe('tests', () => {
  test('Forward action legacy rendering', () => {
    // WHEN
    lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.forward([group1]),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
  });

  test('Forward to multiple targetgroups with an Action and stickiness', () => {
    // WHEN
    lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.forward([group1, group2], {
        stickinessDuration: cdk.Duration.hours(1),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          ForwardConfig: {
            TargetGroupStickinessConfig: {
              DurationSeconds: 3600,
              Enabled: true,
            },
            TargetGroups: [
              {
                TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
              },
              {
                TargetGroupArn: { Ref: 'TargetGroup2D571E5D7' },
              },
            ],
          },
          Type: 'forward',
        },
      ],
    });
  });

  test('Weighted forward to multiple targetgroups with an Action', () => {
    // WHEN
    lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.weightedForward([
        { targetGroup: group1, weight: 10 },
        { targetGroup: group2, weight: 50 },
      ], {
        stickinessDuration: cdk.Duration.hours(1),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          ForwardConfig: {
            TargetGroupStickinessConfig: {
              DurationSeconds: 3600,
              Enabled: true,
            },
            TargetGroups: [
              {
                TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
                Weight: 10,
              },
              {
                TargetGroupArn: { Ref: 'TargetGroup2D571E5D7' },
                Weight: 50,
              },
            ],
          },
          Type: 'forward',
        },
      ],
    });
  });

  test('Chaining OIDC authentication action', () => {
    // WHEN
    const listener = lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.authenticateOidc({
        authorizationEndpoint: 'A',
        clientId: 'B',
        clientSecret: cdk.SecretValue.unsafePlainText('C'),
        issuer: 'D',
        tokenEndpoint: 'E',
        userInfoEndpoint: 'F',
        sessionTimeout: cdk.Duration.days(1),
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });
    listener.addAction('AdditionalOidcAuthenticationAction', {
      priority: 1,
      conditions: [elbv2.ListenerCondition.pathPatterns(['/page*'])],
      action: elbv2.ListenerAction.authenticateOidc({
        authorizationEndpoint: 'A',
        clientId: 'B',
        clientSecret: cdk.SecretValue.unsafePlainText('C'),
        issuer: 'D',
        tokenEndpoint: 'E',
        userInfoEndpoint: 'F',
        sessionTimeout: cdk.Duration.days(1),
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          AuthenticateOidcConfig: {
            AuthorizationEndpoint: 'A',
            ClientId: 'B',
            ClientSecret: 'C',
            Issuer: 'D',
            TokenEndpoint: 'E',
            UserInfoEndpoint: 'F',
            // SessionTimeout in DefaultActions is string
            SessionTimeout: '86400',
          },
          Order: 1,
          Type: 'authenticate-oidc',
        },
        {
          Order: 2,
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Actions: [
        {
          AuthenticateOidcConfig: {
            AuthorizationEndpoint: 'A',
            ClientId: 'B',
            ClientSecret: 'C',
            Issuer: 'D',
            TokenEndpoint: 'E',
            UserInfoEndpoint: 'F',
            // SessionTimeout in Actions is number
            SessionTimeout: 86400,
          },
          Order: 1,
          Type: 'authenticate-oidc',
        },
        {
          Order: 2,
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
  });

  test('OIDC authentication action allows HTTPS outbound', () => {
    // WHEN
    lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.authenticateOidc({
        authorizationEndpoint: 'A',
        clientId: 'B',
        clientSecret: cdk.SecretValue.unsafePlainText('C'),
        issuer: 'D',
        tokenEndpoint: 'E',
        userInfoEndpoint: 'F',
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'Automatically created Security Group for ELB LB',
      SecurityGroupEgress: [
        {
          CidrIp: '0.0.0.0/0',
          Description: 'Allow to IdP endpoint',
          FromPort: 443,
          IpProtocol: 'tcp',
          ToPort: 443,
        },
      ],
      SecurityGroupIngress: [
        {
          CidrIp: '0.0.0.0/0',
          Description: 'Allow from anyone on port 80',
          FromPort: 80,
          IpProtocol: 'tcp',
          ToPort: 80,
        },
      ],
      VpcId: { Ref: 'Stack8A423254' },
    });
  });

  test('OIDC authentication action not allows HTTPS outbound when allowHttpsOutbound is false', () => {
    // WHEN
    lb.addListener('Listener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.authenticateOidc({
        allowHttpsOutbound: false,
        authorizationEndpoint: 'A',
        clientId: 'B',
        clientSecret: cdk.SecretValue.unsafePlainText('C'),
        issuer: 'D',
        tokenEndpoint: 'E',
        userInfoEndpoint: 'F',
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'Automatically created Security Group for ELB LB',
      SecurityGroupEgress: [
        {
          CidrIp: '255.255.255.255/32',
          Description: 'Disallow all traffic',
          FromPort: 252,
          IpProtocol: 'icmp',
          ToPort: 86,
        },
      ],
      SecurityGroupIngress: [
        {
          CidrIp: '0.0.0.0/0',
          Description: 'Allow from anyone on port 80',
          FromPort: 80,
          IpProtocol: 'tcp',
          ToPort: 80,
        },
      ],
      VpcId: { Ref: 'Stack8A423254' },
    });
  });

  test('Add default Action and add Action with conditions', () => {
    // GIVEN
    const listener = lb.addListener('Listener', { port: 80 });

    // WHEN
    listener.addAction('Action1', {
      action: elbv2.ListenerAction.forward([group1]),
    });

    listener.addAction('Action2', {
      conditions: [elbv2.ListenerCondition.hostHeaders(['example.com'])],
      priority: 10,
      action: elbv2.ListenerAction.forward([group2]),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Actions: [
        {
          TargetGroupArn: { Ref: 'TargetGroup2D571E5D7' },
          Type: 'forward',
        },
      ],
    });
  });

  test('Add Action with multiple Conditions', () => {
    // GIVEN
    const listener = lb.addListener('Listener', { port: 80 });

    // WHEN
    listener.addAction('Action1', {
      action: elbv2.ListenerAction.forward([group1]),
    });

    listener.addAction('Action2', {
      conditions: [
        elbv2.ListenerCondition.hostHeaders(['example.com']),
        elbv2.ListenerCondition.sourceIps(['1.1.1.1/32']),
      ],
      priority: 10,
      action: elbv2.ListenerAction.forward([group2]),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Actions: [
        {
          TargetGroupArn: { Ref: 'TargetGroup2D571E5D7' },
          Type: 'forward',
        },
      ],
      Conditions: [
        {
          Field: 'host-header',
          HostHeaderConfig: {
            Values: [
              'example.com',
            ],
          },
        },
        {
          Field: 'source-ip',
          SourceIpConfig: {
            Values: [
              '1.1.1.1/32',
            ],
          },
        },
      ],
    });
  });

  test('throw error for invalid path pattern for redirect action', () => {
    // GIVEN
    const listener = lb.addListener('Listener', { port: 80 });

    // THEN
    expect(() => {
      listener.addAction('RedirectAction', {
        action: elbv2.ListenerAction.redirect({
          protocol: elbv2.ApplicationProtocol.HTTPS,
          path: 'example',
        }),
      });
    }).toThrow('Redirect path must start with a \'/\', got: example');
  });

  test('Chaining JWT authentication action', () => {
    // WHEN
    const listener = lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });
    listener.addAction('AdditionalJwtAuthenticationAction', {
      priority: 1,
      conditions: [elbv2.ListenerCondition.pathPatterns(['/api/*'])],
      action: elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          JwtValidationConfig: {
            Issuer: 'https://issuer.example.com',
            JwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
          },
          Order: 1,
          Type: 'jwt-validation',
        },
        {
          Order: 2,
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Actions: [
        {
          JwtValidationConfig: {
            Issuer: 'https://issuer.example.com',
            JwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
          },
          Order: 1,
          Type: 'jwt-validation',
        },
        {
          Order: 2,
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupEgress: [
        {
          CidrIp: '255.255.255.255/32',
          Description: 'Disallow all traffic',
          FromPort: 252,
          IpProtocol: 'icmp',
          ToPort: 86,
        },
      ],
    });
    // existing authenticateJwt() users get no new warning
    Annotations.fromStack(stack).hasNoWarning('/Default/LB/Listener', Match.anyValue());
  });

  test('JWT authentication action allows HTTPS outbound when allowHttpsOutbound is true', () => {
    // WHEN
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
        allowHttpsOutbound: true,
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupEgress: [
        {
          CidrIp: '0.0.0.0/0',
          Description: 'Allow to JWKS endpoint',
          FromPort: 443,
          IpProtocol: 'tcp',
          ToPort: 443,
        },
      ],
    });
  });

  test('JWT authentication requires HTTPS listener', () => {
    // WHEN/THEN
    expect(() => {
      lb.addListener('Listener', {
        port: 80,
        defaultAction: elbv2.ListenerAction.authenticateJwt({
          issuer: 'https://issuer.example.com',
          jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
          next: elbv2.ListenerAction.forward([group1]),
        }),
      });
    }).toThrow('JWT authentication requires an HTTPS listener. Please use ApplicationProtocol.HTTPS for the listener protocol.');
  });

  test('throws error when jwksEndpoint does not use HTTPS', () => {
    expect(() => {
      elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: 'http://issuer.example.com/.well-known/jwks.json',
        next: elbv2.ListenerAction.forward([group1]),
      });
    }).toThrow('JWKS endpoint must use HTTPS protocol, got: http://issuer.example.com/.well-known/jwks.json');
  });

  test('throws error when jwksEndpoint exceeds 256 characters', () => {
    const longEndpoint = 'https://issuer.example.com/' + 'a'.repeat(256);
    expect(() => {
      elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: longEndpoint,
        next: elbv2.ListenerAction.forward([group1]),
      });
    }).toThrow(`JWKS endpoint must be 256 characters or fewer, got ${longEndpoint.length} characters`);
  });

  test('throws error when issuer exceeds 256 characters', () => {
    const longIssuer = 'https://issuer.example.com/' + 'a'.repeat(256);
    expect(() => {
      elbv2.ListenerAction.authenticateJwt({
        issuer: longIssuer,
        jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
        next: elbv2.ListenerAction.forward([group1]),
      });
    }).toThrow(`Issuer must be 256 characters or fewer, got ${longIssuer.length} characters`);
  });

  test('Chaining JWT authentication action with Cognito User Pool', () => {
    // GIVEN
    const userPool = new cognito.UserPool(stack, 'UserPool');

    // WHEN
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          JwtValidationConfig: {
            Issuer: {
              'Fn::Join': ['', [
                'https://cognito-idp.',
                { Ref: 'AWS::Region' },
                '.amazonaws.com/',
                { Ref: 'UserPool6BA7E5F2' },
              ]],
            },
            JwksEndpoint: {
              'Fn::Join': ['', [
                'https://cognito-idp.',
                { Ref: 'AWS::Region' },
                '.amazonaws.com/',
                { Ref: 'UserPool6BA7E5F2' },
                '/.well-known/jwks.json',
              ]],
            },
          },
          Order: 1,
          Type: 'jwt-validation',
        },
        {
          Order: 2,
          TargetGroupArn: { Ref: 'TargetGroup1E5480F51' },
          Type: 'forward',
        },
      ],
    });
  });

  test('authenticateJwtWithCognito allows HTTPS outbound by default', () => {
    // GIVEN
    const userPool = new cognito.UserPool(stack, 'UserPool');
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupEgress: [
        {
          CidrIp: '0.0.0.0/0',
          Description: 'Allow to JWKS endpoint',
          FromPort: 443,
          IpProtocol: 'tcp',
          ToPort: 443,
        },
      ],
    });
  });

  test('authenticateJwtWithCognito adds no outbound rule when allowHttpsOutbound is false', () => {
    // GIVEN
    const userPool = new cognito.UserPool(stack, 'UserPool');
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        next: elbv2.ListenerAction.forward([group1]),
        allowHttpsOutbound: false,
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupEgress: [
        {
          CidrIp: '255.255.255.255/32',
          Description: 'Disallow all traffic',
          FromPort: 252,
          IpProtocol: 'icmp',
          ToPort: 86,
        },
      ],
    });
    Annotations.fromStack(stack).hasNoWarning('/Default/LB/Listener', Match.anyValue());
  });

  test('authenticateJwtWithCognito uses the region of an imported user pool', () => {
    // GIVEN
    const userPool = cognito.UserPool.fromUserPoolArn(stack, 'ImportedPool',
      'arn:aws:cognito-idp:eu-west-1:123456789012:userpool/eu-west-1_ABCDEFGHI');

    // WHEN
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: Match.arrayWith([
        Match.objectLike({
          JwtValidationConfig: {
            Issuer: 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ABCDEFGHI',
            JwksEndpoint: 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ABCDEFGHI/.well-known/jwks.json',
          },
        }),
      ]),
    });
  });

  test('authenticateJwtWithCognito uses the updated issuer format', () => {
    // GIVEN
    const userPool = cognito.UserPool.fromUserPoolArn(stack, 'ImportedPool',
      'arn:aws:cognito-idp:eu-west-1:123456789012:userpool/eu-west-1_ABCDEFGHI');

    // WHEN
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        issuerType: elbv2.CognitoIssuerType.UPDATED,
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: Match.arrayWith([
        Match.objectLike({
          JwtValidationConfig: {
            Issuer: 'https://issuer-cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ABCDEFGHI',
            JwksEndpoint: 'https://issuer-cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ABCDEFGHI/.well-known/jwks.json',
          },
        }),
      ]),
    });
  });

  test('authenticateJwtWithCognito renders additional claims', () => {
    // GIVEN
    const userPool = new cognito.UserPool(stack, 'UserPool');
    const client = userPool.addClient('Client');

    // WHEN
    lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.authenticateJwtWithCognito({
        userPool,
        additionalClaims: [
          { name: 'client_id', format: elbv2.JwtClaimFormat.SINGLE_STRING, values: [client.userPoolClientId] },
          { name: 'token_use', format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['access'] },
        ],
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: Match.arrayWith([
        Match.objectLike({
          JwtValidationConfig: Match.objectLike({
            AdditionalClaims: [
              { Name: 'client_id', Format: 'single-string', Values: [stack.resolve(client.userPoolClientId)] },
              { Name: 'token_use', Format: 'single-string', Values: ['access'] },
            ],
          }),
        }),
      ]),
    });
  });

  test('authenticateJwt renders additional claims on a listener rule', () => {
    // GIVEN
    const listener = lb.addListener('Listener', {
      protocol: elbv2.ApplicationProtocol.HTTPS,
      port: 443,
      certificates: [elbv2.ListenerCertificate.fromArn('arn:aws:acm:us-east-1:123456789012:certificate/test-cert')],
      defaultAction: elbv2.ListenerAction.fixedResponse(404),
    });

    // WHEN
    listener.addAction('Jwt', {
      priority: 10,
      conditions: [elbv2.ListenerCondition.pathPatterns(['/api/*'])],
      action: elbv2.ListenerAction.authenticateJwt({
        issuer: 'https://issuer.example.com',
        jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
        additionalClaims: [
          { name: 'scope', format: elbv2.JwtClaimFormat.SPACE_SEPARATED_VALUES, values: ['read', 'write'] },
        ],
        next: elbv2.ListenerAction.forward([group1]),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Actions: Match.arrayWith([
        Match.objectLike({
          Type: 'jwt-validation',
          JwtValidationConfig: {
            Issuer: 'https://issuer.example.com',
            JwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
            AdditionalClaims: [
              { Name: 'scope', Format: 'space-separated-values', Values: ['read', 'write'] },
            ],
          },
        }),
      ]),
    });
  });

  test.each(['exp', 'iss', 'nbf', 'iat'])('additional claims can\'t use the %s claim', (name) => {
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims: [{ name, format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['x'] }],
      next: elbv2.ListenerAction.forward([group1]),
    })).toThrow(`The '${name}' claim is validated by default and can't be used as an additional claim`);
  });

  test.each([0, 11])('additional claims must have between 1 and 10 values (%d)', (count) => {
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims: [{ name: 'aud', format: elbv2.JwtClaimFormat.STRING_ARRAY, values: Array(count).fill('x') }],
      next: elbv2.ListenerAction.forward([group1]),
    })).toThrow(`Claim 'aud' must have between 1 and 10 values, got ${count}`);
  });

  test.each([
    ['10 claims', Array.from({ length: 10 }, (_, i) => ({ name: `claim${i}`, format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['x'] }))],
    ['10 values', [{ name: 'aud', format: elbv2.JwtClaimFormat.STRING_ARRAY, values: Array(10).fill('x') }]],
    ['256-character value', [{ name: 'aud', format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['a'.repeat(256)] }]],
    ['space in a single-string value', [{ name: 'note', format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['read write'] }]],
    ['space in a string-array value', [{ name: 'groups', format: elbv2.JwtClaimFormat.STRING_ARRAY, values: ['team a'] }]],
  ])('additional claims accept the upper limits (%s)', (_name, additionalClaims) => {
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims,
      next: elbv2.ListenerAction.forward([group1]),
    })).not.toThrow();
  });

  test('at most 10 additional claims can be specified', () => {
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims: Array.from({ length: 11 }, (_, i) => ({ name: `claim${i}`, format: elbv2.JwtClaimFormat.SINGLE_STRING, values: ['x'] })),
      next: elbv2.ListenerAction.forward([group1]),
    })).toThrow('At most 10 additional claims can be specified, got 11');
  });

  test('additional claim values must be 256 characters or fewer', () => {
    const longValue = 'a'.repeat(257);
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims: [{ name: 'aud', format: elbv2.JwtClaimFormat.SINGLE_STRING, values: [longValue] }],
      next: elbv2.ListenerAction.forward([group1]),
    })).toThrow('Each value of claim \'aud\' must be 256 characters or fewer, got 257 characters');
  });

  test('space-separated claim values can\'t contain spaces', () => {
    expect(() => elbv2.ListenerAction.authenticateJwt({
      issuer: 'https://issuer.example.com',
      jwksEndpoint: 'https://issuer.example.com/.well-known/jwks.json',
      additionalClaims: [{ name: 'scope', format: elbv2.JwtClaimFormat.SPACE_SEPARATED_VALUES, values: ['read write'] }],
      next: elbv2.ListenerAction.forward([group1]),
    })).toThrow('Values of claim \'scope\' can\'t contain spaces when the format is space-separated-values, got \'read write\'');
  });
});
