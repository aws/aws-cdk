import { testDeprecated } from '@aws-cdk/cdk-build-tools';
import type * as constructs from 'constructs';
import { Match, Template } from '../../../assertions';
import * as acm from '../../../aws-certificatemanager';
import * as ec2 from '../../../aws-ec2';
import * as targets from '../../../aws-elasticloadbalancingv2-targets';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as elbv2 from '../../lib';
import { FakeSelfRegisteringTarget } from '../helpers';

describe('tests', () => {
  test('Trivial add listener', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    lb.addListener('Listener', {
      port: 443,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TCP',
      Port: 443,
    });
  });

  test('Can add target groups', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('Listener', { port: 443 });
    const group = new elbv2.NetworkTargetGroup(stack, 'TargetGroup', { vpc, port: 80 });

    // WHEN
    listener.addTargetGroups('Default', group);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          TargetGroupArn: { Ref: 'TargetGroup3D7CD9B8' },
          Type: 'forward',
        },
      ],
    });
  });

  testDeprecated('Can implicitly create target groups', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('Listener', { port: 443 });

    // WHEN
    listener.addTargets('Targets', {
      port: 80,
      targets: [new targets.InstanceIdTarget('i-12345')],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          TargetGroupArn: { Ref: 'LBListenerTargetsGroup76EF81E8' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      VpcId: { Ref: 'Stack8A423254' },
      Port: 80,
      Protocol: 'TCP',
      Targets: [
        { Id: 'i-12345' },
      ],
    });
  });

  testDeprecated('implicitly created target group inherits protocol', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('Listener', { port: 9700, protocol: elbv2.Protocol.TCP_UDP });

    // WHEN
    listener.addTargets('Targets', {
      port: 9700,
      targets: [new targets.InstanceIdTarget('i-12345')],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      DefaultActions: [
        {
          TargetGroupArn: { Ref: 'LBListenerTargetsGroup76EF81E8' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      VpcId: { Ref: 'Stack8A423254' },
      Port: 9700,
      Protocol: 'TCP_UDP',
      Targets: [
        { Id: 'i-12345' },
      ],
    });
  });

  testDeprecated('implicitly created target group but overrides inherited protocol', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const cert = new acm.Certificate(stack, 'Certificate', {
      domainName: 'example.com',
    });

    // WHEN
    const listener = lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TLS,
      certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
      sslPolicy: elbv2.SslPolicy.TLS12,
    });

    // WHEN
    listener.addTargets('Targets', {
      port: 80,
      protocol: elbv2.Protocol.TCP,
      targets: [new targets.InstanceIdTarget('i-12345')],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TLS',
      Port: 443,
      Certificates: [
        { CertificateArn: { Ref: 'Certificate4E7ABB08' } },
      ],
      SslPolicy: 'ELBSecurityPolicy-TLS-1-2-2017-01',
      DefaultActions: [
        {
          TargetGroupArn: { Ref: 'LBListenerTargetsGroup76EF81E8' },
          Type: 'forward',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      VpcId: { Ref: 'Stack8A423254' },
      Port: 80,
      Protocol: 'TCP',
      Targets: [
        { Id: 'i-12345' },
      ],
    });
  });

  test('Enable health check for targets', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('Listener', { port: 443 });

    // WHEN
    const group = listener.addTargets('Group', {
      port: 80,
      targets: [new FakeSelfRegisteringTarget(stack, 'Target', vpc)],
    });
    group.configureHealthCheck({
      interval: cdk.Duration.seconds(30),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      HealthCheckIntervalSeconds: 30,
    });
  });

  test('Enable taking a dependency on an NLB target group\'s load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('Listener', { port: 443 });
    const group = listener.addTargets('Group', {
      port: 80,
      targets: [new FakeSelfRegisteringTarget(stack, 'Target', vpc)],
    });

    // WHEN
    new ResourceWithLBDependency(stack, 'MyResource', group);

    // THEN
    Template.fromStack(stack).templateMatches(Match.objectLike({
      Resources: {
        MyResource: {
          Type: 'Test::Resource',
          DependsOn: [
            // 2nd dependency is there because of the structure of the construct tree.
            // It does not harm.
            'LBListenerGroupGroup79B304FF',
            'LBListener49E825B4',
          ],
        },
      },
    }));
  });

  test('Trivial add TLS listener', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const cert = new acm.Certificate(stack, 'Certificate', {
      domainName: 'example.com',
    });

    // WHEN
    lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TLS,
      certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
      sslPolicy: elbv2.SslPolicy.TLS12,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TLS',
      Port: 443,
      Certificates: [
        { CertificateArn: { Ref: 'Certificate4E7ABB08' } },
      ],
      SslPolicy: 'ELBSecurityPolicy-TLS-1-2-2017-01',
    });
  });

  test('Trivial add TLS listener with ALPN', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const cert = new acm.Certificate(stack, 'Certificate', {
      domainName: 'example.com',
    });

    // WHEN
    lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TLS,
      alpnPolicy: elbv2.AlpnPolicy.HTTP2_ONLY,
      certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
      sslPolicy: elbv2.SslPolicy.TLS12,
      defaultTargetGroups: [
        new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 }),
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TLS',
      Port: 443,
      AlpnPolicy: ['HTTP2Only'],
      Certificates: [{ CertificateArn: { Ref: 'Certificate4E7ABB08' } }],
      SslPolicy: 'ELBSecurityPolicy-TLS-1-2-2017-01',
    });
  });

  test('Incompatible Protocol with ALPN', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    expect(() => lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TCP,
      alpnPolicy: elbv2.AlpnPolicy.HTTP2_OPTIONAL,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    })).toThrow(/Protocol must be TLS when alpnPolicy have been specified/);
  });

  test('Invalid Protocol listener', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    expect(() => lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.HTTP,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    })).toThrow(/The protocol must be one of TCP, TLS, UDP, TCP_UDP\. Found HTTP/);
  });

  test('Invalid Listener Target Healthcheck Interval', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('PublicListener', { port: 80 });
    const targetGroup = listener.addTargets('ECS', {
      port: 80,
      healthCheck: {
        interval: cdk.Duration.seconds(350),
      },
    });

    const validationErrors: string[] = targetGroup.node.validate();
    const intervalError = validationErrors.find((err) => /Health check interval '350' not supported. Must be between/.test(err));
    expect(intervalError).toBeDefined();
  });

  test('validation error if invalid health check protocol', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('PublicListener', { port: 80 });
    const targetGroup = listener.addTargets('ECS', {
      port: 80,
      healthCheck: {
        interval: cdk.Duration.seconds(60),
      },
    });

    targetGroup.configureHealthCheck({
      interval: cdk.Duration.seconds(30),
      protocol: elbv2.Protocol.UDP,
    });

    // THEN
    const validationErrors: string[] = targetGroup.node.validate();
    expect(validationErrors).toEqual(["Health check protocol 'UDP' is not supported. Must be one of [HTTP, HTTPS, TCP]"]);
  });

  test('validation error if invalid path health check protocol', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('PublicListener', { port: 80 });
    const targetGroup = listener.addTargets('ECS', {
      port: 80,
      healthCheck: {
        interval: cdk.Duration.seconds(60),
      },
    });

    targetGroup.configureHealthCheck({
      interval: cdk.Duration.seconds(30),
      protocol: elbv2.Protocol.TCP,
      path: '/',
    });

    // THEN
    const validationErrors: string[] = targetGroup.node.validate();
    expect(validationErrors).toEqual([
      "'TCP' health checks do not support the path property. Must be one of [HTTP, HTTPS]",
    ]);
  });

  test('validation error if invalid timeout health check', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('PublicListener', { port: 80 });
    const targetGroup = listener.addTargets('ECS', {
      port: 80,
      healthCheck: {
        interval: cdk.Duration.seconds(60),
      },
    });

    targetGroup.configureHealthCheck({
      interval: cdk.Duration.seconds(150),
      protocol: elbv2.Protocol.HTTP,
      timeout: cdk.Duration.seconds(130),
    });

    // THEN
    const validationErrors: string[] = targetGroup.node.validate();
    const timeoutError = validationErrors.find((err) => /Health check timeout '130' not supported. Must be a number between/.test(err));
    expect(timeoutError).toBeDefined();
  });

  test('validation error if Health check timeout is greater than the interval', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const listener = lb.addListener('PublicListener', { port: 80 });
    const targetGroup = listener.addTargets('ECS', {
      port: 80,
      healthCheck: {
        interval: cdk.Duration.seconds(60),
      },
    });

    targetGroup.configureHealthCheck({
      interval: cdk.Duration.seconds(30),
      protocol: elbv2.Protocol.HTTP,
      timeout: cdk.Duration.seconds(40),
    });

    // THEN
    const validationErrors: string[] = targetGroup.node.validate();
    expect(validationErrors).toEqual([
      'Health check interval must be greater than or equal to the timeout; received interval 30, timeout 40.',
    ]);
  });

  test('Protocol & certs TLS listener', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    expect(() => lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TLS,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    })).toThrow(/When the protocol is set to TLS, you must specify certificates/);
  });

  test('TLS and certs specified listener', () => {
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
    const cert = new acm.Certificate(stack, 'Certificate', {
      domainName: 'example.com',
    });

    expect(() => lb.addListener('Listener', {
      port: 443,
      protocol: elbv2.Protocol.TCP,
      certificates: [{ certificateArn: cert.certificateArn }],
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    })).toThrow(/Protocol must be TLS when certificates have been specified/);
  });

  test('Can pass multiple certificates to network listener constructor', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    lb.addListener('Listener', {
      port: 443,
      certificates: [
        importedCertificate(stack, 'cert1'),
        importedCertificate(stack, 'cert2'),
      ],
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TLS',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerCertificate', {
      Certificates: [{ CertificateArn: 'cert2' }],
    });
  });

  test('Can add multiple certificates to network listener after construction', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    const listener = lb.addListener('Listener', {
      port: 443,
      certificates: [
        importedCertificate(stack, 'cert1'),
      ],
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
    });

    listener.addCertificates('extra', [
      importedCertificate(stack, 'cert2'),
    ]);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TLS',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerCertificate', {
      Certificates: [{ CertificateArn: 'cert2' }],
    });
  });

  test('not allowed to specify defaultTargetGroups and defaultAction together', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const group = new elbv2.NetworkTargetGroup(stack, 'TargetGroup', { vpc, port: 80 });
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    expect(() => {
      lb.addListener('Listener1', {
        port: 80,
        defaultTargetGroups: [group],
        defaultAction: elbv2.NetworkListenerAction.forward([group]),
      });
    }).toThrow(/Specify at most one/);
  });

  test('Can look up an NetworkListener', () => {
    // GIVEN
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'stack', {
      env: {
        account: '123456789012',
        region: 'us-west-2',
      },
    });

    // WHEN
    const listener = elbv2.NetworkListener.fromLookup(stack, 'a', {
      loadBalancerTags: {
        some: 'tag',
      },
    });

    // THEN
    Template.fromStack(stack).resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 0);
    expect(listener.listenerArn).toEqual('arn:aws:elasticloadbalancing:us-west-2:123456789012:listener/network/my-load-balancer/50dc6c495c0c9188/f2f7dc8efc522ab2');
  });

  test('Create Listener with TCP idle timeout', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    new elbv2.NetworkListener(stack, 'Listener', {
      loadBalancer: lb,
      port: 443,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      tcpIdleTimeout: cdk.Duration.seconds(100),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TCP',
      Port: 443,
      ListenerAttributes: Match.arrayWith([
        {
          Key: 'tcp.idle_timeout.seconds',
          Value: '100',
        },
      ]),
    });
  });

  test('Add Listener with TCP idle timeout', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    lb.addListener('Listener', {
      port: 443,
      defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      tcpIdleTimeout: cdk.Duration.seconds(100),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Protocol: 'TCP',
      Port: 443,
      ListenerAttributes: Match.arrayWith([
        {
          Key: 'tcp.idle_timeout.seconds',
          Value: '100',
        },
      ]),
    });
  });

  test('throws when tcpIdleTimeout is set with UDP.', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const group = new elbv2.NetworkTargetGroup(stack, 'TargetGroup', { vpc, port: 80, protocol: elbv2.Protocol.UDP });
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    expect(() => {
      lb.addListener('Listener1', {
        port: 80,
        defaultAction: elbv2.NetworkListenerAction.forward([group]),
        tcpIdleTimeout: cdk.Duration.seconds(100),
        protocol: elbv2.Protocol.UDP,
      });
    }).toThrow('\`tcpIdleTimeout\` cannot be set when `protocol` is `Protocol.UDP`.');
  });

  test('throws when tcpIdleTimeout is smaller than 1 second.', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const group = new elbv2.NetworkTargetGroup(stack, 'TargetGroup', { vpc, port: 80 });
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    expect(() => {
      lb.addListener('Listener1', {
        port: 80,
        defaultAction: elbv2.NetworkListenerAction.forward([group]),
        tcpIdleTimeout: cdk.Duration.millis(1),
      });
    }).toThrow('\`tcpIdleTimeout\` must be between 60 and 6000 seconds, got 1 milliseconds.');
  });

  test.each([1, 10000])('throws when tcpIdleTimeout is invalid seconds, got: %d seconds', (tcpIdleTimeoutSeconds) => {
    // GIVEN
    const stack = new cdk.Stack();
    const vpc = new ec2.Vpc(stack, 'Stack');
    const group = new elbv2.NetworkTargetGroup(stack, 'TargetGroup', { vpc, port: 80 });
    const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

    // WHEN
    expect(() => {
      lb.addListener('Listener1', {
        port: 80,
        defaultAction: elbv2.NetworkListenerAction.forward([group]),
        tcpIdleTimeout: cdk.Duration.seconds(tcpIdleTimeoutSeconds),
      });
    }).toThrow(`\`tcpIdleTimeout\` must be between 60 and 6000 seconds, got ${tcpIdleTimeoutSeconds} seconds.`);
  });

  describe('Post-quantum TLS policy feature flag', () => {
    test('Does not set explicit SSL policy when feature flag is disabled', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.ELB_USE_POST_QUANTUM_TLS_POLICY]: false,
        },
      });
      const stack = new cdk.Stack(app, 'Stack');
      const vpc = new ec2.Vpc(stack, 'VPC');
      const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
      const cert = new acm.Certificate(stack, 'Certificate', {
        domainName: 'example.com',
      });

      // WHEN
      lb.addListener('Listener', {
        port: 443,
        protocol: elbv2.Protocol.TLS,
        certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
        defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      });

      // THEN - no explicit SslPolicy should be set
      Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        SslPolicy: Match.absent(),
      });
    });

    test('Uses post-quantum TLS policy when feature flag is enabled', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.ELB_USE_POST_QUANTUM_TLS_POLICY]: true,
        },
      });
      const stack = new cdk.Stack(app, 'Stack');
      const vpc = new ec2.Vpc(stack, 'VPC');
      const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
      const cert = new acm.Certificate(stack, 'Certificate', {
        domainName: 'example.com',
      });

      // WHEN
      lb.addListener('Listener', {
        port: 443,
        protocol: elbv2.Protocol.TLS,
        certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
        defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        SslPolicy: 'ELBSecurityPolicy-TLS13-1-2-PQ-2025-09',
      });
    });

    test('Explicit SSL policy overrides feature flag', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.ELB_USE_POST_QUANTUM_TLS_POLICY]: true,
        },
      });
      const stack = new cdk.Stack(app, 'Stack');
      const vpc = new ec2.Vpc(stack, 'VPC');
      const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
      const cert = new acm.Certificate(stack, 'Certificate', {
        domainName: 'example.com',
      });

      // WHEN
      lb.addListener('Listener', {
        port: 443,
        protocol: elbv2.Protocol.TLS,
        certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
        sslPolicy: elbv2.SslPolicy.TLS12,
        defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        SslPolicy: 'ELBSecurityPolicy-TLS-1-2-2017-01',
      });
    });

    test('TCP listeners are not affected by feature flag', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.ELB_USE_POST_QUANTUM_TLS_POLICY]: true,
        },
      });
      const stack = new cdk.Stack(app, 'Stack');
      const vpc = new ec2.Vpc(stack, 'VPC');
      const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });

      // WHEN
      lb.addListener('Listener', {
        port: 80,
        protocol: elbv2.Protocol.TCP,
        defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        SslPolicy: Match.absent(),
      });
    });
  });

  describe('RFC 9151 (CNSA 1.0) SSL policies', () => {
    test.each([
      [elbv2.SslPolicy.RFC9151_TLS13_13, 'ELBSecurityPolicy-TLS13-1-3-RFC9151-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12, 'ELBSecurityPolicy-TLS13-1-2-RFC9151-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12_EXT0, 'ELBSecurityPolicy-TLS13-1-2-Ext0-RFC9151-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12_INTEROP1, 'ELBSecurityPolicy-TLS13-1-2-RFC9151-INTEROP1-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12_INTEROP2, 'ELBSecurityPolicy-TLS13-1-2-RFC9151-INTEROP2-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12_INTEROP3, 'ELBSecurityPolicy-TLS13-1-2-RFC9151-INTEROP3-FIPS-2023-07'],
      [elbv2.SslPolicy.RFC9151_TLS13_12_INTEROP4, 'ELBSecurityPolicy-TLS13-1-2-RFC9151-INTEROP4-FIPS-2023-07'],
    ])('sets SslPolicy %s on a TLS listener', (sslPolicy, expected) => {
      // GIVEN
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'VPC');
      const lb = new elbv2.NetworkLoadBalancer(stack, 'LB', { vpc });
      const cert = new acm.Certificate(stack, 'Certificate', {
        domainName: 'example.com',
      });

      // WHEN
      lb.addListener('Listener', {
        port: 443,
        protocol: elbv2.Protocol.TLS,
        certificates: [elbv2.ListenerCertificate.fromCertificateManager(cert)],
        sslPolicy,
        defaultTargetGroups: [new elbv2.NetworkTargetGroup(stack, 'Group', { vpc, port: 80 })],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        SslPolicy: expected,
      });
    });
  });
});

class ResourceWithLBDependency extends cdk.CfnResource {
  constructor(scope: constructs.Construct, id: string, targetGroup: elbv2.ITargetGroup) {
    super(scope, id, { type: 'Test::Resource' });
    this.node.addDependency(targetGroup.loadBalancerAttached);
  }
}

function importedCertificate(stack: cdk.Stack,
  certificateArn = 'arn:aws:certificatemanager:123456789012:testregion:certificate/fd0b8392-3c0e-4704-81b6-8edf8612c852') {
  return acm.Certificate.fromCertificateArn(stack, certificateArn, certificateArn);
}
