import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type * as events from 'aws-cdk-lib/aws-events';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as integ from '@aws-cdk/integ-tests-alpha';

const app = new cdk.App();

const stack = new cdk.Stack(app, 'EcsClusterEventCaptureMixinTest');

const vpc = new ec2.Vpc(stack, 'Vpc', {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC }],
});

const eventCaptureOptions: ecs.ClusterEventCaptureOptions = {
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  retention: logs.RetentionDays.ONE_DAY,
};

// `.with()` returns `IConstruct`, so keep typed references to the clusters.
const l1 = new ecs.CfnCluster(stack, 'L1Cluster', {
  clusterName: 'event-capture-mixin-l1',
});
l1.with(new ecs.mixins.ClusterEventCapture(eventCaptureOptions));

const l2 = new ecs.Cluster(stack, 'L2Cluster', {
  vpc,
  clusterName: 'event-capture-mixin-l2',
});
l2.with(new ecs.mixins.ClusterEventCapture(eventCaptureOptions));

// For a plain CfnCluster the event capture resources are created under the
// CfnCluster. For an L2 cluster they are created under the L2.
const l1Rule = l1.node.findChild('EventCaptureRule') as events.CfnRule;
const l2Rule = l2.node.findChild('EventCaptureRule') as events.CfnRule;

const test = new integ.IntegTest(app, 'EcsClusterEventCaptureMixinIntegTest', {
  testCases: [stack],
});

for (const rule of [l1Rule, l2Rule]) {
  test.assertions.awsApiCall('EventBridge', 'describeRule', {
    Name: rule.ref,
  }).expect(integ.ExpectedResult.objectLike({ State: 'ENABLED' }));
}

const l1LogGroupName = '/aws/events/ecs/containerinsights/event-capture-mixin-l1/performance';
test.assertions.awsApiCall('CloudWatchLogs', 'describeLogGroups', {
  logGroupNamePrefix: l1LogGroupName,
}).expect(integ.ExpectedResult.objectLike({
  logGroups: integ.Match.arrayWith([
    integ.Match.objectLike({ logGroupName: l1LogGroupName }),
  ]),
}));

app.synth();
