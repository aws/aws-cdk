import * as fs from 'fs';
import * as path from 'path';
import { KubectlV31Layer } from '@aws-cdk/lambda-layer-kubectl-v31';
import { testFixture } from './util';
import { Annotations, Template, Match } from '../../assertions';
import * as iam from '../../aws-iam';
import { App, RemovalPolicy, Stack } from '../../core';
import * as cxapi from '../../cx-api';
import { Cluster, KubernetesVersion, AlbController, AlbControllerVersion, HelmChart, KubernetesManifest, AuthenticationMode } from '../lib';

const versions = Object.values(AlbControllerVersion);

test.each(versions)('support AlbControllerVersion (%s)', (version) => {
  const { stack } = testFixture();

  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });
  AlbController.create(stack, {
    cluster,
    version,
  });

  Template.fromStack(stack).hasResourceProperties(HelmChart.RESOURCE_TYPE, {
    Version: version.helmChartVersion,
    Values: {
      'Fn::Join': [
        '',
        [
          '{"clusterName":"',
          {
            Ref: 'Cluster9EE0221C',
          },
          '","serviceAccount":{"create":false,"name":"aws-load-balancer-controller"},"region":"us-east-1","vpcId":"',
          {
            Ref: 'ClusterDefaultVpcFA9F2722',
          },
          `","image":{"repository":"602401143452.dkr.ecr.us-west-2.amazonaws.com/amazon/aws-load-balancer-controller","tag":"${version.version}"}}`,
        ],
      ],
    },
  });
});

test('all vended policies are valid', () => {
  const addOnsDir = path.join(__dirname, '..', 'lib', 'addons');

  for (const addOn of fs.readdirSync(addOnsDir)) {
    if (addOn.startsWith('alb-iam_policy')) {
      const policy = JSON.parse(fs.readFileSync(path.join(addOnsDir, addOn)).toString());
      try {
        for (const statement of policy.Statement) {
          iam.PolicyStatement.fromJson(statement);
        }
      } catch (error) {
        throw new Error(`Invalid policy: ${addOn}: ${error}`);
      }
    }
  }
});

test('can configure a custom repository', () => {
  const { stack } = testFixture();

  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.V2_6_2,
    repository: 'custom',
  });

  Template.fromStack(stack).hasResourceProperties(HelmChart.RESOURCE_TYPE, {
    Values: {
      'Fn::Join': [
        '',
        [
          '{"clusterName":"',
          {
            Ref: 'Cluster9EE0221C',
          },
          '","serviceAccount":{"create":false,"name":"aws-load-balancer-controller"},"region":"us-east-1","vpcId":"',
          {
            Ref: 'ClusterDefaultVpcFA9F2722',
          },
          '","image":{"repository":"custom","tag":"v2.6.2"}}',
        ],
      ],
    },
  });
});

test('throws when a policy is not defined for a custom version', () => {
  const { stack } = testFixture();

  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  expect(() => AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.of('custom'),
  })).toThrow("'albControllerOptions.policy' is required when using a custom controller version");
});

test.each(['us-gov-west-1', 'cn-north-1'])('stack does not include hard-coded partition', (region) => {
  const { stack } = testFixture(region);
  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.V2_6_2,
  });

  const template = Template.fromStack(stack);
  expect(JSON.stringify(template)).not.toContain('arn:aws');
});

test('correct helm chart version is set for selected alb controller version', () => {
  const { stack } = testFixture();

  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.V2_6_2,
    repository: 'custom',
  });

  Template.fromStack(stack).hasResourceProperties(HelmChart.RESOURCE_TYPE, {
    Version: '1.6.2', // The helm chart version associated with AlbControllerVersion.V2_6_2
    Values: {
      'Fn::Join': [
        '',
        [
          '{"clusterName":"',
          {
            Ref: 'Cluster9EE0221C',
          },
          '","serviceAccount":{"create":false,"name":"aws-load-balancer-controller"},"region":"us-east-1","vpcId":"',
          {
            Ref: 'ClusterDefaultVpcFA9F2722',
          },
          '","image":{"repository":"custom","tag":"v2.6.2"}}',
        ],
      ],
    },
  });
});

test.each([
  { setting: 'enableWaf', value: false },
  { setting: 'enableWafv2', value: false },
  { setting: 'enableWaf', value: true },
  { setting: 'enableWafv2', value: true },
])('custom WAF settings - $setting', ({ setting, value }) => {
  // GIVEN
  const { stack } = testFixture();
  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  // WHEN
  new AlbController(stack, 'AlbController', {
    cluster,
    version: AlbControllerVersion.V2_4_1,
    additionalHelmChartValues: {
      [setting]: value,
    },
  });

  // THEN
  const template = Template.fromStack(stack);
  template.hasResourceProperties(HelmChart.RESOURCE_TYPE, {
    Values: {
      'Fn::Join': [
        '',
        Match.arrayWith([
          '{"clusterName":"',
          { Ref: 'Cluster9EE0221C' },
          '","serviceAccount":{"create":false,"name":"aws-load-balancer-controller"},"region":"us-east-1","vpcId":"',
          { Ref: 'ClusterDefaultVpcFA9F2722' },
          `","image":{"repository":"602401143452.dkr.ecr.us-west-2.amazonaws.com/amazon/aws-load-balancer-controller","tag":"v2.4.1"},"${setting}":${value}}`,
        ]),
      ],
    },
  });
});

describe('AlbController AwsAuth creation', () => {
  const setupTest = (authenticationMode?: AuthenticationMode) => {
    const { stack } = testFixture();
    const cluster = new Cluster(stack, 'Cluster', {
      version: KubernetesVersion.V1_27,
      authenticationMode,
      kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
    });
    AlbController.create(stack, {
      cluster,
      version: AlbControllerVersion.V2_6_2,
    });
    return stack;
  };

  const awsAuthManifest = {
    Manifest: {
      'Fn::Join': [
        '',
        [
          '[{"apiVersion":"v1","kind":"ConfigMap","metadata":{"name":"aws-auth","namespace":"kube-system","labels":{"aws.cdk.eks/prune-c82ececabf77e03e3590f2ebe02adba8641d1b3e76":""}},"data":{"mapRoles":"[{\\"rolearn\\":\\"',
          {
            'Fn::GetAtt': [
              'ClusterNodegroupDefaultCapacityNodeGroupRole55953B04',
              'Arn',
            ],
          },
          '\\",\\"username\\":\\"system:node:{{EC2PrivateDNSName}}\\",\\"groups\\":[\\"system:bootstrappers\\",\\"system:nodes\\"]}]","mapUsers":"[]","mapAccounts":"[]"}}]',
        ],
      ],
    },
  };

  test('will not create AwsAuth when the authenticationMode is API', () => {
    const stack = setupTest(AuthenticationMode.API);
    Template.fromStack(stack).hasResourceProperties(KubernetesManifest.RESOURCE_TYPE, Match.not(awsAuthManifest));
  });

  test.each([
    AuthenticationMode.API_AND_CONFIG_MAP,
    AuthenticationMode.CONFIG_MAP,
    undefined,
  ])('will create AwsAuth when the authenticationMode is %p', (authenticationMode) => {
    const stack = setupTest(authenticationMode);
    Template.fromStack(stack).hasResourceProperties(KubernetesManifest.RESOURCE_TYPE, awsAuthManifest);
  });
});

test('should pass overwriteServiceAccount to service account', () => {
  // GIVEN
  const { stack } = testFixture();
  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });
  // WHEN
  AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.V2_6_2,
    overwriteServiceAccount: true,
  });
  // THEN
  Template.fromStack(stack).hasResourceProperties(KubernetesManifest.RESOURCE_TYPE, {
    Overwrite: true,
  });
});

test('supports custom removal policy', () => {
  const { stack } = testFixture();
  const cluster = new Cluster(stack, 'Cluster', {
    version: KubernetesVersion.V1_27,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
  });

  AlbController.create(stack, {
    cluster,
    version: AlbControllerVersion.V2_6_2,
    removalPolicy: RemovalPolicy.RETAIN,
  });

  Template.fromStack(stack).hasResource(HelmChart.RESOURCE_TYPE, {
    DeletionPolicy: 'Retain',
  });
  Template.fromStack(stack).hasResource(KubernetesManifest.RESOURCE_TYPE, {
    DeletionPolicy: 'Retain',
  });
});

describe('default image repository with the albControllerRegionalImageRepository feature flag', () => {
  const IMAGE_NAME = 'amazon/aws-load-balancer-controller';
  const LEGACY_REPOSITORY = `602401143452.dkr.ecr.us-west-2.amazonaws.com/${IMAGE_NAME}`;

  function createController(region: string | undefined, flag: boolean, repository?: string) {
    return Template.fromStack(createStack(region, flag, repository));
  }

  function createStack(region: string | undefined, flag: boolean, repository?: string, context: Record<string, any> = {}) {
    const app = new App({ context: { [cxapi.EKS_ALB_CONTROLLER_REGIONAL_IMAGE_REPOSITORY]: flag, ...context } });
    const stack = new Stack(app, 'Stack', { env: region ? { region } : undefined });
    const cluster = new Cluster(stack, 'Cluster', {
      version: KubernetesVersion.V1_27,
      kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
    });
    AlbController.create(stack, {
      cluster,
      version: AlbControllerVersion.V2_8_2,
      repository,
    });
    return stack;
  }

  function expectValues(template: Template, ...parts: any[]) {
    template.hasResourceProperties(HelmChart.RESOURCE_TYPE, {
      Values: { 'Fn::Join': ['', Match.arrayWith(parts)] },
    });
  }

  test('uses the us-west-2 repository when the flag is disabled', () => {
    const template = createController('us-east-2', false);

    expectValues(template, `","image":{"repository":"${LEGACY_REPOSITORY}","tag":"v2.8.2"}}`);
  });

  test.each([
    ['us-east-2', '602401143452'],
    ['af-south-1', '877085696533'],
    ['cn-north-1', '918309763551'],
    ['us-gov-west-1', '013241004608'],
  ])('uses the repository of the stack region %s', (region, account) => {
    const template = createController(region, true);

    expectValues(template,
      `","image":{"repository":"${account}.dkr.ecr.${region}.`,
      { Ref: 'AWS::URLSuffix' },
      `/${IMAGE_NAME}","tag":"v2.8.2"}}`,
    );
  });

  test.each(['xx-unknown-1', 'us-iso-east-1'])('uses the us-west-2 repository in region %s, which has no known registry', (region) => {
    const template = createController(region, true);

    expectValues(template, `","image":{"repository":"${LEGACY_REPOSITORY}","tag":"v2.8.2"}}`);
  });

  test('looks up the repository at deployment time when the stack region is a token', () => {
    const template = createController(undefined, true);

    expectValues(template,
      '","image":{"repository":"',
      { 'Fn::FindInMap': ['AlbControllerRepositoryMap', { Ref: 'AWS::Region' }, 'value'] },
      '","tag":"v2.8.2"}}',
    );
    template.hasMapping('AlbControllerRepositoryMap', {
      'us-east-1': { value: `602401143452.dkr.ecr.us-east-1.amazonaws.com/${IMAGE_NAME}` },
      'af-south-1': { value: `877085696533.dkr.ecr.af-south-1.amazonaws.com/${IMAGE_NAME}` },
      'cn-north-1': { value: `918309763551.dkr.ecr.cn-north-1.amazonaws.com.cn/${IMAGE_NAME}` },
      'us-gov-west-1': { value: `013241004608.dkr.ecr.us-gov-west-1.amazonaws.com/${IMAGE_NAME}` },
      'us-iso-east-1': { value: LEGACY_REPOSITORY },
    });
  });

  test('looks up the repository only in the target partitions when the stack region is a token', () => {
    const stack = createStack(undefined, true, undefined, { [cxapi.TARGET_PARTITIONS]: ['aws', 'aws-cn'] });

    const mappings = Template.fromStack(stack).findMappings('AlbControllerRepositoryMap');
    const regions = Object.keys(mappings.AlbControllerRepositoryMap);
    expect(regions).toEqual(expect.arrayContaining(['us-east-1', 'cn-north-1', 'cn-northwest-1']));
    expect(regions).not.toContain('us-gov-west-1');
    expect(regions).not.toContain('us-iso-east-1');
  });

  test('looks up the repository in all known regions when the target partitions context value is the string \'undefined\'', () => {
    const stack = createStack(undefined, true, undefined, { [cxapi.TARGET_PARTITIONS]: 'undefined' });

    const mappings = Template.fromStack(stack).findMappings('AlbControllerRepositoryMap');
    const regions = Object.keys(mappings.AlbControllerRepositoryMap);
    expect(regions).toEqual(expect.arrayContaining(['us-east-1', 'cn-north-1', 'us-gov-west-1', 'us-iso-east-1']));
  });

  test('builds the repository from the deployment region without a mapping when the target partitions have a single registry', () => {
    const stack = createStack(undefined, true, undefined, { [cxapi.TARGET_PARTITIONS]: ['aws-eusc'] });

    const template = Template.fromStack(stack);
    expectValues(template,
      '","image":{"repository":"877088126301.dkr.ecr.',
      { Ref: 'AWS::Region' },
      `.amazonaws.eu/${IMAGE_NAME}","tag":"v2.8.2"}}`,
    );
    expect(template.findMappings('AlbControllerRepositoryMap')).toEqual({});
  });

  test.each(['aws', { aws: true }])('fails when the target partitions context value %p is not a list and the stack region is a token', (partitions) => {
    expect(() => createStack(undefined, true, undefined, { [cxapi.TARGET_PARTITIONS]: partitions }))
      .toThrow(/Context value '@aws-cdk\/core:target-partitions' should be a list of strings/);
  });

  test('uses the specified repository when the flag is enabled', () => {
    const template = createController('us-east-2', true, 'custom');

    expectValues(template, '","image":{"repository":"custom","tag":"v2.8.2"}}');
  });

  test.each(['xx-unknown-1', 'us-iso-east-1'])('warns that the us-west-2 repository is used in region %s, which has no known registry', (region) => {
    const stack = createStack(region, true);

    Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp(
      'No Amazon EKS add-on image registry is known for the region of the stack.*\\[ack: @aws-cdk/aws-eks:albControllerRepositoryLegacyFallback\\]'));
  });

  test.each([
    ['the flag is disabled', 'xx-unknown-1', false, undefined],
    ['the stack region has a known registry', 'us-east-2', true, undefined],
    ['the stack region is a token', undefined, true, undefined],
    ['the repository is specified', 'xx-unknown-1', true, 'custom'],
  ])('does not warn about the repository when %s', (_, region, flag, repository) => {
    const stack = createStack(region, flag, repository);

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('albControllerRepository'));
  });

  test('uses the us-west-2 repository and warns when the stack region is a token and the target partitions have no known registry', () => {
    const stack = createStack(undefined, true, undefined, { [cxapi.TARGET_PARTITIONS]: ['aws-iso'] });

    const template = Template.fromStack(stack);
    expectValues(template, `","image":{"repository":"${LEGACY_REPOSITORY}","tag":"v2.8.2"}}`);
    expect(template.findMappings('AlbControllerRepositoryMap')).toEqual({});
    Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp(
      'No Amazon EKS add-on image registry is known for the region of the stack.*\\[ack: @aws-cdk/aws-eks:albControllerRepositoryLegacyFallback\\]'));
  });
});
