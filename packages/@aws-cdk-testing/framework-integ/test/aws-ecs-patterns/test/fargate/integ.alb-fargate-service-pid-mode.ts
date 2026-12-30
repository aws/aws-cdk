import { Vpc } from 'aws-cdk-lib/aws-ec2';
import { Cluster, ContainerImage, OperatingSystemFamily, PidMode } from 'aws-cdk-lib/aws-ecs';
import { App, Stack } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import { ApplicationLoadBalancedFargateService } from 'aws-cdk-lib/aws-ecs-patterns';

const app = new App();
const stack = new Stack(app, 'aws-ecs-integ-alb-fargate-pid-mode');
const vpc = new Vpc(stack, 'Vpc', { maxAzs: 2, natGateways: 1, restrictDefaultSecurityGroup: false });
const cluster = new Cluster(stack, 'Cluster', { vpc });

const service = new ApplicationLoadBalancedFargateService(stack, 'Service', {
  cluster,
  memoryLimitMiB: 512,
  taskImageOptions: {
    image: ContainerImage.fromRegistry('public.ecr.aws/nginx/nginx:latest'),
  },
  minHealthyPercent: 100,
  openListener: false,
  // pidMode requires an explicit operating system family
  runtimePlatform: {
    operatingSystemFamily: OperatingSystemFamily.LINUX,
  },
  pidMode: PidMode.TASK,
});

const test = new integ.IntegTest(app, 'AlbFargateServicePidModeTest', {
  testCases: [stack],
});

// Check that ECS registered the task definition with the shared process namespace
test.assertions.awsApiCall('ECS', 'describeTaskDefinition', {
  taskDefinition: service.taskDefinition.taskDefinitionArn,
}).expect(integ.ExpectedResult.objectLike({
  taskDefinition: { pidMode: 'task' },
}));

app.synth();
