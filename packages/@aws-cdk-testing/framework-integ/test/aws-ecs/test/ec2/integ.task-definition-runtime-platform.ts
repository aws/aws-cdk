import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-ecs-ec2-runtime-platform');

const linuxTaskDefinition = new ecs.TaskDefinition(stack, 'LinuxTaskDef', {
  compatibility: ecs.Compatibility.EC2,
  runtimePlatform: {
    cpuArchitecture: ecs.CpuArchitecture.ARM64,
    operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
  },
});
linuxTaskDefinition.addContainer('Container', {
  image: ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/busybox:latest'),
  memoryLimitMiB: 256,
});

const windowsTaskDefinition = new ecs.TaskDefinition(stack, 'WindowsTaskDef', {
  compatibility: ecs.Compatibility.EC2,
  runtimePlatform: {
    cpuArchitecture: ecs.CpuArchitecture.X86_64,
    operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE,
  },
});
windowsTaskDefinition.addContainer('Container', {
  image: ecs.ContainerImage.fromRegistry('mcr.microsoft.com/windows/servercore:ltsc2022'),
  memoryLimitMiB: 512,
});

const integ = new IntegTest(app, 'TaskDefinitionRuntimePlatform', {
  testCases: [stack],
});

integ.assertions.awsApiCall('ECS', 'describeTaskDefinition', {
  taskDefinition: linuxTaskDefinition.taskDefinitionArn,
}).expect(ExpectedResult.objectLike({
  taskDefinition: {
    runtimePlatform: {
      cpuArchitecture: 'ARM64',
      operatingSystemFamily: 'LINUX',
    },
  },
}));

integ.assertions.awsApiCall('ECS', 'describeTaskDefinition', {
  taskDefinition: windowsTaskDefinition.taskDefinitionArn,
}).expect(ExpectedResult.objectLike({
  taskDefinition: {
    runtimePlatform: {
      cpuArchitecture: 'X86_64',
      operatingSystemFamily: 'WINDOWS_SERVER_2022_CORE',
    },
  },
}));

app.synth();
