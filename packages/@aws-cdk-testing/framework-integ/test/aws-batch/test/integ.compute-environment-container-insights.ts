import * as integ from '@aws-cdk/integ-tests-alpha';
import { App, Stack } from 'aws-cdk-lib';
import {
  FargateComputeEnvironment,
  ManagedEc2EcsComputeEnvironment,
} from 'aws-cdk-lib/aws-batch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { ContainerInsights } from 'aws-cdk-lib/aws-ecs';

const app = new App();
const stack = new Stack(app, 'batch-container-insights');

const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2, natGateways: 0, restrictDefaultSecurityGroup: false });

// Unmanaged compute environments are left out on purpose. With Container Insights set, deleting the stack
// sometimes fails with "Cannot delete, resource is being modified", which would make this test flaky.
const expected = [
  {
    computeEnvironment: new ManagedEc2EcsComputeEnvironment(stack, 'Ec2Enabled', {
      vpc,
      containerInsights: ContainerInsights.ENABLED,
    }),
    containerInsights: 'enabled',
  },
  {
    computeEnvironment: new FargateComputeEnvironment(stack, 'FargateEnhanced', {
      vpc,
      containerInsights: ContainerInsights.ENHANCED,
    }),
    containerInsights: 'enhanced',
  },
];

const test = new integ.IntegTest(app, 'BatchContainerInsightsTest', {
  testCases: [stack],
});

// The SDK in the assertion handler's Lambda runtime may not know `ecsSettings` yet, so check the ECS cluster behind the compute environment
for (const { computeEnvironment, containerInsights } of expected) {
  const description = test.assertions.awsApiCall('Batch', 'describeComputeEnvironments', {
    computeEnvironments: [computeEnvironment.computeEnvironmentArn],
  });

  test.assertions.awsApiCall('ECS', 'describeClusters', {
    clusters: [description.getAttString('computeEnvironments.0.ecsClusterArn')],
    include: ['SETTINGS'],
  }).expect(integ.ExpectedResult.objectLike({
    clusters: [
      integ.Match.objectLike({ settings: [{ name: 'containerInsights', value: containerInsights }] }),
    ],
  }));
}

app.synth();
