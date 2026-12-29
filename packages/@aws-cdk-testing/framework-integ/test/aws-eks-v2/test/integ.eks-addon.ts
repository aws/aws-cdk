import * as integ from '@aws-cdk/integ-tests-alpha';
import { KubectlV33Layer } from '@aws-cdk/lambda-layer-kubectl-v33';
import { App, CfnJson, Stack } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as eks from 'aws-cdk-lib/aws-eks-v2';

class EksClusterStack extends Stack {
  public readonly cluster: eks.Cluster;
  public readonly irsaRole: iam.Role;

  constructor(scope: App, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', { natGateways: 1 });
    const cluster = this.cluster = new eks.Cluster(this, 'Cluster', {
      vpc,
      version: eks.KubernetesVersion.V1_33,
      kubectlProviderOptions: {
        kubectlLayer: new KubectlV33Layer(this, 'kubectlLayer'),
      },
    });

    new eks.Addon(this, 'Addon', {
      addonName: 'coredns',
      cluster,
      preserveOnDelete: true,
      configurationValues: {
        replicaCount: 2,
      },
    });

    // test for additional Addon parameters (namespace, podIdentityAssociations, resolveConflicts) with EKS Pod Identity
    const testRole = new iam.Role(this, 'TestRole', {
      assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com').withSessionTags(),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonEBSCSIDriverPolicy'),
      ],
    });

    new eks.Addon(this, 'AddonPodIdentityAssociation', {
      addonName: 'aws-ebs-csi-driver',
      cluster,
      preserveOnDelete: true,
      namespace: 'kube-system',
      podIdentityAssociations: [{
        role: testRole,
        serviceAccount: 'ebs-csi-controller-sa',
      }],
      resolveConflicts: eks.ResolveConflictsType.NONE,
    });

    // test for serviceAccountRole with IAM roles for service accounts (IRSA)
    const irsaServiceAccount = 'efs-csi-controller-sa';
    const irsaConditions = new CfnJson(this, 'IrsaRoleConditions', {
      value: {
        [`${cluster.openIdConnectProvider.openIdConnectProviderIssuer}:aud`]: 'sts.amazonaws.com',
        [`${cluster.openIdConnectProvider.openIdConnectProviderIssuer}:sub`]: `system:serviceaccount:kube-system:${irsaServiceAccount}`,
      },
    });
    const irsaRole = this.irsaRole = new iam.Role(this, 'IrsaRole', {
      assumedBy: new iam.OpenIdConnectPrincipal(cluster.openIdConnectProvider).withConditions({
        StringEquals: irsaConditions,
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonEFSCSIDriverPolicy'),
      ],
    });

    new eks.Addon(this, 'AddonServiceAccountRole', {
      addonName: 'aws-efs-csi-driver',
      cluster,
      preserveOnDelete: false,
      serviceAccountRole: irsaRole,
    });
  }
}

const app = new App({
  postCliContext: {
    '@aws-cdk/aws-lambda:createNewPoliciesWithAddToRolePolicy': true,
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
  },
});

const stack = new EksClusterStack(app, 'EksClusterWithAddonStack');
const test = new integ.IntegTest(app, 'EksClusterwithAddon', {
  testCases: [stack],
});

// The Pod Identity association is owned by the aws-ebs-csi-driver add-on
test.assertions.awsApiCall('EKS', 'listPodIdentityAssociations', {
  clusterName: stack.cluster.clusterName,
  namespace: 'kube-system',
  serviceAccount: 'ebs-csi-controller-sa',
}).assertAtPath('associations.0.ownerArn', integ.ExpectedResult.stringLikeRegexp(':addon/.+/aws-ebs-csi-driver/'));

// The IRSA role is bound to the aws-efs-csi-driver add-on
test.assertions.awsApiCall('EKS', 'describeAddon', {
  clusterName: stack.cluster.clusterName,
  addonName: 'aws-efs-csi-driver',
}).expect(integ.ExpectedResult.objectLike({
  addon: { serviceAccountRoleArn: stack.irsaRole.roleArn },
}));

app.synth();
