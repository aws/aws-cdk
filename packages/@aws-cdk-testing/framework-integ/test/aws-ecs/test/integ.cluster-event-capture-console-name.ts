import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import type * as events from 'aws-cdk-lib/aws-events';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as integ from '@aws-cdk/integ-tests-alpha';

/**
 * Event capture with `ensureConsoleEventHistory: true`, once for each way the
 * rule name is computed:
 *
 * - `ClusterEventCaptureSynthNameStack` has a fixed cluster name and a concrete
 *   account and region, so the rule name is computed at synthesis time and is
 *   literal text in the template. No Lambda is created.
 * - `ClusterEventCaptureDeployNameStack` has neither an environment nor a
 *   cluster name, so a Lambda-backed custom resource computes the rule name
 *   during deployment.
 *
 * The region of the first stack is fixed to `us-east-1`, because the region
 * that the integ runner passes in during snapshot synthesis (`test-region`) is
 * unknown to CDK, which would turn the first stack into the deploy-time case.
 */
const REGION = 'us-east-1';
const account = process.env.CDK_INTEG_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;

const app = new cdk.App();

const eventCapture: ecs.ClusterEventCaptureOptions = {
  ensureConsoleEventHistory: true,
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  retention: logs.RetentionDays.ONE_DAY,
};

/**
 * A VPC without NAT gateways, so that the test stays cheap. The clusters run
 * no tasks.
 */
function createVpc(scope: cdk.Stack): ec2.Vpc {
  return new ec2.Vpc(scope, 'Vpc', {
    maxAzs: 1,
    natGateways: 0,
    subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC }],
  });
}

/**
 * A stack that resolves its Availability Zones at deployment time. With a
 * concrete environment, the default implementation looks the zones up in the
 * context, which the integ runner does not provide.
 */
class DeployTimeAzStack extends cdk.Stack {
  public get availabilityZones(): string[] {
    return [cdk.Fn.select(0, cdk.Fn.getAzs())];
  }
}
const synthNameStack = new DeployTimeAzStack(app, 'ClusterEventCaptureSynthNameStack', {
  env: { account, region: REGION },
});
const synthNameCluster = new ecs.Cluster(synthNameStack, 'Cluster', {
  clusterName: 'event-capture-synth-name',
  vpc: createVpc(synthNameStack),
  eventCapture,
});
const synthNameRule = synthNameCluster.node.findChild('EventCaptureRule') as events.CfnRule;

// In the synthesis-time case the rule name is literal text. Using it directly
// avoids a reference from the environment-agnostic assertion stack to this
// stack, which CDK rejects because the environments differ.
const synthRuleName = synthNameRule.name;
if (synthRuleName === undefined || cdk.Token.isUnresolved(synthRuleName)) {
  throw new Error(`expected the rule name of ${synthNameStack.stackName} to be computed at synthesis time, got ${JSON.stringify(synthRuleName)}. Set CDK_INTEG_ACCOUNT or CDK_DEFAULT_ACCOUNT.`);
}

const deployNameStack = new cdk.Stack(app, 'ClusterEventCaptureDeployNameStack');
const deployNameCluster = new ecs.Cluster(deployNameStack, 'Cluster', {
  vpc: createVpc(deployNameStack),
  eventCapture,
});
const deployNameRule = deployNameCluster.node.findChild('EventCaptureRule') as events.CfnRule;

const integTest = new integ.IntegTest(app, 'ClusterEventCaptureConsoleNameTest', {
  testCases: [synthNameStack, deployNameStack],
  // The environment-agnostic stacks must land in the region of the first stack,
  // where the assertions look for its rule.
  regions: [REGION],
});

for (const ruleName of [synthRuleName, deployNameRule.ref]) {
  integTest.assertions.awsApiCall('EventBridge', 'describeRule', { Name: ruleName })
    .expect(integ.ExpectedResult.objectLike({
      State: 'ENABLED',
      Name: integ.Match.stringLikeRegexp('^EventsToLogs-'),
    }));
}

app.synth();
