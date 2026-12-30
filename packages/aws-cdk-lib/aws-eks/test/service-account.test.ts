import { KubectlV31Layer } from '@aws-cdk/lambda-layer-kubectl-v31';
import { testFixture } from './util';
import { Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import { App, RemovalPolicy, Stack } from '../../core';
import * as eks from '../lib';
import { Cluster, KubernetesVersion } from '../lib';

describe('service account', () => {
  describe('add Service Account', () => {
    test('should have unique resource name', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      cluster.addServiceAccount('MyServiceAccount');

      // THEN
      expect(() => cluster.addServiceAccount('MyServiceAccount')).toThrow();
    });

    test('addServiceAccount for imported cluster', () => {
      const { stack } = testFixture();
      const oidcProvider = new iam.OpenIdConnectProvider(stack, 'ClusterOpenIdConnectProvider', {
        url: 'oidc_issuer',
      });
      const cluster = eks.Cluster.fromClusterAttributes(stack, 'Cluster', {
        clusterName: 'Cluster',
        openIdConnectProvider: oidcProvider,
        kubectlRoleArn: 'arn:aws:iam::123456789012:role/service-role/k8sservicerole',
      });

      cluster.addServiceAccount('MyServiceAccount');

      Template.fromStack(stack).hasResourceProperties(eks.KubernetesManifest.RESOURCE_TYPE, {
        ServiceToken: {
          'Fn::GetAtt': [
            'StackClusterF0EB02FAKubectlProviderNestedStackStackClusterF0EB02FAKubectlProviderNestedStackResource739D12C4',
            'Outputs.StackStackClusterF0EB02FAKubectlProviderframeworkonEvent8377F076Arn',
          ],
        },
        PruneLabel: 'aws.cdk.eks/prune-c8d8e1722a4f3ed332f8ac74cb3d962f01fbb62291',
        Manifest: {
          'Fn::Join': [
            '',
            [
              '[{"apiVersion":"v1","kind":"ServiceAccount","metadata":{"name":"stackclustermyserviceaccount373b933c","namespace":"default","labels":{"aws.cdk.eks/prune-c8d8e1722a4f3ed332f8ac74cb3d962f01fbb62291":"","app.kubernetes.io/name":"stackclustermyserviceaccount373b933c"},"annotations":{"eks.amazonaws.com/role-arn":"',
              {
                'Fn::GetAtt': [
                  'ClusterMyServiceAccountRole85337B29',
                  'Arn',
                ],
              },
              '"}}}]',
            ],
          ],
        },
      });

      Template.fromStack(stack).hasResourceProperties(iam.CfnRole.CFN_RESOURCE_TYPE_NAME, {
        AssumeRolePolicyDocument: {
          Statement: [
            {
              Action: 'sts:AssumeRoleWithWebIdentity',
              Condition: {
                StringEquals: {
                  'Fn::GetAtt': [
                    'ClusterMyServiceAccountConditionJson671C0633',
                    'Value',
                  ],
                },
              },
              Effect: 'Allow',
              Principal: {
                Federated: {
                  Ref: 'ClusterOpenIdConnectProviderA8B8E987',
                },
              },
            },
          ],
          Version: '2012-10-17',
        },
      });
    });
  });

  describe('Service Account name must follow Kubernetes spec', () => {
    test('throw error on capital letters', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        name: 'XXX',
      }))
      // THEN
        .toThrow(RangeError);
    });

    test('throw error if ends with dot', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        name: 'test.',
      }))
      // THEN
        .toThrow(RangeError);
    });

    test('dot in the name is allowed', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const valueWithDot = 'test.name';

      // WHEN
      const sa = cluster.addServiceAccount('InvalidServiceAccount', {
        name: valueWithDot,
      });

      // THEN
      expect(sa.serviceAccountName).toEqual(valueWithDot);
    });

    test('throw error if name is too long', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        name: 'x'.repeat(255),
      }))
      // THEN
        .toThrow(RangeError);
    });
  });

  describe('Service Account namespace must follow Kubernetes spec', () => {
    test('throw error on capital letters', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        namespace: 'XXX',
      }))

      // THEN
        .toThrow(RangeError);
    });

    test('throw error if ends with dot', () => {
      // WHEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        namespace: 'test.',
      }))
      // THEN
        .toThrow(RangeError);
    });

    test('throw error if dot is in the name', () => {
      // GIVEN
      const valueWithDot = 'test.name';
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      // WHEN
      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        namespace: valueWithDot,
      }))
      // THEN
        .toThrow(RangeError);
    });

    test('throw error if name is too long', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      // WHEN
      expect(() => cluster.addServiceAccount('InvalidServiceAccount', {
        namespace: 'x'.repeat(65),
      }))
      // THEN
        .toThrow(RangeError);
    });
  });

  describe('Service Account with eks.IdentityType.POD_IDENTITY', () => {
    test('default', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      // WHEN
      new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
      });
      const t = Template.fromStack(stack);

      // THEN
      // should create an IAM role with correct assume role policy
      t.hasResourceProperties('AWS::IAM::Role', {
        AssumeRolePolicyDocument: {
          Statement: [
            { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'pods.eks.amazonaws.com' } },
            { Action: ['sts:AssumeRole', 'sts:TagSession'], Effect: 'Allow', Principal: { Service: 'pods.eks.amazonaws.com' } },
          ],
        },
      });
      // should have a eks pod identity agent addon
      t.hasResourceProperties('AWS::EKS::Addon', {
        AddonName: 'eks-pod-identity-agent',
        ClusterName: { Ref: 'Cluster9EE0221C' },
      });
      // should have pod identity association
      t.hasResourceProperties('AWS::EKS::PodIdentityAssociation', {
        ClusterName: { Ref: 'Cluster9EE0221C' },
        Namespace: 'default',
        RoleArn: { 'Fn::GetAtt': ['MyServiceAccountRoleB41709FF', 'Arn'] },
        ServiceAccount: 'stackmyserviceaccount58b9529e',
      });
      // should not create OpenIdConnectProvider
      t.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0);
    });
    test('throw error when adding service account to Fargate cluster', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const fargateCluster = new eks.FargateCluster(stack, 'FargateCluster', {
        version: eks.KubernetesVersion.V1_25,
        kubectlLayer: new KubectlV31Layer(stack, 'FargateKubectlLayer'),
      });

      // WHEN
      expect(() => fargateCluster.addServiceAccount('MyServiceAccount', {
        identityType: eks.IdentityType.POD_IDENTITY,
      })).toThrow(
        'Pod Identity is not supported in Fargate. Use IRSA identity type instead.',
      );
    });

    test('uses provided role when role prop is specified', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const existingRole = new iam.Role(stack, 'ExistingRole', {
        assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com'),
      });

      // WHEN
      new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
        role: existingRole,
      });
      const t = Template.fromStack(stack);

      // THEN
      // the provided role ARN should be used in PodIdentityAssociation
      t.hasResourceProperties('AWS::EKS::PodIdentityAssociation', {
        ClusterName: { Ref: 'Cluster9EE0221C' },
        Namespace: 'default',
        RoleArn: { 'Fn::GetAtt': ['ExistingRole5EDF2D93', 'Arn'] },
        ServiceAccount: 'stackmyserviceaccount58b9529e',
      });
      // no auto-generated IAM role for ServiceAccount should exist
      // the auto-generated role has a statement with sts:TagSession; ExistingRole does not
      t.resourcePropertiesCountIs('AWS::IAM::Role', {
        AssumeRolePolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({ Action: Match.arrayWith(['sts:TagSession']), Principal: { Service: 'pods.eks.amazonaws.com' } }),
          ]),
        },
      }, 0);
      // the Pod Identity Agent addon should be created
      t.hasResourceProperties('AWS::EKS::Addon', {
        AddonName: 'eks-pod-identity-agent',
      });
    });

    test('throws if role is specified without POD_IDENTITY identity type', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const existingRole = new iam.Role(stack, 'ExistingRole', {
        assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com'),
      });

      // WHEN / THEN
      expect(() => new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.IRSA,
        role: existingRole,
      })).toThrow(
        'The `role` option is only valid when `identityType` is `IdentityType.POD_IDENTITY`.',
      );
    });

    test('throws if role is specified with default identity type', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const existingRole = new iam.Role(stack, 'ExistingRole', {
        assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com'),
      });

      // WHEN / THEN (identityType defaults to IRSA when not specified)
      expect(() => new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        role: existingRole,
      })).toThrow(
        'The `role` option is only valid when `identityType` is `IdentityType.POD_IDENTITY`.',
      );
    });

    test('sa.role returns the provided role', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const existingRole = new iam.Role(stack, 'ExistingRole', {
        assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com'),
      });

      // WHEN
      const sa = new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
        role: existingRole,
      });

      // THEN
      expect(sa.role).toBe(existingRole);
    });

    test('grants on the service account are applied to the provided role', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const existingRole = new iam.Role(stack, 'ExistingRole', {
        assumedBy: new iam.ServicePrincipal('pods.eks.amazonaws.com'),
      });
      const sa = new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
        role: existingRole,
      });

      // WHEN
      iam.Grant.addToPrincipal({
        grantee: sa,
        actions: ['s3:GetObject'],
        resourceArns: ['arn:aws:s3:::my-bucket/*'],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            { Action: 's3:GetObject', Effect: 'Allow', Resource: 'arn:aws:s3:::my-bucket/*' },
          ],
        },
        Roles: [{ Ref: 'ExistingRole5EDF2D93' }],
      });
    });

    test('accepts an L1 CfnRole imported with Role.fromRoleArn', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });
      const cfnRole = new iam.CfnRole(stack, 'CfnRole', {
        assumeRolePolicyDocument: {
          Statement: [{
            Effect: 'Allow',
            Principal: { Service: 'pods.eks.amazonaws.com' },
            Action: ['sts:AssumeRole', 'sts:TagSession'],
          }],
        },
      });

      // WHEN
      new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
        role: iam.Role.fromRoleArn(stack, 'ImportedRole', cfnRole.attrArn),
      });
      const t = Template.fromStack(stack);

      // THEN
      // the L1 role's ARN should be used in PodIdentityAssociation
      t.hasResourceProperties('AWS::EKS::PodIdentityAssociation', {
        RoleArn: { 'Fn::GetAtt': ['CfnRole', 'Arn'] },
      });
      // no auto-generated role should exist: the only role with the Pod Identity trust policy is the CfnRole itself
      t.resourcePropertiesCountIs('AWS::IAM::Role', {
        AssumeRolePolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({ Action: Match.arrayWith(['sts:TagSession']), Principal: { Service: 'pods.eks.amazonaws.com' } }),
          ]),
        },
      }, 1);
    });

    test('sa.role returns auto-generated role when no role prop is provided', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      // WHEN
      const sa = new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.POD_IDENTITY,
      });

      // THEN - role returns the auto-generated Role instance
      expect(sa.role).toBeInstanceOf(iam.Role);
    });
  });
  describe('Service Account with eks.IdentityType.IRSA', () => {
    test('default', () => {
      // GIVEN
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      // WHEN
      new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        identityType: eks.IdentityType.IRSA,
      });
      const t = Template.fromStack(stack);

      // THEN
      // should create an IAM role with correct assume role policy
      t.hasResourceProperties('AWS::IAM::Role', {
        AssumeRolePolicyDocument: {
          Statement: [
            {
              Action: 'sts:AssumeRoleWithWebIdentity',
              Condition: { StringEquals: { 'Fn::GetAtt': ['MyServiceAccountConditionJson1ED3BC54', 'Value'] } },
              Effect: 'Allow',
              Principal: { Federated: { Ref: 'ClusterOpenIdConnectProviderE7EB0530' } },
            },
          ],
        },
      });

      // should create an OpenIdConnectProvider
      t.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 1);
      // should not have any eks pod identity agent addon
      t.resourcePropertiesCountIs('AWS::EKS::Addon', {
        AddonName: 'eks-pod-identity-agent',
      }, 0);
      // should not have pod identity association
      t.resourceCountIs('AWS::EKS::PodIdentityAssociation', 0);
    });
  });

  describe('Service Account with overwrite option', () => {
    test('should pass overwrite to KubernetesManifest', () => {
      const app = new App();
      const stack = new Stack(app, 'Stack');
      const cluster = new Cluster(stack, 'Cluster', {
        version: KubernetesVersion.V1_30,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      });

      new eks.ServiceAccount(stack, 'MyServiceAccount', {
        cluster,
        overwriteServiceAccount: true,
      });

      Template.fromStack(stack).hasResourceProperties(eks.KubernetesManifest.RESOURCE_TYPE, {
        Overwrite: true,
      });
    });
  });

  test('supports custom removal policy with IRSA', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    const cluster = new Cluster(stack, 'Cluster', {
      version: KubernetesVersion.V1_30,
      kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
    });

    new eks.ServiceAccount(stack, 'MyServiceAccount', {
      cluster,
      identityType: eks.IdentityType.IRSA,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    Template.fromStack(stack).hasResource(eks.KubernetesManifest.RESOURCE_TYPE, {
      DeletionPolicy: 'Retain',
    });
    Template.fromStack(stack).hasResource('AWS::IAM::Role', {
      DeletionPolicy: 'Retain',
    });
    Template.fromStack(stack).hasResource('Custom::AWSCDKCfnJson', {
      DeletionPolicy: 'Retain',
    });
  });

  test('supports custom removal policy with POD_IDENTITY', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    const cluster = new Cluster(stack, 'Cluster', {
      version: KubernetesVersion.V1_30,
      kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
    });

    new eks.ServiceAccount(stack, 'MyServiceAccount', {
      cluster,
      identityType: eks.IdentityType.POD_IDENTITY,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    Template.fromStack(stack).hasResource(eks.KubernetesManifest.RESOURCE_TYPE, {
      DeletionPolicy: 'Retain',
    });
    Template.fromStack(stack).hasResource('AWS::IAM::Role', {
      DeletionPolicy: 'Retain',
    });
    Template.fromStack(stack).hasResource('AWS::EKS::PodIdentityAssociation', {
      DeletionPolicy: 'Retain',
    });
  });
});
