import * as integ from '@aws-cdk/integ-tests-alpha';
import { App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Vpc } from 'aws-cdk-lib/aws-ec2';
import { ContainerImage, TaskDefinitionRevision } from 'aws-cdk-lib/aws-ecs';
import { ApplicationLoadBalancedFargateService } from 'aws-cdk-lib/aws-ecs-patterns';

const app = new App({
  stackTraces: false,
  postCliContext: {
    // The deploy assertion stack is empty because this test checks the template.
    '@aws-cdk/core:validateAgainstDefaultRules': false,
  },
});
const stack = new Stack(app, 'alb-fargate-task-revision');
const vpc = new Vpc(stack, 'Vpc', { maxAzs: 2, natGateways: 0 });

const service = new ApplicationLoadBalancedFargateService(stack, 'Service', {
  vpc,
  desiredCount: 1,
  assignPublicIp: true,
  publicLoadBalancer: false,
  openListener: false,
  taskImageOptions: {
    image: ContainerImage.fromRegistry('public.ecr.aws/docker/library/nginx:stable-alpine'),
  },
  taskDefinitionRevision: TaskDefinitionRevision.LATEST,
});

new integ.IntegTest(app, 'LatestRevision', { testCases: [stack] });
Template.fromStack(stack).hasResourceProperties('AWS::ECS::Service', {
  TaskDefinition: service.taskDefinition.family,
});
app.synth();
