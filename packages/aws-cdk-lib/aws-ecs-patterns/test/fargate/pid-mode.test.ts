import type { Construct } from 'constructs';
import { Match, Template } from '../../../assertions';
import * as ecs from '../../../aws-ecs';
import { Stack } from '../../../core';
import type { ApplicationLoadBalancedFargateServiceProps } from '../../lib';
import {
  ApplicationLoadBalancedFargateService,
  ApplicationMultipleTargetGroupsFargateService,
  NetworkLoadBalancedFargateService,
  NetworkMultipleTargetGroupsFargateService,
  QueueProcessingFargateService,
} from '../../lib';
import { acknowledgeTestValidationRules } from '../util';

const image = ecs.ContainerImage.fromRegistry('test');
const taskImageOptions = { image };

type ServiceProps = Pick<ApplicationLoadBalancedFargateServiceProps, 'taskDefinition' | 'cpu' | 'memoryLimitMiB' | 'runtimePlatform' | 'pidMode'>;
type ServiceFactory = (scope: Construct, props: ServiceProps) => Construct;

const services: Array<[string, ServiceFactory]> = [
  ['ApplicationLoadBalancedFargateService', (scope, props) => new ApplicationLoadBalancedFargateService(scope, 'Service', { ...(props.taskDefinition ? {} : { taskImageOptions }), ...props })],
  ['ApplicationMultipleTargetGroupsFargateService', (scope, props) => new ApplicationMultipleTargetGroupsFargateService(scope, 'Service', { ...(props.taskDefinition ? {} : { taskImageOptions }), ...props })],
  ['NetworkLoadBalancedFargateService', (scope, props) => new NetworkLoadBalancedFargateService(scope, 'Service', { ...(props.taskDefinition ? {} : { taskImageOptions }), ...props })],
  ['NetworkMultipleTargetGroupsFargateService', (scope, props) => new NetworkMultipleTargetGroupsFargateService(scope, 'Service', { ...(props.taskDefinition ? {} : { taskImageOptions }), ...props })],
  ['QueueProcessingFargateService', (scope, props) => new QueueProcessingFargateService(scope, 'Service', { ...(props.taskDefinition ? {} : { image }), ...props })],
];

describe.each(services)('pidMode on %s', (_, createService) => {
  let stack: Stack;

  beforeEach(() => {
    stack = new Stack();
    acknowledgeTestValidationRules(stack);
  });

  test('is passed to the task definition', () => {
    createService(stack, {
      runtimePlatform: { operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
      pidMode: ecs.PidMode.TASK,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      PidMode: 'task',
      RuntimePlatform: { OperatingSystemFamily: 'LINUX' },
    });
  });

  test('is not rendered by default', () => {
    createService(stack, {});

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      PidMode: Match.absent(),
    });
  });

  test('is ignored if a task definition is provided', () => {
    const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDef');
    taskDefinition.addContainer('web', { image, portMappings: [{ containerPort: 80 }] });

    createService(stack, { taskDefinition, pidMode: ecs.PidMode.TASK });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::ECS::TaskDefinition', 1);
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      PidMode: Match.absent(),
    });
  });

  test('sets the operating system family to Linux by default', () => {
    createService(stack, { pidMode: ecs.PidMode.TASK });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      PidMode: 'task',
      RuntimePlatform: { OperatingSystemFamily: 'LINUX' },
    });
  });

  test('keeps the CPU architecture when it sets the operating system family', () => {
    createService(stack, {
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64 },
      pidMode: ecs.PidMode.TASK,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      PidMode: 'task',
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' },
    });
  });

  test('does not set the operating system family without pidMode', () => {
    createService(stack, { runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64 } });

    Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
      RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: Match.absent() },
    });
  });

  test('fails for Windows containers', () => {
    expect(() => createService(stack, {
      cpu: 1024,
      memoryLimitMiB: 2048,
      runtimePlatform: { operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE },
      pidMode: ecs.PidMode.TASK,
    })).toThrow('\'pidMode\' is not supported for Windows containers.');
  });

  test('fails for PidMode.HOST when it sets the operating system family', () => {
    expect(() => createService(stack, { pidMode: ecs.PidMode.HOST }))
      .toThrow('\'pidMode\' can only be set to \'task\' for Linux Fargate containers, got: \'host\'.');
  });
});
