import { Annotations, Match, Template } from '../../../assertions';
import * as ec2 from '../../../aws-ec2';
import * as ecs from '../../../aws-ecs';
import * as events from '../../../aws-events';
import * as iam from '../../../aws-iam';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import { ScheduledFargateTask } from '../../lib';
import { acknowledgeTestValidationRules } from '../util';

test('Can create a scheduled Fargate Task - with only required props', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    State: 'ENABLED',
    Targets: [
      {
        Arn: { 'Fn::GetAtt': ['EcsCluster97242B84', 'Arn'] },
        EcsParameters: {
          LaunchType: 'FARGATE',
          NetworkConfiguration: {
            AwsVpcConfiguration: {
              AssignPublicIp: 'DISABLED',
              SecurityGroups: [
                {
                  'Fn::GetAtt': [
                    'ScheduledFargateTaskScheduledTaskDefSecurityGroupE075BC19',
                    'GroupId',
                  ],
                },
              ],
              Subnets: [
                {
                  Ref: 'VpcPrivateSubnet1Subnet536B997A',
                },
              ],
            },
          },
          TaskCount: 1,
          TaskDefinitionArn: { Ref: 'ScheduledFargateTaskScheduledTaskDef521FA675' },
        },
        Id: 'Target0',
        Input: '{}',
        RoleArn: { 'Fn::GetAtt': ['ScheduledFargateTaskScheduledTaskDefEventsRole6CE19522', 'Arn'] },
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTaskScheduledTaskDefScheduledContainerLogGroup4134B16C',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer',
      },
    ],
  });
});

test('Can create a scheduled Fargate Task - with optional props', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    enabled: false,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
      cpu: 2048,
      ephemeralStorageGiB: 100,
      environment: { TRIGGER: 'CloudWatch Events' },
    },
    desiredTaskCount: 2,
    schedule: events.Schedule.expression('rate(1 minute)'),
    ruleName: 'sample-scheduled-task-rule',
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Name: 'sample-scheduled-task-rule',
    State: 'DISABLED',
    Targets: [
      {
        Arn: { 'Fn::GetAtt': ['EcsCluster97242B84', 'Arn'] },
        EcsParameters: {
          LaunchType: 'FARGATE',
          NetworkConfiguration: {
            AwsVpcConfiguration: {
              AssignPublicIp: 'DISABLED',
              SecurityGroups: [
                {
                  'Fn::GetAtt': [
                    'ScheduledFargateTaskScheduledTaskDefSecurityGroupE075BC19',
                    'GroupId',
                  ],
                },
              ],
              Subnets: [
                {
                  Ref: 'VpcPrivateSubnet1Subnet536B997A',
                },
              ],
            },
          },
          TaskCount: 2,
          TaskDefinitionArn: { Ref: 'ScheduledFargateTaskScheduledTaskDef521FA675' },
        },
        Id: 'Target0',
        Input: '{}',
        RoleArn: { 'Fn::GetAtt': ['ScheduledFargateTaskScheduledTaskDefEventsRole6CE19522', 'Arn'] },
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Environment: [
          {
            Name: 'TRIGGER',
            Value: 'CloudWatch Events',
          },
        ],
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTaskScheduledTaskDefScheduledContainerLogGroup4134B16C',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer',
      },
    ],
    EphemeralStorage: {
      SizeInGiB: 100,
    },
  });
});

test('Scheduled Fargate Task - with MemoryReservation defined', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTaskScheduledTaskDefScheduledContainerLogGroup4134B16C',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer',
      },
    ],
  });
});

test('Scheduled Fargate Task - with Command defined', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      command: ['-c', '4', 'amazon.com'],
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Command: [
          '-c',
          '4',
          'amazon.com',
        ],
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTaskScheduledTaskDefScheduledContainerLogGroup4134B16C',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer',
      },
    ],
  });
});

test('Scheduled Fargate Task - with subnetSelection defined', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', {
    maxAzs: 1,
    subnetConfiguration: [
      { name: 'Public', cidrMask: 28, subnetType: ec2.SubnetType.PUBLIC },
    ],
  });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
    },
    subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      Match.objectLike({
        EcsParameters: Match.objectLike({
          NetworkConfiguration: {
            AwsVpcConfiguration: Match.objectLike({
              AssignPublicIp: 'ENABLED',
              Subnets: [
                {
                  Ref: 'VpcPublicSubnet1Subnet5C2D37C4',
                },
              ],
            }),
          },
        }),
      }),
    ],
  });
});

test('Scheduled Fargate Task - can take 8 vCpu and 60GB memory sizes', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 61440,
      cpu: 8192,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', Match.objectLike({
    Cpu: '8192',
    Memory: '61440',
  }),
  );
});

test('Scheduled Fargate Task - with platformVersion defined', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
    platformVersion: ecs.FargatePlatformVersion.VERSION1_4,
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        Arn: { 'Fn::GetAtt': ['EcsCluster97242B84', 'Arn'] },
        EcsParameters: {
          LaunchType: 'FARGATE',
          NetworkConfiguration: {
            AwsVpcConfiguration: {
              AssignPublicIp: 'DISABLED',
              SecurityGroups: [
                {
                  'Fn::GetAtt': [
                    'ScheduledFargateTaskScheduledTaskDefSecurityGroupE075BC19',
                    'GroupId',
                  ],
                },
              ],
              Subnets: [
                {
                  Ref: 'VpcPrivateSubnet1Subnet536B997A',
                },
              ],
            },
          },
          PlatformVersion: '1.4.0',
          TaskCount: 1,
          TaskDefinitionArn: { Ref: 'ScheduledFargateTaskScheduledTaskDef521FA675' },
        },
        Id: 'Target0',
        Input: '{}',
        RoleArn: { 'Fn::GetAtt': ['ScheduledFargateTaskScheduledTaskDefEventsRole6CE19522', 'Arn'] },
      },
    ],
  });
});

test('Scheduled Fargate Task - with securityGroups defined', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });
  const sg = new ec2.SecurityGroup(stack, 'SG', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
    securityGroups: [sg],
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        Arn: { 'Fn::GetAtt': ['EcsCluster97242B84', 'Arn'] },
        EcsParameters: {
          LaunchType: 'FARGATE',
          NetworkConfiguration: {
            AwsVpcConfiguration: {
              AssignPublicIp: 'DISABLED',
              SecurityGroups: [{
                'Fn::GetAtt': [
                  'SGADB53937',
                  'GroupId',
                ],
              }],
              Subnets: [
                {
                  Ref: 'VpcPrivateSubnet1Subnet536B997A',
                },
              ],
            },
          },
          TaskCount: 1,
          TaskDefinitionArn: { Ref: 'ScheduledFargateTaskScheduledTaskDef521FA675' },
        },
        Id: 'Target0',
        Input: '{}',
        RoleArn: { 'Fn::GetAtt': ['ScheduledFargateTaskScheduledTaskDefEventsRole6CE19522', 'Arn'] },
      },
    ],
  });
});

test('Scheduled Fargate Task - exposes ECS Task', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  const scheduledFargateTask = new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  expect(scheduledFargateTask.task).toBeDefined();
});

test('Scheduled Fargate Task shows warning when minute is not defined in cron', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.cron({}),
  });

  // THEN
  Annotations.fromStack(stack).hasWarning('/Default', "cron: If you don't pass 'minute', by default the event runs every minute. Pass 'minute: '*'' if that's what you intend, or 'minute: 0' to run once per hour instead. [ack: @aws-cdk/aws-events:scheduleWillRunEveryMinute]");
});

test('Scheduled Fargate Task shows no warning when minute is * in cron', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.cron({ minute: '*' }),
  });

  // THEN
  Annotations.fromStack(stack).hasNoWarning('/Default', Match.anyValue());
});

test('Scheduled Fargate Task - with tag propagation', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', {
    maxAzs: 1,
    subnetConfiguration: [
      { name: 'Public', cidrMask: 28, subnetType: ec2.SubnetType.PUBLIC },
    ],
  });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
    },
    subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
    schedule: events.Schedule.expression('rate(1 minute)'),
    propagateTags: ecs.PropagatedTagSource.TASK_DEFINITION,
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      Match.objectLike({
        EcsParameters: Match.objectLike({
          PropagateTags: ecs.PropagatedTagSource.TASK_DEFINITION,
        }),
      }),
    ],
  });
});

test('Scheduled Fargate Task - with list of tags', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', {
    maxAzs: 1,
    subnetConfiguration: [
      { name: 'Public', cidrMask: 28, subnetType: ec2.SubnetType.PUBLIC },
    ],
  });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
    },
    subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
    schedule: events.Schedule.expression('rate(1 minute)'),
    tags: [
      {
        key: 'my-tag',
        value: 'my-tag-value',
      },
    ],
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      Match.objectLike({
        EcsParameters: Match.objectLike({
          TagList: [
            {
              Key: 'my-tag',
              Value: 'my-tag-value',
            },
          ],
        }),
      }),
    ],
  });
});

test('Scheduled Fargate Task - with unused properties', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
    taskDefinition: new ecs.FargateTaskDefinition(stack, 'ScheduledFargateTaskDefinition'),
    cpu: 256,
    memoryLimitMiB: 512,
    runtimePlatform: {
      cpuArchitecture: ecs.CpuArchitecture.X86_64,
    },
  });

  // THEN
  Annotations.fromStack(stack).hasWarning(
    '/Default/ScheduledFargateTask',
    Match.stringLikeRegexp('Property \'taskDefinition\' is ignored, use \'scheduledFargateTaskDefinitionOptions\' or \'scheduledFargateTaskImageOptions\' instead.'),
  );
  Annotations.fromStack(stack).hasWarning('/Default/ScheduledFargateTask', Match.stringLikeRegexp('Property \'cpu\' is ignored, use \'scheduledFargateTaskImageOptions.cpu\' instead.'));
  Annotations.fromStack(stack).hasWarning('/Default/ScheduledFargateTask', Match.stringLikeRegexp('Property \'memoryLimitMiB\' is ignored, use \'scheduledFargateTaskImageOptions.memoryLimitMiB\' instead.'));
  Annotations.fromStack(stack).hasWarning('/Default/ScheduledFargateTask', Match.stringLikeRegexp('Property \'runtimePlatform\' is ignored, enable the feature flag'));
});

test('Can create a scheduled Fargate Task - with customized container name', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      containerName: 'ScheduledContainer1',
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  new ScheduledFargateTask(stack, 'ScheduledFargateTask2', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      containerName: 'ScheduledContainer2',
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTaskScheduledTaskDefScheduledContainer1LogGroup8B9B3038',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer1',
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: [
      {
        Essential: true,
        Image: 'henk',
        LogConfiguration: {
          LogDriver: 'awslogs',
          Options: {
            'awslogs-group': {
              Ref: 'ScheduledFargateTask2ScheduledTaskDefScheduledContainer2LogGroupF8B295FB',
            },
            'awslogs-stream-prefix': 'ScheduledFargateTask2',
            'awslogs-region': {
              Ref: 'AWS::Region',
            },
          },
        },
        Name: 'ScheduledContainer2',
      },
    ],
  });
});

test('Scheduled Fargate Task - with custom role', () => {
  // GIVEN
  const stack = new cdk.Stack();
  acknowledgeTestValidationRules(stack);
  const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
  const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });
  const role = iam.Role.fromRoleArn(stack, 'CustomRole', 'arn:aws:iam::123456789012:role/CustomRole');

  new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
    cluster,
    scheduledFargateTaskImageOptions: {
      image: ecs.ContainerImage.fromRegistry('henk'),
      memoryLimitMiB: 512,
    },
    schedule: events.Schedule.expression('rate(1 minute)'),
    role,
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        RoleArn: 'arn:aws:iam::123456789012:role/CustomRole',
      },
    ],
  });
});

describe('runtimePlatform in scheduledFargateTaskImageOptions', () => {
  const flag = cxapi.ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK;
  const warningId = '@aws-cdk/aws-ecs-patterns:scheduledFargateTaskRuntimePlatformIgnored';

  function createTask(
    context: Record<string, boolean> | undefined,
    runtimePlatform?: ecs.RuntimePlatform,
    size?: { cpu: number; memoryLimitMiB: number },
  ) {
    const app = new cdk.App({ context });
    const stack = new cdk.Stack(app, 'Stack');
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const cluster = new ecs.Cluster(stack, 'EcsCluster', { vpc });
    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster,
      scheduledFargateTaskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('henk'),
        runtimePlatform,
        ...size,
      },
      schedule: events.Schedule.expression('rate(1 minute)'),
    });
    return stack;
  }

  test.each([
    [
      'ARM64 on Linux',
      { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
      { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    ],
    [
      'only the CPU architecture',
      { cpuArchitecture: ecs.CpuArchitecture.ARM64 },
      { CpuArchitecture: 'ARM64', OperatingSystemFamily: Match.absent() },
    ],
  ])('is passed to the task definition with the feature flag enabled: %s', (_, runtimePlatform, expected) => {
    const stack = createTask({ [flag]: true }, runtimePlatform);

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: expected });
    Annotations.fromStack(stack).hasNoWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp(warningId));
  });

  test('is passed to the task definition for Windows with the feature flag enabled', () => {
    const stack = createTask(
      { [flag]: true },
      { cpuArchitecture: ecs.CpuArchitecture.X86_64, operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE },
      { cpu: 1024, memoryLimitMiB: 2048 },
    );

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'X86_64', OperatingSystemFamily: 'WINDOWS_SERVER_2022_CORE' },
    });
  });

  test.each([
    ['not set', undefined],
    ['disabled', { [flag]: false }],
  ])('is ignored with a warning when the feature flag is %s', (_, context) => {
    const stack = createTask(context, {
      cpuArchitecture: ecs.CpuArchitecture.ARM64,
      operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: Match.absent() });
    Annotations.fromStack(stack).hasWarning(
      '/Stack/ScheduledFargateTask',
      Match.stringLikeRegexp(`Property 'scheduledFargateTaskImageOptions.runtimePlatform' is ignored, enable the feature flag '${flag}' to use it.*${warningId}`),
    );
  });

  test.each([
    ['X86_64 on Linux', { cpuArchitecture: ecs.CpuArchitecture.X86_64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX }],
    ['only X86_64', { cpuArchitecture: ecs.CpuArchitecture.X86_64 }],
    ['only Linux', { operatingSystemFamily: ecs.OperatingSystemFamily.LINUX }],
  ])('gives no warning with the feature flag disabled when the task runs on that platform anyway: %s', (_, runtimePlatform) => {
    const stack = createTask({ [flag]: false }, runtimePlatform);

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: Match.absent() });
    Annotations.fromStack(stack).hasNoWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp(warningId));
  });

  test('gives a warning for Windows with the feature flag disabled', () => {
    const stack = createTask({ [flag]: false }, { operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: Match.absent() });
    Annotations.fromStack(stack).hasWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp(warningId));
  });

  test.each([true, false])('of an own task definition is kept (feature flag: %s)', (enabled) => {
    const stack = new cdk.Stack(new cdk.App({ context: { [flag]: enabled } }), 'Stack');
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDef', {
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
    });
    taskDefinition.addContainer('App', { image: ecs.ContainerImage.fromRegistry('henk') });

    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster: new ecs.Cluster(stack, 'EcsCluster', { vpc }),
      scheduledFargateTaskDefinitionOptions: { taskDefinition },
      schedule: events.Schedule.expression('rate(1 minute)'),
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::ECS::TaskDefinition', 1);
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    });
    Annotations.fromStack(stack).hasNoWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp('runtimePlatform'));
  });

  test.each([true, false])('is not rendered and gives no warning when it is not set (feature flag: %s)', (enabled) => {
    const stack = createTask({ [flag]: enabled });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: Match.absent() });
    Annotations.fromStack(stack).hasNoWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp(warningId));
  });
});

describe('runtimePlatform on the construct', () => {
  const flag = cxapi.ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK;
  const arm64 = { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX };
  const x86 = { cpuArchitecture: ecs.CpuArchitecture.X86_64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX };
  const image = ecs.ContainerImage.fromRegistry('henk');
  const ignored = 'Property \'runtimePlatform\' is ignored';

  function createStack(enabled: boolean) {
    const stack = new cdk.Stack(new cdk.App({ context: { [flag]: enabled } }), 'Stack');
    acknowledgeTestValidationRules(stack);
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    return { stack, cluster: new ecs.Cluster(stack, 'EcsCluster', { vpc }), schedule: events.Schedule.expression('rate(1 minute)') };
  }

  test('is passed to the task definition with the feature flag enabled', () => {
    const { stack, cluster, schedule } = createStack(true);

    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster,
      schedule,
      runtimePlatform: arm64,
      scheduledFargateTaskImageOptions: { image },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    });
    Annotations.fromStack(stack).hasNoWarning('/Stack/ScheduledFargateTask', Match.stringLikeRegexp(ignored));
  });

  test('is ignored with a warning when scheduledFargateTaskImageOptions sets it too', () => {
    const { stack, cluster, schedule } = createStack(true);

    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster,
      schedule,
      runtimePlatform: arm64,
      scheduledFargateTaskImageOptions: { image, runtimePlatform: x86 },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'X86_64', OperatingSystemFamily: 'LINUX' },
    });
    Annotations.fromStack(stack).hasWarning(
      '/Stack/ScheduledFargateTask',
      Match.stringLikeRegexp(`${ignored}, because 'scheduledFargateTaskImageOptions.runtimePlatform' is set.`),
    );
  });

  test('is ignored with a warning when the feature flag is disabled', () => {
    const { stack, cluster, schedule } = createStack(false);

    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster,
      schedule,
      runtimePlatform: arm64,
      scheduledFargateTaskImageOptions: { image },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: Match.absent() });
    Annotations.fromStack(stack).hasWarning(
      '/Stack/ScheduledFargateTask',
      Match.stringLikeRegexp(`${ignored}, enable the feature flag '${flag}' to use it.`),
    );
  });

  test.each([true, false])('is ignored with a warning when an own task definition is used (feature flag: %s)', (enabled) => {
    const { stack, cluster, schedule } = createStack(enabled);
    const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDef', { runtimePlatform: arm64 });
    taskDefinition.addContainer('App', { image });

    new ScheduledFargateTask(stack, 'ScheduledFargateTask', {
      cluster,
      schedule,
      runtimePlatform: x86,
      scheduledFargateTaskDefinitionOptions: { taskDefinition },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    });
    Annotations.fromStack(stack).hasWarning(
      '/Stack/ScheduledFargateTask',
      Match.stringLikeRegexp(`${ignored}, set it on your own task definition instead.`),
    );
  });
});
