import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { App, Stack } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import { getClusterVersionConfig } from './integ-tests-kubernetes-version';
import * as eks from 'aws-cdk-lib/aws-eks';

/**
 * Integration test for a cluster with every control plane log type disabled
 * (`clusterLogging: []`).
 *
 * The construct renders this as a logging setup with no types. The cluster
 * handler used to turn it into an empty logging configuration (`{}`), which
 * the EKS API rejects with "The clusterLogging parameter is required", so the
 * cluster could not be created. On updates the same rewrite was always seen as
 * a logging change, which blocked version updates (#33063).
 */
class EksClusterLoggingDisabledStack extends Stack {
  public readonly cluster: eks.Cluster;

  constructor(scope: App, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', {
      natGateways: 1,
      restrictDefaultSecurityGroup: false,
    });

    this.cluster = new eks.Cluster(this, 'Cluster', {
      vpc,
      defaultCapacity: 0,
      clusterLogging: [],
      ...getClusterVersionConfig(this, eks.KubernetesVersion.V1_36),
    });
  }
}

const app = new App();
const stack = new EksClusterLoggingDisabledStack(app, 'aws-cdk-eks-cluster-logging-disabled-test');

const test = new integ.IntegTest(app, 'aws-cdk-eks-cluster-logging-disabled', {
  testCases: [stack],
  diffAssets: false,
});

// The cluster is active and has no control plane log type enabled: EKS reports a
// single setup with every log type disabled, so any enabled type fails the match.
test.assertions.awsApiCall('EKS', 'describeCluster', {
  name: stack.cluster.clusterName,
}).expect(integ.ExpectedResult.objectLike({
  cluster: {
    status: 'ACTIVE',
    logging: {
      clusterLogging: [
        {
          types: integ.Match.arrayWith(['api', 'audit', 'authenticator', 'controllerManager', 'scheduler']),
          enabled: false,
        },
      ],
    },
  },
}));

app.synth();
