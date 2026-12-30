import { Match, Template } from '../../../assertions';
import { AutoScalingGroup } from '../../../aws-autoscaling';
import { Certificate } from '../../../aws-certificatemanager';
import * as ec2 from '../../../aws-ec2';
import { MachineImage } from '../../../aws-ec2';
import * as ecs from '../../../aws-ecs';
import { AsgCapacityProvider } from '../../../aws-ecs';
import { ApplicationLoadBalancer, ApplicationProtocol, ApplicationProtocolVersion, IpAddressType, NetworkLoadBalancer } from '../../../aws-elasticloadbalancingv2';
import { PublicHostedZone } from '../../../aws-route53';
import * as cloudmap from '../../../aws-servicediscovery';
import * as cdk from '../../../core';
import * as ecsPatterns from '../../lib';
import { acknowledgeTestValidationRules } from '../util';

describe('ApplicationLoadBalancedEc2Service', () => {
  test('ECS loadbalanced construct', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
        environment: {
          TEST_ENVIRONMENT_VARIABLE1: 'test environment variable 1 value',
          TEST_ENVIRONMENT_VARIABLE2: 'test environment variable 2 value',
        },
        dockerLabels: { label1: 'labelValue1', label2: 'labelValue2' },
        entryPoint: ['echo', 'ecs-is-awesome'],
        command: ['/bin/bash'],
      },
      desiredCount: 2,
      ipAddressType: IpAddressType.DUAL_STACK,
    });

    // THEN - stack contains a load balancer and a service
    Template.fromStack(stack).resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Scheme: 'internet-facing',
      Type: 'application',
      IpAddressType: 'dualstack',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DesiredCount: 2,
      LaunchType: 'EC2',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: [
        Match.objectLike({
          Environment: [
            {
              Name: 'TEST_ENVIRONMENT_VARIABLE1',
              Value: 'test environment variable 1 value',
            },
            {
              Name: 'TEST_ENVIRONMENT_VARIABLE2',
              Value: 'test environment variable 2 value',
            },
          ],
          Memory: 1024,
          DockerLabels: {
            label1: 'labelValue1',
            label2: 'labelValue2',
          },
          EntryPoint: ['echo', 'ecs-is-awesome'],
          Command: ['/bin/bash'],
        }),
      ],
    });
  });

  test('multiple capacity provider strategies are set', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);

    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider1', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup1', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider2', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup2', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
      },
      capacityProviderStrategies: [
        {
          capacityProvider: 'AutoScalingGroupProvider1',
          base: 1,
          weight: 1,
        },
        {
          capacityProvider: 'AutoScalingGroupProvider2',
          base: 0,
          weight: 2,
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      CapacityProviderStrategy: Match.arrayEquals([
        {
          Base: 1,
          CapacityProvider: 'AutoScalingGroupProvider1',
          Weight: 1,
        },
        {
          Base: 0,
          CapacityProvider: 'AutoScalingGroupProvider2',
          Weight: 2,
        },
      ]),
    });
  });

  test('test ECS loadbalanced construct with memoryReservationMiB', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryReservationMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
      },
    });

    // THEN - stack contains a load balancer and a service
    Template.fromStack(stack).resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: [
        Match.objectLike({
          MemoryReservation: 1024,
        }),
      ],
    });
  });

  test('creates AWS Cloud Map service for Private DNS namespace with application load balanced ec2 service', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'MyVpc', {});
    const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    cluster.addDefaultCloudMapNamespace({
      name: 'foo.com',
      type: cloudmap.NamespaceType.DNS_PRIVATE,
    });

    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      taskImageOptions: {
        containerPort: 8000,
        image: ecs.ContainerImage.fromRegistry('hello'),
      },
      cloudMapOptions: {
        name: 'myApp',
      },
      memoryLimitMiB: 512,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      ServiceRegistries: [
        {
          ContainerName: 'web',
          ContainerPort: 8000,
          RegistryArn: {
            'Fn::GetAtt': [
              'ServiceCloudmapServiceDE76B29D',
              'Arn',
            ],
          },
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ServiceDiscovery::Service', {
      DnsConfig: {
        DnsRecords: [
          {
            TTL: 60,
            Type: 'SRV',
          },
        ],
        NamespaceId: {
          'Fn::GetAtt': [
            'EcsClusterDefaultServiceDiscoveryNamespaceB0971B2F',
            'Id',
          ],
        },
        RoutingPolicy: 'MULTIVALUE',
      },
      HealthCheckCustomConfig: {
        FailureThreshold: 1,
      },
      Name: 'myApp',
      NamespaceId: {
        'Fn::GetAtt': [
          'EcsClusterDefaultServiceDiscoveryNamespaceB0971B2F',
          'Id',
        ],
      },
    });
  });

  test('throws if desiredTaskCount is 0', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // THEN
    expect(() =>
      new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
        cluster,
        memoryLimitMiB: 1024,
        taskImageOptions: {
          image: ecs.ContainerImage.fromRegistry('test'),
        },
        desiredCount: 0,
      }),
    ).toThrow(/You must specify a desiredCount greater than 0/);
  });

  test('having *HealthyPercent properties', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      desiredCount: 1,
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentConfiguration: {
        MinimumHealthyPercent: 100,
        MaximumPercent: 200,
      },
    });
  });

  test('includes provided protocol version properties', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const zone = new PublicHostedZone(stack, 'HostedZone', { zoneName: 'example.com' });

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      desiredCount: 1,
      domainName: 'api.example.com',
      domainZone: zone,
      protocol: ApplicationProtocol.HTTPS,
      protocolVersion: ApplicationProtocolVersion.GRPC,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      ProtocolVersion: 'GRPC',
    });
  });

  test('having deployment controller', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      deploymentController: {
        type: ecs.DeploymentControllerType.CODE_DEPLOY,
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentController: {
        Type: 'CODE_DEPLOY',
      },
    });
  });

  test('with circuit breaker', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      circuitBreaker: { rollback: true },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentConfiguration: {
        DeploymentCircuitBreaker: {
          Enable: true,
          Rollback: true,
        },
      },
      DeploymentController: {
        Type: 'ECS',
      },
    });
  });

  test('accepts previously created load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc, clusterName: 'MyCluster' });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const sg = new ec2.SecurityGroup(stack, 'SG', { vpc });
    const alb = new ApplicationLoadBalancer(stack, 'NLB', {
      vpc,
      securityGroup: sg,
    });
    const taskDef = new ecs.Ec2TaskDefinition(stack, 'TaskDef');
    const container = taskDef.addContainer('Container', {
      image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      memoryLimitMiB: 1024,
    });
    container.addPortMappings({ containerPort: 80 });

    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      loadBalancer: alb,
      taskDefinition: taskDef,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      LaunchType: 'EC2',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Type: 'application',
    });
  });

  test('accepts imported load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const albArn = 'arn:aws:elasticloadbalancing:us-west-2:123456789012:loadbalancer/app/my-load-balancer/50dc6c495c0c9188';
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc, clusterName: 'MyCluster' });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const sg = new ec2.SecurityGroup(stack, 'SG', { vpc });
    const alb = ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(stack, 'ALB', {
      loadBalancerArn: albArn,
      vpc,
      securityGroupId: sg.securityGroupId,
      loadBalancerDnsName: 'MyName',
    });
    const taskDef = new ecs.Ec2TaskDefinition(stack, 'TaskDef');
    const container = taskDef.addContainer('Container', {
      image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      memoryLimitMiB: 1024,
    });
    container.addPortMappings({
      containerPort: 80,
    });
    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      loadBalancer: alb,
      taskDefinition: taskDef,
    });
    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      LaunchType: 'EC2',
      LoadBalancers: [Match.objectLike({ ContainerName: 'Container', ContainerPort: 80 })],
    });
    Template.fromStack(stack).resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 1);
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      LoadBalancerArn: alb.loadBalancerArn,
      Port: 80,
    });
  });
  test('test ECS loadbalanced construct default/open security group', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryReservationMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
      },
    });
    // THEN - Stack contains no ingress security group rules
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupIngress: [Match.objectLike({
        CidrIp: '0.0.0.0/0',
        FromPort: 80,
        IpProtocol: 'tcp',
        ToPort: 80,
      })],
    });
  });

  test('test ECS loadbalanced construct closed security group', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const zone = new PublicHostedZone(stack, 'HostedZone', { zoneName: 'example.com' });
    // WHEN
    new ecsPatterns.ApplicationLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryReservationMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
      },
      domainName: 'api.example.com',
      domainZone: zone,
      certificate: Certificate.fromCertificateArn(stack, 'Cert', 'helloworld'),
      openListener: false,
      redirectHTTP: true,
    });
    // THEN - Stack contains no ingress security group rules
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupIngress: Match.absent(),
    });
  });
});

describe('NetworkLoadBalancedEc2Service', () => {
  test('setting command and entryPoint for taskImageOptions', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux2023(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
        entryPoint: ['sh', '-c'],
        command: ['./app/bin/start.sh --foo'],
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: [
        Match.objectLike({
          Image: '/aws/aws-example-app',
          EntryPoint: ['sh', '-c'],
          Command: ['./app/bin/start.sh --foo'],
        }),
      ],
    });
  });

  test('command, entryPoint and healthCheck are not rendered by default', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux2023(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: [
        Match.objectLike({
          EntryPoint: Match.absent(),
          Command: Match.absent(),
          HealthCheck: Match.absent(),
        }),
      ],
    });
  });

  test('setting healthCheck works', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux2023(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      },
      healthCheck: {
        command: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'],
        interval: cdk.Duration.minutes(1),
        retries: 5,
        startPeriod: cdk.Duration.minutes(1),
        timeout: cdk.Duration.minutes(1),
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: Match.arrayWith([
        Match.objectLike({
          HealthCheck: {
            Command: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'],
            Interval: 60,
            Retries: 5,
            StartPeriod: 60,
            Timeout: 60,
          },
        }),
      ]),
    });
  });

  test('healthCheck is ignored if a taskDefinition is provided', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux2023(),
      }),
    }));
    const taskDefinition = new ecs.Ec2TaskDefinition(stack, 'TaskDef');
    taskDefinition.addContainer('web', {
      image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      memoryLimitMiB: 1024,
      portMappings: [{ containerPort: 80 }],
    });

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      taskDefinition,
      healthCheck: {
        command: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'],
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: [
        Match.objectLike({
          Image: '/aws/aws-example-app',
          HealthCheck: Match.absent(),
        }),
      ],
    });
  });

  test('setting vpc and cluster throws error', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });

    // WHEN
    expect(() => new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      vpc,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      },
    })).toThrow();
  });

  test('multiple capacity provider strategies are set', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);

    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider1', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup1', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider2', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup2', {
        vpc,
        instanceType: new ec2.InstanceType('t3.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('test'),
      },
      capacityProviderStrategies: [
        {
          capacityProvider: 'AutoScalingGroupProvider1',
          base: 1,
          weight: 1,
        },
        {
          capacityProvider: 'AutoScalingGroupProvider2',
          base: 0,
          weight: 2,
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      CapacityProviderStrategy: Match.arrayEquals([
        {
          Base: 1,
          CapacityProvider: 'AutoScalingGroupProvider1',
          Weight: 1,
        },
        {
          Base: 0,
          CapacityProvider: 'AutoScalingGroupProvider2',
          Weight: 2,
        },
      ]),
    });
  });

  test('NLB - throws if desiredTaskCount is 0', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // THEN
    expect(() =>
      new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
        cluster,
        memoryLimitMiB: 1024,
        taskImageOptions: {
          image: ecs.ContainerImage.fromRegistry('test'),
        },
        desiredCount: 0,
      }),
    ).toThrow(/You must specify a desiredCount greater than 0/);
  });

  test('having *HealthyPercent properties', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      desiredCount: 1,
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentConfiguration: {
        MinimumHealthyPercent: 100,
        MaximumPercent: 200,
      },
    });
  });

  test('having  deployment controller', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      deploymentController: {
        type: ecs.DeploymentControllerType.CODE_DEPLOY,
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentController: {
        Type: 'CODE_DEPLOY',
      },
    });
  });

  test('with circuit breaker', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      circuitBreaker: { rollback: true },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      DeploymentConfiguration: {
        DeploymentCircuitBreaker: {
          Enable: true,
          Rollback: true,
        },
      },
      DeploymentController: {
        Type: 'ECS',
      },
    });
  });

  test('accepts previously created load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc, clusterName: 'MyCluster' });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const nlb = new NetworkLoadBalancer(stack, 'NLB', { vpc });
    const taskDef = new ecs.Ec2TaskDefinition(stack, 'TaskDef');
    const container = taskDef.addContainer('Container', {
      image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      memoryLimitMiB: 1024,
    });
    container.addPortMappings({ containerPort: 80 });

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      loadBalancer: nlb,
      taskDefinition: taskDef,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      LaunchType: 'EC2',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Type: 'network',
    });
  });

  test('accepts imported load balancer', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const nlbArn = 'arn:aws:elasticloadbalancing:us-west-2:123456789012:loadbalancer/app/my-load-balancer/50dc6c495c0c9188';
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc, clusterName: 'MyCluster' });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));
    const nlb = NetworkLoadBalancer.fromNetworkLoadBalancerAttributes(stack, 'NLB', {
      loadBalancerArn: nlbArn,
      vpc,
    });
    const taskDef = new ecs.Ec2TaskDefinition(stack, 'TaskDef');
    const container = taskDef.addContainer('Container', {
      image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      memoryLimitMiB: 1024,
    });
    container.addPortMappings({
      containerPort: 80,
    });

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      loadBalancer: nlb,
      desiredCount: 1,
      taskDefinition: taskDef,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
      LaunchType: 'EC2',
      LoadBalancers: [Match.objectLike({ ContainerName: 'Container', ContainerPort: 80 })],
    });
    Template.fromStack(stack).resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 1);
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      LoadBalancerArn: nlb.loadBalancerArn,
      Port: 80,
    });
  });

  test('specify IPV6 address type for NLB', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'DefaultAutoScalingGroupProvider', {
      autoScalingGroup: new AutoScalingGroup(stack, 'DefaultAutoScalingGroup', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      },
      ipAddressType: IpAddressType.DUAL_STACK,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      IpAddressType: 'dualstack',
    });
  });

  test('setting listenerCertificate create ELB listener with port 443, TLS protocal and certificate, Target group with port 443 and TLS protocol', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const certificate = Certificate.fromCertificateArn(stack, 'Cert', 'helloworld');
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider1', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup1', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      listenerCertificate: certificate,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 443,
      Protocol: 'TLS',
      Certificates: [{
        CertificateArn: 'helloworld',
      }],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 443,
      Protocol: 'TLS',
    });
  });

  test('not setting listenerCertificate create ELB listener with port 80 and TCP protocal, Target group with port 80 and TCP protocol', () => {
    // GIVEN
    const stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'VPC');
    const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
    cluster.addAsgCapacityProvider(new AsgCapacityProvider(stack, 'AutoScalingGroupProvider1', {
      autoScalingGroup: new AutoScalingGroup(stack, 'AutoScalingGroup1', {
        vpc,
        instanceType: new ec2.InstanceType('t2.micro'),
        machineImage: MachineImage.latestAmazonLinux(),
      }),
    }));

    // WHEN
    new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
      cluster,
      memoryLimitMiB: 1024,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 80,
      Protocol: 'TCP',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
      Port: 80,
      Protocol: 'TCP',
    });
  });
});
