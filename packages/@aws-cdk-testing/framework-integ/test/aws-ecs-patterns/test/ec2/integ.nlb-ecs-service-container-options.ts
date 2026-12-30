import * as cdk from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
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
const stack = new cdk.Stack(app, 'aws-ecs-integ-nlb-ec2-container-options');

const vpcCidr = '10.0.0.0/16';
// Public subnets only, so the test does not need a NAT gateway
const vpc = new ec2.Vpc(stack, 'Vpc', {
  ipAddresses: ec2.IpAddresses.cidr(vpcCidr),
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC }],
  restrictDefaultSecurityGroup: false,
});
const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });
const securityGroup = new ec2.SecurityGroup(stack, 'SecurityGroup', { vpc });
securityGroup.addIngressRule(ec2.Peer.ipv4(vpcCidr), ec2.Port.tcpRange(32768, 65535));

const provider = new ecs.AsgCapacityProvider(stack, 'CapacityProvider', {
  autoScalingGroup: new autoscaling.AutoScalingGroup(stack, 'AutoScalingGroup', {
    vpc,
    instanceType: new ec2.InstanceType('t3.micro'),
    machineImage: ecs.EcsOptimizedImage.amazonLinux2023(),
    securityGroup,
    vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
    associatePublicIpAddress: true,
  }),
  // Protected instances would block the deletion of the stack
  enableManagedTerminationProtection: false,
});
cluster.addAsgCapacityProvider(provider);

const pageContent = 'NLB EC2 service with custom command';
const nlbEc2Service = new ecsPatterns.NetworkLoadBalancedEc2Service(stack, 'Service', {
  cluster,
  memoryLimitMiB: 256,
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
  capacityProviderStrategies: [{ capacityProvider: provider.capacityProviderName, base: 1, weight: 1 }],
});
// Without the client IP, all traffic to the instances comes from inside the VPC
nlbEc2Service.targetGroup.setAttribute('preserve_client_ip.enabled', 'false');
// Delete the service first: stopping its task needs the internet connection of the instance and the capacity provider
nlbEc2Service.service.node.addDependency(vpc, cluster);

const test = new integ.IntegTest(app, 'NlbEc2ServiceContainerOptionsTest', {
  testCases: [stack],
});

// The page is written by the custom command
const page = test.assertions.httpApiCall(`http://${nlbEc2Service.loadBalancer.loadBalancerDnsName}`)
  .expect(integ.ExpectedResult.objectLike({ status: 200, body: `${pageContent}\n` }))
  .waitForAssertions({ totalTimeout: cdk.Duration.minutes(5), interval: cdk.Duration.seconds(15) });

// ECS reports HEALTHY only if a container health check is defined, otherwise UNKNOWN
const listTasks = test.assertions.awsApiCall('ECS', 'listTasks', {
  cluster: cluster.clusterArn,
  serviceName: nlbEc2Service.service.serviceName,
});
const taskHealth = test.assertions.awsApiCall('ECS', 'describeTasks', {
  cluster: cluster.clusterArn,
  tasks: [listTasks.getAttString('taskArns.0')],
}).expect(integ.ExpectedResult.objectLike({ tasks: [{ healthStatus: 'HEALTHY' }] }))
  .waitForAssertions({ totalTimeout: cdk.Duration.minutes(5), interval: cdk.Duration.seconds(15) });

page.next(listTasks).next(taskHealth);

app.synth();
