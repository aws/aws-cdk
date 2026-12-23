import * as ec2 from 'aws-cdk-lib/aws-ec2';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import { App, Stack } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import { getClusterVersionConfig } from './integ-tests-kubernetes-version';
import * as eks from 'aws-cdk-lib/aws-eks';

/**
 * Integration test for deleting a Fargate profile resource whose physical id
 * is not a profile name.
 *
 * When CloudFormation cancels a profile's creation before the provider reports
 * a physical id (another resource in the stack failed while the profile was
 * still being created), it assigns its own id, "<stack name>-<logical id>-<suffix>",
 * and sends it with the rollback delete. EKS rejects that id if it is longer
 * than 100 characters or starts with "eks-", and reports any other such id as
 * not found, so the delete used to fail and leave the stack stuck (#32909).
 *
 * An integ test can't make CloudFormation cancel a create, so this test sends
 * the provider's handlers the delete event CloudFormation would send, with each
 * kind of id, and checks that the delete succeeds against the real EKS API.
 * The stack also creates and deletes a real profile, so normal deletes are
 * covered too.
 */
class EksFargateProfileStack extends Stack {
  public readonly cluster: eks.Cluster;

  constructor(scope: App, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 2,
      natGateways: 1,
      restrictDefaultSecurityGroup: false,
    });

    this.cluster = new eks.Cluster(this, 'Cluster', {
      vpc,
      defaultCapacity: 0,
      ...getClusterVersionConfig(this, eks.KubernetesVersion.V1_36),
    });

    this.cluster.addFargateProfile('Profile', {
      selectors: [{ namespace: 'default' }],
    });
  }

  /** A handler of the cluster resource provider (a nested stack shared by the clusters in this stack). */
  public providerHandler(id: 'OnEventHandler' | 'IsCompleteHandler'): lambda.IFunction {
    const provider = this.node.findChild('@aws-cdk/aws-eks.ClusterResourceProvider');
    return provider.node.findChild(id) as lambda.IFunction;
  }
}

const app = new App();
const stack = new EksFargateProfileStack(app, 'aws-cdk-eks-fargate-profile-invalid-physical-id-test');

const test = new integ.IntegTest(app, 'aws-cdk-eks-fargate-profile-invalid-physical-id', {
  testCases: [stack],
  diffAssets: false,
});

// Physical ids CloudFormation could assign to a cancelled profile create.
const physicalIds = {
  // longer than 100 characters (long stack names): InvalidParameterException
  TooLong: 'aws-cdk-eks-fargate-profile-invalid-physical-id-test-ClusterfargateprofileMyProfileWithALongerName1A2B3C4D-1WI69JK2O6SPV',
  // reserved "eks-" prefix (stack names like "eks-cluster"): InvalidParameterException
  ReservedPrefix: 'eks-cluster-ClusterfargateprofileMyProfile1A2B3C4D-1WI69JK2O6SPV',
  // a valid name with no profile behind it: ResourceNotFoundException
  NotFound: 'cdk-cancelled-create-profile-1WI69JK2O6SPV',
};

for (const [name, physicalId] of Object.entries(physicalIds)) {
  const deleteEvent = {
    RequestType: 'Delete',
    RequestId: `integ-${name}`,
    LogicalResourceId: 'ClusterfargateprofileProfile',
    ResourceType: 'Custom::AWSCDK-EKS-FargateProfile',
    PhysicalResourceId: physicalId,
    ResourceProperties: {
      AssumeRoleArn: stack.cluster.adminRole.roleArn,
      Config: { clusterName: stack.cluster.clusterName },
    },
  };

  // onEvent returns nothing when the delete succeeds, and an error payload when it fails.
  const onEvent = test.assertions.invokeFunction({
    functionName: stack.providerHandler('OnEventHandler').functionName,
    payload: JSON.stringify(deleteEvent),
  });
  onEvent.expect(integ.ExpectedResult.objectLike({ StatusCode: 200, Payload: 'null' }));

  // isComplete reports the delete as done instead of failing to describe the profile.
  const isComplete = test.assertions.invokeFunction({
    functionName: stack.providerHandler('IsCompleteHandler').functionName,
    payload: JSON.stringify(deleteEvent),
  });
  isComplete.expect(integ.ExpectedResult.objectLike({ StatusCode: 200, Payload: '{"IsComplete":true}' }));
}

app.synth();
