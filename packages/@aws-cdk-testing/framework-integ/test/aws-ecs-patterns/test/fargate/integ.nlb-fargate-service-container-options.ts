import * as cdk from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecsPatterns from 'aws-cdk-lib/aws-ecs-patterns';

const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-ecs:removeDefaultDeploymentAlarm': true,
    // Without a security group, the public NLB is reachable for the HTTP assertion
    '@aws-cdk/aws-elasticloadbalancingv2:networkLoadBalancerWithSecurityGroupByDefault': false,
  },
});
const stack = new cdk.Stack(app, 'aws-ecs-integ-nlb-fargate-container-options');

const vpcCidr = '10.0.0.0/16';
const vpc = new ec2.Vpc(stack, 'Vpc', { ipAddresses: ec2.IpAddresses.cidr(vpcCidr), maxAzs: 2, natGateways: 1, restrictDefaultSecurityGroup: false });
const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });

const pageContent = 'NLB Fargate service with custom command';
const nlbFargateService = new ecsPatterns.NetworkLoadBalancedFargateService(stack, 'Service', {
  cluster,
  taskImageOptions: {
    image: ecs.ContainerImage.fromRegistry('public.ecr.aws/nginx/nginx:latest'),
    entryPoint: ['/bin/sh', '-c'],
    command: [`echo "${pageContent}" > /usr/share/nginx/html/index.html && exec nginx -g "daemon off;"`],
  },
  healthCheck: {
    command: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'],
    interval: cdk.Duration.seconds(10),
    retries: 3,
  },
});
// The NLB does not preserve the client IP for IP targets, so all traffic comes from inside the VPC
nlbFargateService.service.connections.allowFrom(ec2.Peer.ipv4(vpcCidr), ec2.Port.tcp(80));

const test = new integ.IntegTest(app, 'NlbFargateServiceContainerOptionsTest', {
  testCases: [stack],
});

// The page is written by the custom command
const page = test.assertions.httpApiCall(`http://${nlbFargateService.loadBalancer.loadBalancerDnsName}`)
  .expect(integ.ExpectedResult.objectLike({ status: 200, body: `${pageContent}\n` }))
  .waitForAssertions({ totalTimeout: cdk.Duration.minutes(5), interval: cdk.Duration.seconds(15) });

// ECS reports HEALTHY only if a container health check is defined, otherwise UNKNOWN
const listTasks = test.assertions.awsApiCall('ECS', 'listTasks', {
  cluster: cluster.clusterArn,
  serviceName: nlbFargateService.service.serviceName,
});
const taskHealth = test.assertions.awsApiCall('ECS', 'describeTasks', {
  cluster: cluster.clusterArn,
  tasks: [listTasks.getAttString('taskArns.0')],
}).expect(integ.ExpectedResult.objectLike({ tasks: [{ healthStatus: 'HEALTHY' }] }))
  .waitForAssertions({ totalTimeout: cdk.Duration.minutes(5), interval: cdk.Duration.seconds(15) });

page.next(listTasks).next(taskHealth);

app.synth();
