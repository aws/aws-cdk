import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type * as events from 'aws-cdk-lib/aws-events';
import * as logs from 'aws-cdk-lib/aws-logs';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';

/*
 * Event capture with the default options (no `ensureConsoleEventHistory`).
 *
 * A Fargate service with one task generates "ECS Task State Change" events,
 * which carry `detail.clusterArn`, and "ECS Deployment State Change" events,
 * which carry the service ARN in `resources`. The assertions check that both
 * kinds of events arrive in the event capture log group, so both branches of
 * the `$or` in the event pattern and the resource policy of the log group
 * work in practice.
 */

const app = new cdk.App();
const stack = new cdk.Stack(app, 'EcsClusterEventCaptureTest');

// Public subnets only, so the task can pull its image without a NAT gateway.
const vpc = new ec2.Vpc(stack, 'Vpc', {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC }],
});

const cluster = new ecs.Cluster(stack, 'Cluster', {
  vpc,
  eventCapture: {
    removalPolicy: cdk.RemovalPolicy.DESTROY,
    retention: logs.RetentionDays.ONE_DAY,
  },
});

const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDef', {
  memoryLimitMiB: 512,
  cpu: 256,
});

taskDefinition.addContainer('web', {
  image: ecs.ContainerImage.fromRegistry('public.ecr.aws/ecs-sample-image/amazon-ecs-sample:latest'),
});

new ecs.FargateService(stack, 'Service', {
  cluster,
  taskDefinition,
  desiredCount: 1,
  assignPublicIp: true,
  vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
});

// The event capture resources of an L2 cluster are created under the L2.
const rule = cluster.node.findChild('EventCaptureRule') as events.CfnRule;
// `Ref` of a log group returns its name.
const logGroupName = (cluster.node.findChild('EventCaptureLogGroup') as logs.CfnLogGroup).ref;

const integTest = new IntegTest(app, 'ClusterEventCaptureInteg', {
  testCases: [stack],
});

// `Ref` of a rule returns its name, which CloudFormation generates here.
integTest.assertions.awsApiCall('EventBridge', 'describeRule', {
  Name: rule.ref,
}).expect(ExpectedResult.objectLike({ State: 'ENABLED' }));

// The assertion handler parses the JSON message of each log event, so the
// path can reach into the captured EventBridge event. The events only arrive
// after the service has started its task, so retry until they are there.
for (const detailType of ['ECS Task State Change', 'ECS Deployment State Change']) {
  integTest.assertions.awsApiCall('CloudWatchLogs', 'filterLogEvents', {
    logGroupName,
    // A quoted term matches the exact phrase anywhere in the log event.
    filterPattern: `"${detailType}"`,
  }).assertAtPath(
    'events.0.message.detail-type',
    ExpectedResult.stringLikeRegexp(`^${detailType}$`),
  ).waitForAssertions({
    totalTimeout: cdk.Duration.minutes(10),
    interval: cdk.Duration.seconds(30),
  });
}

app.synth();
