import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { ScheduledFargateTask } from 'aws-cdk-lib/aws-ecs-patterns';
import * as events from 'aws-cdk-lib/aws-events';
import { ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK } from 'aws-cdk-lib/cx-api';

const app = new cdk.App({
  postCliContext: {
    [ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK]: true,
  },
});
const stack = new cdk.Stack(app, 'aws-ecs-scheduled-fargate-task-runtime-platform');

const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1, natGateways: 0, restrictDefaultSecurityGroup: false });
const cluster = new ecs.Cluster(stack, 'FargateCluster', { vpc });

const runtimePlatform: ecs.RuntimePlatform = {
  cpuArchitecture: ecs.CpuArchitecture.ARM64,
  operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
};
const image = ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/busybox:latest');
// Exits with 0 only if the container really runs on ARM64
const command = ['sh', '-c', 'uname -m && [ "$(uname -m)" = "aarch64" ]'];

const imageOptionsTask = new ScheduledFargateTask(stack, 'PlatformInImageOptions', {
  cluster,
  scheduledFargateTaskImageOptions: { image, command, runtimePlatform },
  schedule: events.Schedule.rate(cdk.Duration.minutes(2)),
  subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
});

const constructTask = new ScheduledFargateTask(stack, 'PlatformOnConstruct', {
  cluster,
  runtimePlatform,
  scheduledFargateTaskImageOptions: { image, command },
  schedule: events.Schedule.rate(cdk.Duration.minutes(2)),
  subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
});

const integTest = new integ.IntegTest(app, 'ScheduledFargateTaskRuntimePlatformTest', {
  testCases: [stack],
});

const tasks = [imageOptionsTask, constructTask];

// Wait until each rule has started a task that ran on ARM64 and stopped
const ran = tasks.flatMap(task => {
  const stoppedTasks = integTest.assertions.awsApiCall('ECS', 'listTasks', {
    cluster: cluster.clusterArn,
    family: task.taskDefinition.family,
    desiredStatus: 'STOPPED',
  });
  stoppedTasks.assertAtPath('taskArns.0', integ.ExpectedResult.stringLikeRegexp('arn:aws:ecs:.*:task/.*/.*')).waitForAssertions({
    totalTimeout: cdk.Duration.minutes(10),
    interval: cdk.Duration.seconds(30),
  });

  const describedTask = integTest.assertions.awsApiCall('ECS', 'describeTasks', {
    cluster: cluster.clusterArn,
    tasks: [stoppedTasks.getAttString('taskArns.0')],
  }).expect(integ.ExpectedResult.objectLike({
    tasks: [{
      attributes: [{ name: 'ecs.cpu-architecture', value: 'arm64' }],
      containers: [{ exitCode: 0 }],
    }],
  })).waitForAssertions({
    totalTimeout: cdk.Duration.minutes(5),
    interval: cdk.Duration.seconds(15),
  });

  return [stoppedTasks, describedTask];
});

// Stop the schedules and wait until no task is running, so that the cluster can be deleted
const disabled = tasks.map(task => integTest.assertions.awsApiCall('EventBridge', 'disableRule', {
  Name: task.eventRule.ruleName,
}));
const drained = integTest.assertions.awsApiCall('ECS', 'listTasks', {
  cluster: cluster.clusterArn,
}).expect(integ.ExpectedResult.objectLike({ taskArns: [] })).waitForAssertions({
  totalTimeout: cdk.Duration.minutes(10),
  interval: cdk.Duration.seconds(30),
});

[...ran, ...disabled, drained].reduce((prev, call) => prev.next(call));

app.synth();
