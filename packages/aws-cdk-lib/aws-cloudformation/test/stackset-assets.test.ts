import * as crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Construct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import * as lambda from '../../aws-lambda';
import * as s3 from '../../aws-s3';
import * as s3_assets from '../../aws-s3-assets';
import * as sns from '../../aws-sns';
import * as core from '../../core';
import {
  Annotations as CoreAnnotations,
  App,
  CfnCapabilities,
  CfnOutput,
  CfnParameter,
  DefaultStackSynthesizer,
  NestedStack,
  Stack,
  Stage,
  Token,
} from '../../core';
import type { StackSynthesizer } from '../../core';
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId } from '../../custom-resources';
import * as cxapi from '../../cx-api';
import type { StackSetProps } from '../lib';
import {
  DeploymentType,
  StackSet,
  StackSetAssetBuckets,
  StackSetGrants,
  StackSetTarget,
} from '../lib';

class LambdaStackSet extends StackSet {
  constructor(scope: Construct, id: string, props?: StackSetProps) {
    super(scope, id, props);

    new lambda.Function(this, 'Lambda', {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
    });

    new lambda.Function(this, 'Lambda2', {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
    });
  }
}

test('requires asset bucket to be passed', () => {
  const app = new App();
  const stack = new Stack(app);

  expect(() => {
    new LambdaStackSet(stack, 'StackSet', {
      targets: [StackSetTarget.fromAccounts({
        regions: ['us-east-1'],
        accounts: ['11111111111'],
      })],
      capabilities: [CfnCapabilities.ANONYMOUS_IAM, CfnCapabilities.NAMED_IAM],
    });
  }).toThrow('an asset bucket must be provided to use file assets, set \'assetBuckets\' in the StackSet props');
});

test('test lambda assets with one asset bucket', () => {
  const app = new App({
    context: {
      [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: true,
    },
  });
  const stack = new Stack(app);
  new LambdaStackSet(stack, 'StackSet', {
    assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'integ-assets') }),
    targets: [StackSetTarget.fromAccounts({
      regions: ['us-east-1'],
      accounts: ['11111111111'],
      parameterOverrides: {
        Param1: 'Value1',
      },
    })],
    capabilities: [CfnCapabilities.ANONYMOUS_IAM, CfnCapabilities.NAMED_IAM],
  });

  Template.fromStack(stack).resourceCountIs('Custom::CDKBucketDeployment', 1);
});

test('test lambda assets with two asset buckets', () => {
  const app = new App({
    context: {
      [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: true,
    },
  });
  const stack = new Stack(app);
  new LambdaStackSet(stack, 'StackSet', {
    assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({
      'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'integ-assets'),
      'eu-west-1': s3.Bucket.fromBucketName(stack, 'AssetBucket2', 'integ-assets2'),
    }),
    targets: [StackSetTarget.fromAccounts({
      regions: ['us-east-1'],
      accounts: ['11111111111'],
      parameterOverrides: {
        Param1: 'Value1',
      },
    })],
    capabilities: [CfnCapabilities.ANONYMOUS_IAM, CfnCapabilities.NAMED_IAM],
  });

  Template.fromStack(stack).resourceCountIs('Custom::CDKBucketDeployment', 2);
});

test('lambda asset bucket name is looked up by region in the stackset template', () => {
  const app = new App({
    context: {
      [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: true,
    },
  });
  const stage = new Stage(app, 'Stage', { env: { account: '123456789012', region: 'us-east-1' } });
  const stack = new Stack(stage, 'Parent');
  const lambdaStack = new LambdaStackSet(stack, 'StackSet', {
    assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'prefix-us-east-1') }),
    targets: [StackSetTarget.fromAccounts({
      regions: ['us-east-1'],
      accounts: ['11111111111'],
    })],
    capabilities: [CfnCapabilities.ANONYMOUS_IAM, CfnCapabilities.NAMED_IAM],
  });

  Template.fromStack(lambdaStack).hasResourceProperties('AWS::Lambda::Function', {
    Code: {
      S3Bucket: { 'Fn::FindInMap': ['StackSetAssetBuckets', { Ref: 'AWS::Region' }, 'BucketName'] },
    },
  });
});

test('lambda asset is staged to the parent asset bucket and copied via bucket deployment', () => {
  const app = new App({
    context: {
      [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: true,
    },
  });
  const stack = new Stack(app);
  new LambdaStackSet(stack, 'StackSet', {
    assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'integ-assets') }),
    targets: [StackSetTarget.fromAccounts({
      regions: ['us-east-1'],
      accounts: ['11111111111'],
    })],
    capabilities: [CfnCapabilities.ANONYMOUS_IAM, CfnCapabilities.NAMED_IAM],
  });

  // The placeholder that every copy job has, and the code of the function, both staged by the parent
  Template.fromStack(stack).hasResourceProperties('Custom::CDKBucketDeployment', {
    SourceBucketNames: [
      { 'Fn::Sub': 'cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}' },
      { 'Fn::Sub': 'cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}' },
    ],
    DestinationBucketName: 'integ-assets',
  });
});

test('httpUrl and s3Url use the regional S3 endpoint', () => {
  const app = new App();
  const stack = new Stack(app, 'Admin');
  const stackSet = new StackSet(stack, 'StackSet', {
    assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'prefix-us-east-1') }),
  });
  const scriptPath = path.join(__dirname, 'stackset-script', 'script.py');
  const script = new s3_assets.Asset(stackSet, 'Script', { path: scriptPath });
  const location = stackSet.synthesizer.addFileAsset({
    sourceHash: script.assetHash, fileName: scriptPath, packaging: core.FileAssetPackaging.FILE,
  });
  new CfnOutput(stackSet, 'HttpUrl', { value: script.httpUrl });
  new CfnOutput(stackSet, 'S3Url', { value: location.s3Url ?? 'no s3Url' });

  const outputs = Template.fromStack(stackSet).toJSON().Outputs;
  const expectedUrl = {
    'Fn::Join': ['', [
      'https://s3.', { Ref: 'AWS::Region' }, '.', { Ref: 'AWS::URLSuffix' }, '/',
      { 'Fn::FindInMap': ['StackSetAssetBuckets', { Ref: 'AWS::Region' }, 'BucketName'] },
      `/${stackSet.resolve(script.s3ObjectKey)}`,
    ]],
  };
  expect(outputs.HttpUrl.Value).toEqual(expectedUrl);
  expect(outputs.S3Url.Value).toEqual(expectedUrl);
});

describe('StackSet template asset object keys', () => {
  interface AssetKeysOptions {
    readonly synthesizer?: StackSynthesizer;
    readonly context?: Record<string, unknown>;
    readonly addAssets: (scope: Construct) => void;
  }

  function addLambda(scope: Construct, id: string, code: lambda.Code) {
    new lambda.Function(scope, id, {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code,
    });
  }

  function synthAssetKeys(options: AssetKeysOptions) {
    const app = new App({ context: options.context });
    const stack = new Stack(app, 'Parent', { synthesizer: options.synthesizer });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'prefix-us-east-1') }),
      targets: [StackSetTarget.fromAccounts({
        regions: ['us-east-1'],
        accounts: ['11111111111'],
      })],
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });

    options.addAssets(stackSet);

    app.synth();
    const stackSetTemplate = JSON.parse(
      fs.readFileSync(path.join(Stage.of(stack)!.outdir, stackSet.templateFile), 'utf-8'),
    );
    const templateKeys = [
      ...Object.values(Template.fromJSON(stackSetTemplate).findResources('AWS::Lambda::Function'))
        .map((resource) => resource.Properties.Code.S3Key),
      ...Object.values(stackSetTemplate.Outputs ?? {}).map((output: any) => output.Value),
    ];
    const parentTemplate = Template.fromStack(stack);
    const deployments = Object.values(parentTemplate.findResources('Custom::CDKBucketDeployment'));
    expect(deployments.map((resource) => resource.Properties.DestinationBucketKeyPrefix)).toEqual(
      deployments.map(() => 'cdk-stackset-assets/'));
    // The first source of each copy job is the placeholder, which the template doesn't reference
    const sourceKeys = deployments.flatMap((resource) => resource.Properties.SourceObjectKeys.slice(1));

    return { templateKeys, sourceKeys, parentTemplate };
  }

  // The handler (extract: false) writes each source object under the key prefix, with its file name only
  function expectSameFileNames(templateKeys: string[], sourceKeys: string[]) {
    expect(templateKeys.length).toBeGreaterThan(0);
    expect([...templateKeys].sort()).toEqual(sourceKeys.map((key) => `cdk-stackset-assets/${path.posix.basename(key)}`).sort());
  }

  test.each([
    ['no bucket prefix', new DefaultStackSynthesizer()],
    ['a bucket prefix with a slash', new DefaultStackSynthesizer({ bucketPrefix: 'assets/' })],
    ['a bucket with deploy-time/ prefix', new DefaultStackSynthesizer({ bucketPrefix: 'deploy-time/' })],
    ['a bucket prefix without a slash', new DefaultStackSynthesizer({ bucketPrefix: 'myapp-' })],
  ])('reference the file names the bucket deployment copies to, with %s', (_name, synthesizer) => {
    const { templateKeys, sourceKeys } = synthAssetKeys({
      synthesizer,
      addAssets: (scope) => {
        addLambda(scope, 'Lambda', lambda.Code.fromAsset(path.join(__dirname, 'lambda'), { assetHash: 'custom-hash' }));
        const script = new s3_assets.Asset(scope, 'Script', { path: path.join(__dirname, 'stackset-script', 'script.py') });
        new CfnOutput(scope, 'ScriptKey', { value: script.s3ObjectKey });
      },
    });

    expect(sourceKeys).toHaveLength(2);
    expectSameFileNames(templateKeys, sourceKeys);
    expect(templateKeys.some((key: string) => key.endsWith('.py'))).toBe(true);
  });

  test('reference the file names the bucket deployment copies to, with an AwsCustomResource handler', () => {
    const { templateKeys, sourceKeys } = synthAssetKeys({
      addAssets: (scope) => {
        addLambda(scope, 'Lambda', lambda.Code.fromAsset(path.join(__dirname, 'lambda'), { assetHash: 'custom-hash' }));
        new AwsCustomResource(scope, 'CustomResource', {
          onCreate: {
            service: 'S3',
            action: 'listBuckets',
            physicalResourceId: PhysicalResourceId.of('id'),
          },
          policy: AwsCustomResourcePolicy.fromSdkCalls({ resources: AwsCustomResourcePolicy.ANY_RESOURCE }),
        });
      },
    });

    expect(sourceKeys).toHaveLength(2);
    expectSameFileNames(templateKeys, sourceKeys);
  });

  test('reference the file names the bucket deployment copies to, with asset staging disabled', () => {
    const { templateKeys, sourceKeys } = synthAssetKeys({
      context: { [cxapi.DISABLE_ASSET_STAGING_CONTEXT]: true },
      addAssets: (scope) => addLambda(scope, 'Lambda', lambda.Code.fromAsset(path.join(__dirname, 'lambda'))),
    });

    expectSameFileNames(templateKeys, sourceKeys);
  });

  test('reference the file names the bucket deployment copies to, with bundling skipped', () => {
    const { templateKeys, sourceKeys } = synthAssetKeys({
      context: { [cxapi.BUNDLING_STACKS]: [] },
      addAssets: (scope) => addLambda(scope, 'Lambda', lambda.Code.fromAsset(path.join(__dirname, 'lambda'), {
        bundling: {
          image: lambda.Runtime.NODEJS_18_X.bundlingImage,
          command: ['bash', '-c', 'cp -r /asset-input/. /asset-output'],
        },
      })),
    });

    expectSameFileNames(templateKeys, sourceKeys);
  });
});

describe('StackSet asset bucket deployment dependencies', () => {
  function deploymentIdOf(template: Template, destinationBucketName: string): string {
    const deployments = template.findResources('Custom::CDKBucketDeployment', {
      Properties: { DestinationBucketName: destinationBucketName },
    });
    const ids = Object.keys(deployments);
    expect(ids).toHaveLength(1);
    return ids[0];
  }

  function dependsOnOf(template: Template, stackSetName: string): string[] {
    const stackSets = template.findResources('AWS::CloudFormation::StackSet', {
      Properties: { StackSetName: stackSetName },
    });
    const resources = Object.values(stackSets);
    expect(resources).toHaveLength(1);
    return resources[0].DependsOn ?? [];
  }

  test('each StackSet depends only on the bucket deployments of its own template', () => {
    const app = new App();
    const stack = new Stack(app);
    new LambdaStackSet(stack, 'FirstStackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'FirstBucket', 'first-us-east-1') }),
      stackSetName: 'first',
      deploymentType: DeploymentType.serviceManaged(),
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });
    new LambdaStackSet(stack, 'SecondStackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'SecondBucket', 'second-us-east-1') }),
      stackSetName: 'second',
      deploymentType: DeploymentType.serviceManaged(),
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });

    const template = Template.fromStack(stack);
    const firstDeployment = deploymentIdOf(template, 'first-us-east-1');
    const secondDeployment = deploymentIdOf(template, 'second-us-east-1');
    const firstDependsOn = dependsOnOf(template, 'first');
    const secondDependsOn = dependsOnOf(template, 'second');

    expect(firstDependsOn).toContain(firstDeployment);
    expect(firstDependsOn).not.toContain(secondDeployment);
    expect(secondDependsOn).toContain(secondDeployment);
    expect(secondDependsOn).not.toContain(firstDeployment);
  });

  test('depends on bucket deployments for assets added after the StackSet is created', () => {
    const app = new App();
    const stack = new Stack(app);
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'late-us-east-1') }),
      stackSetName: 'late',
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });
    new lambda.Function(stackSet, 'Lambda', {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
    });

    const template = Template.fromStack(stack);
    expect(dependsOnOf(template, 'late')).toContain(deploymentIdOf(template, 'late-us-east-1'));
  });

  test('a StackSet in a nested scope depends on the bucket deployments of its template', () => {
    const app = new App();
    const stack = new Stack(app);
    new LambdaStackSet(new Construct(stack, 'Group'), 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'AssetBucket', 'nested-us-east-1') }),
      stackSetName: 'nested',
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });

    const template = Template.fromStack(stack);
    expect(dependsOnOf(template, 'nested')).toContain(deploymentIdOf(template, 'nested-us-east-1'));
  });

  // The template of a nested stack is only added as a file asset while the app is prepared
  describe('nested stacks', () => {
    function stackSetWithNestedStack(scope: Construct) {
      const stackSet = new StackSet(scope, 'StackSet', {
        assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(scope, 'AssetBucket', 'nested-stack-us-east-1') }),
        stackSetName: 'nested-stack',
      });
      return new NestedStack(stackSet, 'Nested');
    }

    /**
     * The logical ID of the policy of the function that copies the file assets
     */
    function copyFunctionPolicyOf(template: Template): string {
      const policies = Object.keys(template.findResources('AWS::IAM::Policy', {
        Properties: { PolicyName: Match.stringLikeRegexp('^CustomCDKBucketDeployment') },
      }));
      expect(policies).toHaveLength(1);
      return policies[0];
    }

    test('the StackSet waits for the template of a nested stack to be copied', () => {
      const app = new App();
      const stack = new Stack(app, 'Admin');
      new sns.Topic(stackSetWithNestedStack(stack), 'Topic');

      const template = Template.fromStack(stack);
      expect(dependsOnOf(template, 'nested-stack')).toContain(deploymentIdOf(template, 'nested-stack-us-east-1'));
      // The template of the nested stack is a file asset, so the asset buckets aren't unused
      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('asset buckets but no file assets'));
    });

    test('the function that copies the template of a nested stack waits for its permissions', () => {
      const app = new App();
      const stack = new Stack(app, 'Admin');
      new sns.Topic(stackSetWithNestedStack(stack), 'Topic');

      const template = Template.fromStack(stack);
      template.hasResource('AWS::Lambda::Function', {
        Properties: { Handler: 'index.handler' },
        DependsOn: Match.arrayWith([copyFunctionPolicyOf(template)]),
      });
    });

    test('the StackSet waits for the template of a nested stack in a nested stack to be copied', () => {
      const app = new App();
      const stack = new Stack(app, 'Admin');
      new sns.Topic(new NestedStack(stackSetWithNestedStack(stack), 'Inner'), 'Topic');

      const template = Template.fromStack(stack);
      expect(dependsOnOf(template, 'nested-stack')).toContain(deploymentIdOf(template, 'nested-stack-us-east-1'));
    });

    test('a StackSet in a nested stack waits for its nested template to be copied, and the template of the nested stack is hashed with it', () => {
      const app = new App();
      const stack = new Stack(app, 'Admin');
      const host = new NestedStack(stack, 'Host');
      new sns.Topic(stackSetWithNestedStack(host), 'Topic');

      const assembly = app.synth();

      const hostTemplate = Template.fromStack(host);
      expect(dependsOnOf(hostTemplate, 'nested-stack')).toContain(deploymentIdOf(hostTemplate, 'nested-stack-us-east-1'));
      hostTemplate.hasResource('AWS::Lambda::Function', {
        Properties: { Handler: 'index.handler' },
        DependsOn: Match.arrayWith([copyFunctionPolicyOf(hostTemplate)]),
      });
      // The asset hash of the template of the host covers the dependencies
      const assets = JSON.parse(fs.readFileSync(path.join(assembly.directory, 'Admin.assets.json'), 'utf-8')).files;
      const [hash] = Object.entries(assets).find(([, file]: [string, any]) => file.source.path === host.templateFile)!;
      expect(hash).toEqual(crypto.createHash('sha256').update(JSON.stringify(hostTemplate.toJSON())).digest('hex'));
    });
  });
});

describe('StackSet asset buckets', () => {
  const ACCOUNT = '111111111111';
  const MAPPING_LOOKUP = { 'Fn::FindInMap': ['StackSetAssetBuckets', { Ref: 'AWS::Region' }, 'BucketName'] };

  function hostStack(app: App = new App()) {
    return new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
  }

  function bucketStack(app: App, region: string) {
    return new Stack(app, `Assets-${region}`, { env: { account: ACCOUNT, region } });
  }

  function addLambda(scope: Construct) {
    new lambda.Function(scope, 'Lambda', {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
    });
  }

  function twoRegionStackSet(regions: string[]) {
    const app = new App();
    const stack = hostStack(app);
    const buckets: { [region: string]: s3.IBucket } = {};
    for (const region of regions) {
      buckets[region] = s3.Bucket.fromBucketName(stack, `Bucket-${region}`, `my-assets-${region}`);
    }
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets(buckets),
      targets: [StackSetTarget.fromAccounts({ accounts: ['222222222222'], regions: ['us-east-1', 'eu-west-1'] })],
    });
    addLambda(stackSet);
    return { app, stack, stackSet };
  }

  test('the template reads each asset from the bucket of its region through a mapping', () => {
    const { stackSet } = twoRegionStackSet(['us-east-1', 'eu-west-1']);

    const template = Template.fromStack(stackSet);
    expect(template.toJSON().Mappings).toEqual({
      StackSetAssetBuckets: {
        'us-east-1': { BucketName: 'my-assets-us-east-1' },
        'eu-west-1': { BucketName: 'my-assets-eu-west-1' },
      },
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      Code: { S3Bucket: MAPPING_LOOKUP, S3Key: Match.stringLikeRegexp('^cdk-stackset-assets/[0-9a-f]{64}\\.zip$') },
    });
  });

  test('a StackSet with asset buckets but no file assets renders no mappings', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
    });
    new sns.Topic(stackSet, 'Topic');

    expect(Template.fromStack(stackSet).toJSON().Mappings).toBeUndefined();
  });

  test('a StackSet with asset buckets but no file assets has copy jobs that only copy a placeholder, and warns', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
    });
    new sns.Topic(stackSet, 'Topic');

    // The copy job of each region exists before the app is prepared, and its handler requires a source
    const template = Template.fromStack(stack);
    template.resourceCountIs('Custom::CDKBucketDeployment', 1);
    const [copyJob] = Object.values(template.findResources('Custom::CDKBucketDeployment'));
    expect(copyJob.Properties.SourceObjectKeys).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.zip$/)]);
    expect(copyJob.Properties.DestinationBucketName).toEqual('my-assets');
    Annotations.fromStack(stack).hasWarning('/Admin/StackSet', Match.stringLikeRegexp('asset buckets but no file assets'));
  });

  test('a file asset added to the StackSet is copied by the copy job created with the asset buckets', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });
    new lambda.Function(stackSet, 'Lambda', {
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('Custom::CDKBucketDeployment', 1);
    const [copyJob] = Object.values(template.findResources('Custom::CDKBucketDeployment'));
    // The placeholder, and the code of the function
    expect(copyJob.Properties.SourceObjectKeys).toEqual([
      expect.stringMatching(/^[0-9a-f]{64}\.zip$/),
      expect.stringMatching(/^[0-9a-f]{64}\.zip$/),
    ]);
  });

  test('a lambda in a nested stack of the StackSet reads its code through a copy of the mapping', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets-us-east-1') }),
    });
    const nested = new NestedStack(stackSet, 'Nested');
    addLambda(nested);

    const assembly = Stage.of(stack)!.synth();
    const nestedTemplate = Template.fromJSON(JSON.parse(fs.readFileSync(path.join(assembly.directory, nested.templateFile), 'utf-8')));
    expect(Object.values(nestedTemplate.toJSON().Mappings)).toEqual([{ 'us-east-1': { BucketName: 'my-assets-us-east-1' } }]);
    const [mappingId] = Object.keys(nestedTemplate.toJSON().Mappings);
    nestedTemplate.hasResourceProperties('AWS::Lambda::Function', {
      Code: { S3Bucket: { 'Fn::FindInMap': [mappingId, { Ref: 'AWS::Region' }, 'BucketName'] } },
    });
  });

  test.each([
    ['imported by name', (_app: App, host: Stack) => s3.Bucket.fromBucketName(host, 'Bucket', 'imported-assets'), 'us-east-1', 'imported-assets'],
    ['named, in the stack that contains the StackSet', (_app: App, host: Stack) => new s3.Bucket(host, 'Bucket', { bucketName: 'host-assets' }), 'us-east-1', 'host-assets'],
    ['named, in a stack of another region', (app: App) => new s3.Bucket(bucketStack(app, 'eu-west-1'), 'Bucket', { bucketName: 'eu-assets' }), 'eu-west-1', 'eu-assets'],
  ])('the mapping holds the name of a bucket %s', (_name, bucketOf, region, bucketName) => {
    const app = new App();
    const stack = hostStack(app);
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ [region]: bucketOf(app, stack) }),
    });
    addLambda(stackSet);

    expect(Template.fromStack(stackSet).toJSON().Mappings).toEqual({ StackSetAssetBuckets: { [region]: { BucketName: bucketName } } });
  });

  test('the mapping holds the generated name of a bucket in a stack of another region', () => {
    const app = new App();
    const stack = hostStack(app);
    const assetsStack = bucketStack(app, 'eu-west-1');
    const bucket = new s3.Bucket(assetsStack, 'Bucket', { bucketName: core.PhysicalName.GENERATE_IF_NEEDED });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'eu-west-1': bucket }),
    });
    addLambda(stackSet);

    const mapping = Template.fromStack(stackSet).toJSON().Mappings.StackSetAssetBuckets;
    const [generatedName] = Object.values(Template.fromStack(assetsStack).findResources('AWS::S3::Bucket'))
      .map((resource) => resource.Properties.BucketName);
    expect(typeof generatedName).toBe('string');
    expect(mapping).toEqual({ 'eu-west-1': { BucketName: generatedName } });
  });

  const BUCKET_NAME_REQUIRED = 'the name of the asset bucket for region "us-east-1" must be known at synth time, set \'bucketName\' on the bucket';

  test.each([
    ['a bucket in the stack that contains the StackSet has no name', (host: Stack) => new s3.Bucket(host, 'Bucket')],
    ['an imported bucket name is a token', (host: Stack) => s3.Bucket.fromBucketName(host, 'Bucket', new CfnParameter(host, 'BucketName').valueAsString)],
  ])('fails when %s', (_name, bucketOf) => {
    const stack = hostStack();

    expect(() => new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucketOf(stack) }),
    })).toThrow(expect.objectContaining({
      name: 'BucketNameRequiredForAssets',
      message: BUCKET_NAME_REQUIRED,
      constructPath: 'Admin/StackSet',
    }));
  });

  test('moving a resource of the StackSet into a nested stack doesn\'t change the template of a nested stack that holds the asset bucket', () => {
    // The asset bucket is in a nested stack next to the StackSet, so that nested stack is prepared first
    function synthWith(addTopic: (stackSet: StackSet) => void) {
      const app = new App();
      const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
      const buckets = new NestedStack(stack, 'Buckets');
      const bucket = new s3.Bucket(buckets, 'AssetBucket', { bucketName: 'my-assets-us-east-1' });
      const stackSet = new StackSet(stack, 'StackSet', {
        assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
      });
      addTopic(stackSet);
      const assembly = app.synth();
      const assets = JSON.parse(fs.readFileSync(path.join(assembly.directory, 'Admin.assets.json'), 'utf-8')).files;
      const [assetKey] = Object.entries(assets).find(([, file]: [string, any]) => file.source.path === buckets.templateFile)!;
      return { bucketsTemplate: Template.fromStack(buckets).toJSON(), assetKey, stackTemplate: Template.fromStack(stack).toJSON() };
    }

    const topicInStackSet = synthWith(stackSet => new sns.Topic(stackSet, 'Topic'));
    const topicInNestedStack = synthWith(stackSet => new sns.Topic(new NestedStack(stackSet, 'Nested'), 'Topic'));

    // The copy job reads the name of the bucket from outputs of the nested stack, which exist in both
    expect(Object.keys(topicInNestedStack.bucketsTemplate.Outputs ?? {})).not.toHaveLength(0);
    expect(topicInNestedStack.bucketsTemplate).toEqual(topicInStackSet.bucketsTemplate);
    expect(topicInNestedStack.assetKey).toEqual(topicInStackSet.assetKey);
    const [copyJob] = Object.values<any>(topicInNestedStack.stackTemplate.Resources).filter(r => r.Type === 'Custom::CDKBucketDeployment');
    const [, output] = copyJob.Properties.DestinationBucketName['Fn::GetAtt'];
    expect(Object.keys(topicInNestedStack.bucketsTemplate.Outputs)).toContain(output.replace(/^Outputs\./, ''));
  });

  test('the copy of the template of a nested stack to a bucket of another stack imports the bucket', () => {
    const env = { account: ACCOUNT, region: 'us-east-1' };
    const app = new App();
    const bucketsStack = new Stack(app, 'Buckets', { env });
    const bucket = new s3.Bucket(bucketsStack, 'Bucket', { bucketName: 'my-assets-us-east-1' });
    const stack = new Stack(app, 'Admin', { env });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
    });
    new sns.Topic(new NestedStack(stackSet, 'Nested'), 'Topic');

    Template.fromStack(stack).hasResourceProperties('Custom::CDKBucketDeployment', {
      DestinationBucketName: { 'Fn::ImportValue': Match.stringLikeRegexp('^Buckets:ExportsOutputRefBucket') },
    });
    expect(Object.keys(Template.fromStack(bucketsStack).toJSON().Outputs)).toEqual([
      expect.stringMatching(/^ExportsOutputRefBucket/),
      expect.stringMatching(/^ExportsOutputFnGetAttBucket.*Arn/),
    ]);
  });

  test('fails when a bucket in another region has no name', () => {
    const app = new App();
    const stack = hostStack(app);
    const bucket = new s3.Bucket(bucketStack(app, 'eu-west-1'), 'Bucket');

    expect(() => new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'eu-west-1': bucket }),
    })).toThrow(expect.objectContaining({ name: 'CannotUseCrossEnvironment' }));
  });

  test('fails when fromRegionalBuckets gets no buckets', () => {
    expect(() => StackSetAssetBuckets.fromRegionalBuckets({})).toThrow(expect.objectContaining({
      name: 'StackSetAssetBucketsEmpty',
      message: 'fromRegionalBuckets requires at least one region and bucket',
    }));
  });

  test('fails when a bucket region key is a token', () => {
    const stack = hostStack();
    const region = Token.asString({ Ref: 'Region' });

    expect(() => StackSetAssetBuckets.fromRegionalBuckets({ [region]: s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') })).toThrow(expect.objectContaining({
      name: 'StackSetAssetBucketRegionUnresolved',
      message: `the regions of the asset buckets must be region names known at synth time, got ${JSON.stringify(region)}`,
    }));
  });

  test('fails when a bucket is keyed by another region than its own', () => {
    const app = new App();
    const stack = hostStack(app);
    const bucket = new s3.Bucket(bucketStack(app, 'eu-west-1'), 'Bucket', { bucketName: 'eu-assets' });

    expect(() => new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
    })).toThrow(expect.objectContaining({
      name: 'StackSetAssetBucketRegionMismatch',
      message: 'the asset bucket for region "us-east-1" is in region "eu-west-1", use the region of each bucket as its key',
      constructPath: 'Admin/StackSet',
    }));
  });

  test('an imported bucket is not checked against its region key', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'eu-west-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
    });
    addLambda(stackSet);

    expect(Template.fromStack(stackSet).toJSON().Mappings).toEqual({ StackSetAssetBuckets: { 'eu-west-1': { BucketName: 'my-assets' } } });
  });

  test('copies the assets with one bucket deployment per region, keyed by region', () => {
    const { stack } = twoRegionStackSet(['us-east-1', 'eu-west-1']);

    const assets = stack.node.findChild('StackSet.Assets');
    for (const region of ['us-east-1', 'eu-west-1']) {
      const deployment = assets.node.findChild(region);
      Template.fromStack(stack).hasResourceProperties('Custom::CDKBucketDeployment', {
        DestinationBucketName: `my-assets-${region}`,
        DestinationBucketKeyPrefix: 'cdk-stackset-assets/',
        Extract: false,
        Prune: false,
      });
      expect(deployment.node.path).toBe(`Admin/StackSet.Assets/${region}`);
    }
    Template.fromStack(stack).resourceCountIs('Custom::CDKBucketDeployment', 2);
  });

  test('in a region of the aws-cn partition, copies the assets under the key prefix and reads them through the URL suffix', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'cn-north-1' } });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'cn-north-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets-cn-north-1') }),
      targets: [StackSetTarget.fromAccounts({ accounts: ['222222222222'], regions: ['cn-north-1'] })],
    });
    addLambda(stackSet);
    const scriptPath = path.join(__dirname, 'stackset-script', 'script.py');
    const script = new s3_assets.Asset(stackSet, 'Script', { path: scriptPath });
    const location = stackSet.synthesizer.addFileAsset({
      sourceHash: script.assetHash, fileName: scriptPath, packaging: core.FileAssetPackaging.FILE,
    });
    new CfnOutput(stackSet, 'HttpUrl', { value: script.httpUrl });
    new CfnOutput(stackSet, 'S3Url', { value: location.s3Url ?? 'no s3Url' });

    Template.fromStack(stack).hasResourceProperties('Custom::CDKBucketDeployment', {
      DestinationBucketName: 'my-assets-cn-north-1',
      DestinationBucketKeyPrefix: 'cdk-stackset-assets/',
      Extract: false,
      Prune: false,
    });
    const template = Template.fromStack(stackSet);
    expect(template.toJSON().Mappings).toEqual({ StackSetAssetBuckets: { 'cn-north-1': { BucketName: 'my-assets-cn-north-1' } } });
    template.hasResourceProperties('AWS::Lambda::Function', {
      Code: { S3Bucket: MAPPING_LOOKUP, S3Key: Match.stringLikeRegexp('^cdk-stackset-assets/[0-9a-f]{64}\\.zip$') },
    });
    // The template is environment agnostic, so CloudFormation resolves the suffix to amazonaws.com.cn in the region
    const outputs = template.toJSON().Outputs;
    const expectedUrl = {
      'Fn::Join': ['', [
        'https://s3.', { Ref: 'AWS::Region' }, '.', { Ref: 'AWS::URLSuffix' }, '/',
        MAPPING_LOOKUP,
        `/${stackSet.resolve(script.s3ObjectKey)}`,
      ]],
    };
    expect(outputs.HttpUrl.Value).toEqual(expectedUrl);
    expect(outputs.S3Url.Value).toEqual(expectedUrl);
    expect(JSON.stringify(outputs)).not.toContain('amazonaws.com');
  });

  test('reordering the buckets keeps the logical IDs of the bucket deployments', () => {
    function deploymentIds(regions: string[]) {
      const { stack } = twoRegionStackSet(regions);
      return Object.entries(Template.fromStack(stack).findResources('Custom::CDKBucketDeployment'))
        .map(([logicalId, resource]) => `${resource.Properties.DestinationBucketName}=${logicalId}`)
        .sort();
    }

    expect(deploymentIds(['us-east-1', 'eu-west-1'])).toEqual(deploymentIds(['eu-west-1', 'us-east-1']));
  });

  test('reordering the buckets keeps the template of the StackSet', () => {
    function templates(regions: string[]) {
      const { stack, stackSet } = twoRegionStackSet(regions);
      const [stackSetResource] = Object.values(Template.fromStack(stack).findResources('AWS::CloudFormation::StackSet'));
      return {
        // the order of the keys is part of the template file, and so of its hash in the template URL
        template: JSON.stringify(Template.fromStack(stackSet).toJSON()),
        templateUrl: stackSetResource.Properties.TemplateURL,
      };
    }

    expect(templates(['us-east-1', 'eu-west-1'])).toEqual(templates(['eu-west-1', 'us-east-1']));
  });

  describe('asset buckets in another Stage', () => {
    function stackSetWithBucketInOtherStage() {
      const app = new App();
      const stack = new Stack(new Stage(app, 'Main'), 'Host', { env: { account: ACCOUNT, region: 'us-east-1' } });
      const assetsStack = new Stack(new Stage(app, 'Buckets'), 'BucketStack', { env: { account: ACCOUNT, region: 'eu-west-1' } });
      const bucket = new s3.Bucket(assetsStack, 'Bucket', { bucketName: 'my-assets-eu-west-1' });
      const stackSet = new StackSet(stack, 'StackSet', {
        assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'eu-west-1': bucket }),
        deploymentType: DeploymentType.serviceManaged(),
      });
      return { app, stack, assetsStack, stackSet };
    }

    test('a file asset adds no dependency on the stack of the bucket', () => {
      const { app, stack, stackSet } = stackSetWithBucketInOtherStage();
      addLambda(stackSet);

      expect(() => app.synth()).not.toThrow();
      expect(stack.dependencies).toEqual([]);
      Template.fromStack(stack).hasResourceProperties('Custom::CDKBucketDeployment', { DestinationBucketName: 'my-assets-eu-west-1' });
    });

    test('a read grant adds no dependency on the bucket policy', () => {
      const { app, stack, assetsStack, stackSet } = stackSetWithBucketInOtherStage();
      stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

      expect(() => app.synth()).not.toThrow();
      expect(stack.dependencies).toEqual([]);
      const [stackSetResource] = Object.values(Template.fromStack(stack).findResources('AWS::CloudFormation::StackSet'));
      // Only on its copy job, which is in the same stack
      expect(stackSetResource.DependsOn).toEqual([
        expect.stringMatching(/^StackSetAssetseuwest1AwsCliLayer/),
        expect.stringMatching(/^StackSetAssetseuwest1CustomResource/),
      ]);
      Template.fromStack(assetsStack).resourceCountIs('AWS::S3::BucketPolicy', 1);
    });
  });

  test('the stack that contains the StackSet depends on the stacks of asset buckets in other regions', () => {
    const app = new App();
    const stack = hostStack(app);
    const assetsStack = bucketStack(app, 'eu-west-1');
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({
        'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets-us-east-1'),
        'eu-west-1': new s3.Bucket(assetsStack, 'Bucket', { bucketName: 'my-assets-eu-west-1' }),
      }),
    });
    addLambda(stackSet);

    expect(stack.dependencies).toEqual([assetsStack]);
  });

  test('a file asset in a bucket of another region encrypted with a key of the app synthesizes', () => {
    const app = new App();
    const stack = hostStack(app);
    const assetsStack = bucketStack(app, 'eu-west-1');
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({
        'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets-us-east-1'),
        'eu-west-1': new s3.Bucket(assetsStack, 'Bucket', {
          bucketName: 'my-assets-eu-west-1',
          encryptionKey: new kms.Key(assetsStack, 'Key'),
        }),
      }),
    });
    addLambda(stackSet);

    // Without the dependency before the copy job, the key policy names the copy job's role of another region
    expect(() => Template.fromStack(assetsStack)).not.toThrow();
    expect(stack.dependencies).toEqual([assetsStack]);

    // The bucket deployment grants the copy job the key's read and write actions. For a key of another region,
    // they are on '*' in the policy of the copy job's role, and the key policy allows the account of that role.
    const keyActions = ['kms:Decrypt', 'kms:DescribeKey', 'kms:Encrypt', 'kms:ReEncrypt*', 'kms:GenerateDataKey*'];
    const copyJobKmsStatements = Object.values(Template.fromStack(stack).findResources('AWS::IAM::Policy'))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
      .filter((statement) => JSON.stringify(statement.Action).includes('kms:'));
    expect(copyJobKmsStatements).toEqual([{ Action: keyActions, Effect: 'Allow', Resource: '*' }]);
    const keyPolicyStatements = Object.values(Template.fromStack(assetsStack).findResources('AWS::KMS::Key'))
      .flatMap((key) => key.Properties.KeyPolicy.Statement);
    expect(keyPolicyStatements).toContainEqual({
      Action: keyActions,
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:iam::${ACCOUNT}:root`]] } },
      Resource: '*',
    });
  });
});

describe('StackSet asset bucket regions', () => {
  const NOT_TARGETED = '@aws-cdk/aws-cloudformation:stackSetAssetBucketRegionNotTargeted';

  function stackSetWithBuckets(regions: string[], target?: StackSetTarget) {
    const app = new App();
    const stack = new Stack(app, 'Admin');
    const buckets: { [region: string]: s3.IBucket } = {};
    for (const region of regions) {
      buckets[region] = s3.Bucket.fromBucketName(stack, `Bucket-${region}`, `my-assets-${region}`);
    }
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets(buckets),
      targets: target ? [target] : undefined,
    });
    return { app, stack, stackSet };
  }

  function accounts(regions: string[]) {
    return StackSetTarget.fromAccounts({ accounts: ['222222222222'], regions });
  }

  test('fails when a target region has no asset bucket', () => {
    const { app } = stackSetWithBuckets(['us-east-1'], accounts(['us-east-1', 'eu-west-1']));

    expect(() => app.synth()).toThrow('the StackSet deploys to region "eu-west-1" but has no asset bucket for it, add a bucket for "eu-west-1" to \'StackSetAssetBuckets.fromRegionalBuckets()\'');
  });

  test('fails when a target added later has a region without an asset bucket', () => {
    const { app, stackSet } = stackSetWithBuckets(['us-east-1'], accounts(['us-east-1']));
    stackSet.addTarget(accounts(['eu-west-1', 'ap-south-1']));

    expect(() => app.synth()).toThrow(/"eu-west-1" but has no asset bucket[\s\S]*"ap-south-1" but has no asset bucket/);
  });

  test('warns when an asset bucket region is not targeted', () => {
    const { stack } = stackSetWithBuckets(['us-east-1', 'us-east1'], accounts(['us-east-1']));

    Annotations.fromStack(stack).hasWarning('/Admin/StackSet', Match.stringLikeRegexp(
      'the StackSet doesn\'t deploy to the regions of the asset buckets \\["us-east1"\\], remove them from \'StackSetAssetBuckets.fromRegionalBuckets\\(\\)\' or add a target with these regions'));
  });

  test('does not warn about an acknowledged untargeted asset bucket region', () => {
    const { stack, stackSet } = stackSetWithBuckets(['us-east-1', 'us-east1'], accounts(['us-east-1']));
    CoreAnnotations.of(stackSet).acknowledgeWarning(NOT_TARGETED, 'the region is targeted later');

    Annotations.fromStack(stack).hasNoWarning('/Admin/StackSet', Match.stringLikeRegexp('regions of the asset buckets'));
  });

  test.each([
    ['a token region', () => accounts([Token.asString({ Ref: 'Region' })])],
    ['a token list of regions', () => accounts(Token.asList({ Ref: 'Regions' }))],
  ])('skips %s for the coverage check', (_name, targetOf) => {
    const { app, stack } = stackSetWithBuckets(['us-east-1', 'eu-west-1'], targetOf());

    expect(() => app.synth()).not.toThrow();
    Annotations.fromStack(stack).hasNoWarning('/Admin/StackSet', Match.stringLikeRegexp('regions of the asset buckets'));
  });

  test('does not warn when the StackSet has no targets', () => {
    const { app, stack } = stackSetWithBuckets(['us-east-1', 'eu-west-1']);

    expect(() => app.synth()).not.toThrow();
    Annotations.fromStack(stack).hasNoWarning('/Admin/StackSet', Match.stringLikeRegexp('regions of the asset buckets'));
  });

  test('checks coverage even without file assets', () => {
    const { app, stackSet } = stackSetWithBuckets(['us-east-1'], accounts(['eu-west-1']));
    new sns.Topic(stackSet, 'Topic');

    expect(() => app.synth()).toThrow(/"eu-west-1" but has no asset bucket/);
  });

  test('a StackSet without asset buckets has no coverage check', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin');
    const stackSet = new StackSet(stack, 'StackSet', { targets: [accounts(['eu-west-1'])] });
    new sns.Topic(stackSet, 'Topic');

    expect(() => app.synth()).not.toThrow();
    Annotations.fromStack(stack).hasNoWarning('/Admin/StackSet', Match.stringLikeRegexp('regions of the asset buckets'));
  });
});

describe('StackSet asset read grants', () => {
  const ACCOUNT = '111111111111';

  function assetObjectsArn(bucketLogicalId: string) {
    return { 'Fn::Join': ['', [{ 'Fn::GetAtt': [bucketLogicalId, 'Arn'] }, '/cdk-stackset-assets/*']] };
  }

  function bucketLogicalIdOf(stack: Stack): string {
    const [logicalId] = Object.keys(Template.fromStack(stack).findResources('AWS::S3::Bucket'));
    return logicalId;
  }

  /**
   * A StackSet whose asset buckets are defined in a stack per region, next to the stack that contains it
   */
  function stackSetWithBucketStacks() {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const bucketStacks = ['us-east-1', 'eu-west-1'].map((region) => new Stack(app, `Assets-${region}`, { env: { account: ACCOUNT, region } }));
    const buckets: { [region: string]: s3.IBucket } = {};
    for (const bucketStack of bucketStacks) {
      buckets[bucketStack.region] = new s3.Bucket(bucketStack, 'Bucket', { bucketName: `my-assets-${bucketStack.region}` });
    }
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets(buckets),
      targets: [StackSetTarget.fromOrganizationalUnits({ organizationalUnits: ['ou-1'], regions: ['us-east-1', 'eu-west-1'] })],
      deploymentType: DeploymentType.serviceManaged(),
    });
    return { app, stack, bucketStacks, stackSet };
  }

  /**
   * A StackSet whose asset bucket is defined in the stack that contains it
   */
  function stackSetWithHostBucket() {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const bucket = new s3.Bucket(stack, 'Bucket', { bucketName: 'my-assets-us-east-1' });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
      stackSetName: 'with-host-bucket',
    });
    return { app, stack, bucket, stackSet };
  }

  function bucketPolicyStatements(stack: Stack): any[] {
    return Object.values(Template.fromStack(stack).findResources('AWS::S3::BucketPolicy'))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement);
  }

  test('readAssets adds s3:GetObject on the asset objects of each owned bucket to its bucket policy', () => {
    const { bucketStacks, stackSet } = stackSetWithBucketStacks();

    stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

    for (const bucketStack of bucketStacks) {
      expect(bucketPolicyStatements(bucketStack)).toEqual([{
        Action: 's3:GetObject',
        Effect: 'Allow',
        Principal: { AWS: '*' },
        Condition: { StringEquals: { 'aws:PrincipalOrgID': 'o-a1b2c3d4e5' } },
        Resource: assetObjectsArn(bucketLogicalIdOf(bucketStack)),
      }]);
    }
  });

  test('readAssets returns one grant with a statement for every bucket', () => {
    const { stackSet } = stackSetWithBucketStacks();

    const grant = stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    expect(grant.success).toBe(true);
    expect(grant.resourceStatements).toHaveLength(2);
    expect(grant.resourceStatements.map((statement) => statement.actions)).toEqual([['s3:GetObject'], ['s3:GetObject']]);
  });

  test.each([
    ['a role of the account of the bucket', (stack: Stack) => new iam.Role(stack, 'Grantee', { assumedBy: new iam.AccountRootPrincipal() })],
    ['a user of the account of the bucket', (stack: Stack) => new iam.User(stack, 'Grantee')],
  ])('readAssets with %s adds to the policy of the principal', (_name, granteeOf) => {
    const { stack, stackSet } = stackSetWithHostBucket();

    stackSet.grants.readAssets(granteeOf(stack));

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::S3::BucketPolicy', 0);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{ Action: 's3:GetObject', Effect: 'Allow', Resource: assetObjectsArn(bucketLogicalIdOf(stack)) }],
      },
    });
  });

  test.each([
    ['a role of another account', (stack: Stack) => iam.Role.fromRoleArn(stack, 'Grantee', 'arn:aws:iam::222222222222:role/reader'),
      { AWS: 'arn:aws:iam::222222222222:role/reader' }],
    ['a service principal', () => new iam.ServicePrincipal('lambda.amazonaws.com'), { Service: 'lambda.amazonaws.com' }],
  ])('readAssets with %s adds to the bucket policy', (_name, granteeOf, principal) => {
    const { stack, stackSet } = stackSetWithHostBucket();

    stackSet.grants.readAssets(granteeOf(stack));

    expect(bucketPolicyStatements(stack)).toEqual([{
      Action: 's3:GetObject',
      Effect: 'Allow',
      Principal: principal,
      Resource: assetObjectsArn(bucketLogicalIdOf(stack)),
    }]);
  });

  test('the StackSet resource depends on the read grants', () => {
    const { stack, stackSet } = stackSetWithHostBucket();

    stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

    const template = Template.fromStack(stack);
    const [policyId] = Object.keys(template.findResources('AWS::S3::BucketPolicy'));
    const [stackSetResource] = Object.values(template.findResources('AWS::CloudFormation::StackSet'));
    expect(stackSetResource.DependsOn).toContain(policyId);
  });

  /**
   * The condition that allows the use of a key only by S3 in a region
   */
  function viaS3In(region: string) {
    return { 'kms:ViaService': `s3.${region}.amazonaws.com` };
  }

  function keyPolicyStatements(stack: Stack): any[] {
    return Object.values(Template.fromStack(stack).findResources('AWS::KMS::Key'))
      .flatMap((key) => key.Properties.KeyPolicy.Statement);
  }

  /**
   * A StackSet whose asset bucket is encrypted with a customer managed key, both defined in the stack that contains it
   */
  function stackSetWithKmsBucket(region = 'us-east-1') {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region } });
    const key = new kms.Key(stack, 'Key');
    const bucket = new s3.Bucket(stack, 'Bucket', { bucketName: `my-assets-${region}`, encryptionKey: key });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ [region]: bucket }),
    });
    return { stack, key, stackSet };
  }

  test('readAssets grants kms:Decrypt on the key of an asset bucket encrypted with a key of the app, only through S3', () => {
    const { stack, stackSet } = stackSetWithKmsBucket();

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
      KeyPolicy: {
        Statement: Match.arrayWith([{
          Action: 'kms:Decrypt',
          Effect: 'Allow',
          Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::222222222222:root']] } },
          Resource: '*',
          Condition: { StringEquals: viaS3In('us-east-1') },
        }]),
      },
    });
    // The bucket policy is unchanged: s3:GetObject has no kms:ViaService condition
    expect(bucketPolicyStatements(stack)).toEqual([{
      Action: 's3:GetObject',
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::222222222222:root']] } },
      Resource: assetObjectsArn(bucketLogicalIdOf(stack)),
    }]);
  });

  test('readAssets for an organization allows kms:Decrypt to the organization only through S3', () => {
    const { stack, stackSet } = stackSetWithKmsBucket();

    stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

    expect(keyPolicyStatements(stack).filter((statement) => statement.Action === 'kms:Decrypt')).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Principal: { AWS: '*' },
      Resource: '*',
      Condition: { StringEquals: { 'aws:PrincipalOrgID': 'o-a1b2c3d4e5', ...viaS3In('us-east-1') } },
    }]);
    expect(bucketPolicyStatements(stack)).toEqual([{
      Action: 's3:GetObject',
      Effect: 'Allow',
      Principal: { AWS: '*' },
      Condition: { StringEquals: { 'aws:PrincipalOrgID': 'o-a1b2c3d4e5' } },
      Resource: assetObjectsArn(bucketLogicalIdOf(stack)),
    }]);
  });

  test('readAssets allows kms:Decrypt only through S3 in a region of the aws-cn partition', () => {
    const { stack, stackSet } = stackSetWithKmsBucket('cn-north-1');

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    // The kms:ViaService name ends in .amazonaws.com in all partitions, not in the URL suffix of the partition:
    // https://docs.aws.amazon.com/kms/latest/developerguide/conditions-kms.html#conditions-kms-via-service
    expect(keyPolicyStatements(stack).filter((statement) => statement.Action === 'kms:Decrypt')).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::222222222222:root']] } },
      Resource: '*',
      Condition: { StringEquals: { 'kms:ViaService': 's3.cn-north-1.amazonaws.com' } },
    }]);
  });

  test('readAssets with a role in the stack of the key allows kms:Decrypt in the policy of the role only through S3', () => {
    const { stack, key, stackSet } = stackSetWithKmsBucket();
    const role = new iam.Role(stack, 'Grantee', { assumedBy: new iam.AccountRootPrincipal() });

    stackSet.grants.readAssets(role);

    expect(roleKmsStatements(stack)).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Resource: { 'Fn::GetAtt': [stack.getLogicalId(key.node.defaultChild as kms.CfnKey), 'Arn'] },
      Condition: { StringEquals: viaS3In('us-east-1') },
    }]);
  });

  test('readAssets with a role in a stack that depends on the stack of the key synthesizes', () => {
    const app = new App();
    const bucketStack = new Stack(app, 'Buckets', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const key = new kms.Key(bucketStack, 'Key');
    const bucket = new s3.Bucket(bucketStack, 'Bucket', { bucketName: 'my-assets-us-east-1', encryptionKey: key });
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
    });
    const role = new iam.Role(stack, 'Grantee', { assumedBy: new iam.AccountRootPrincipal() });

    stackSet.grants.readAssets(role);

    // The role's stack can reference the key, so the key policy doesn't name the role, which would be a cycle
    expect(keyPolicyStatements(bucketStack).filter((statement) => statement.Action === 'kms:Decrypt')).toEqual([]);
    expect(roleKmsStatements(stack)).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Resource: { 'Fn::ImportValue': expect.stringContaining('Key') },
      Condition: { StringEquals: viaS3In('us-east-1') },
    }]);
  });

  test('readAssets allows kms:Decrypt only through S3 in the region of an asset bucket in another region than the StackSet', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const bucketStack = new Stack(app, 'Assets', { env: { account: ACCOUNT, region: 'eu-west-1' } });
    const key = new kms.Key(bucketStack, 'Key');
    const bucket = new s3.Bucket(bucketStack, 'Bucket', { bucketName: 'my-assets-eu-west-1', encryptionKey: key });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'eu-west-1': bucket }),
    });

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    expect(keyPolicyStatements(bucketStack).filter((statement) => statement.Action === 'kms:Decrypt')).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::222222222222:root']] } },
      Resource: '*',
      Condition: { StringEquals: viaS3In('eu-west-1') },
    }]);
  });

  function roleKmsStatements(stack: Stack): any[] {
    return Object.values(Template.fromStack(stack).findResources('AWS::IAM::Policy'))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
      .filter((statement) => statement.Action === 'kms:Decrypt');
  }

  test.each([
    ['in another region', 'eu-west-1', ACCOUNT],
    ['of another account', 'us-east-1', '222222222222'],
  ])('readAssets with a role %s than the key allows kms:Decrypt in the key policy only through S3', (_name, region, account) => {
    const { stack, stackSet } = stackSetWithKmsBucket();
    const granteeStack = new Stack(stack.node.scope as App, 'Reader', { env: { account, region } });
    const role = new iam.Role(granteeStack, 'Grantee', { assumedBy: new iam.AccountRootPrincipal(), roleName: 'asset-reader' });

    stackSet.grants.readAssets(role);

    // The policy of the role allows kms:Decrypt on '*', as for any grant on a key of another environment
    expect(roleKmsStatements(granteeStack)).toEqual([{ Action: 'kms:Decrypt', Effect: 'Allow', Resource: '*' }]);
    expect(keyPolicyStatements(stack).filter((statement) => statement.Action === 'kms:Decrypt')).toEqual([{
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:iam::${account}:role/asset-reader`]] } },
      Resource: '*',
      Condition: { StringEquals: viaS3In('us-east-1') },
    }]);
  });

  test('readAssets on an SSE-S3 asset bucket adds only s3:GetObject to its bucket policy', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const bucket = new s3.Bucket(stack, 'Bucket', { bucketName: 'my-assets-us-east-1', encryption: s3.BucketEncryption.S3_MANAGED });
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucket }),
    });

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    Template.fromStack(stack).resourceCountIs('AWS::KMS::Key', 0);
    expect(bucketPolicyStatements(stack)).toEqual([{
      Action: 's3:GetObject',
      Effect: 'Allow',
      Principal: { AWS: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::222222222222:root']] } },
      Resource: assetObjectsArn(bucketLogicalIdOf(stack)),
    }]);
  });

  test('readAssets leaves imported buckets unchanged', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin');
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
      deploymentType: DeploymentType.serviceManaged(),
    });

    const grant = stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

    expect(grant.success).toBe(false);
    Template.fromStack(stack).resourceCountIs('AWS::S3::BucketPolicy', 0);
    // The only policy is the one of the function that copies the assets
    expect(Object.keys(Template.fromStack(stack).findResources('AWS::IAM::Policy'))).toEqual([
      expect.stringMatching(/^CustomCDKBucketDeployment.*ServiceRoleDefaultPolicy/),
    ]);
  });

  test('readAssets warns that a referenced bucket must allow the target accounts', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin');
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
    });

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    Annotations.fromStack(stack).hasWarning('/Admin/StackSet',
      'the asset bucket for region "us-east-1" is referenced, so CDK can\'t change its policy, allow the target accounts to read \'cdk-stackset-assets/*\' in its bucket policy [ack: @aws-cdk/aws-cloudformation:stackSetAssetBucketNotGranted]');
  });

  test('readAssets does not warn about owned buckets', () => {
    const { stack, stackSet } = stackSetWithHostBucket();

    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));

    Annotations.fromStack(stack).hasNoWarning('/Admin/StackSet', Match.stringLikeRegexp('is referenced, so CDK can'));
  });

  test('readAssets on a referenced StackSet grants nothing', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin');
    const stackSet = StackSet.fromStackSetId(stack, 'Imported', 'my-stackset:2f0a8b4c-1234-5678-9abc-def012345678');

    const grant = StackSetGrants.fromStackSet(stackSet).readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5'));

    expect(grant.success).toBe(false);
    Template.fromStack(stack).resourceCountIs('AWS::S3::BucketPolicy', 0);
  });

  test('without readAssets, asset buckets defined in the app and their keys allow no one to read the assets', () => {
    const app = new App();
    const stack = new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const kmsBucketStack = new Stack(app, 'Assets-us-east-1', { env: { account: ACCOUNT, region: 'us-east-1' } });
    const s3BucketStack = new Stack(app, 'Assets-eu-west-1', { env: { account: ACCOUNT, region: 'eu-west-1' } });
    new LambdaStackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({
        'us-east-1': new s3.Bucket(kmsBucketStack, 'Bucket', { bucketName: 'my-assets-us-east-1', encryptionKey: new kms.Key(kmsBucketStack, 'Key') }),
        'eu-west-1': new s3.Bucket(s3BucketStack, 'Bucket', { bucketName: 'my-assets-eu-west-1', encryption: s3.BucketEncryption.S3_MANAGED }),
      }),
      targets: [StackSetTarget.fromOrganizationalUnits({ organizationalUnits: ['ou-1'], regions: ['us-east-1', 'eu-west-1'] })],
      deploymentType: DeploymentType.serviceManaged(),
    });

    for (const s of [stack, kmsBucketStack, s3BucketStack]) {
      Template.fromStack(s).resourceCountIs('AWS::S3::BucketPolicy', 0);
    }
    // The key policy keeps only its default statement, which lets the account administer the key with IAM policies
    expect(keyPolicyStatements(kmsBucketStack).filter((statement) => [statement.Action].flat().includes('kms:Decrypt'))).toEqual([]);
  });

  test('readAssets without asset buckets grants nothing', () => {
    const app = new App();
    const stackSet = new StackSet(new Stack(app, 'Admin'), 'StackSet');

    expect(stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5')).success).toBe(false);
  });
});

describe('StackSet referenced asset buckets', () => {
  const ACCOUNT = '111111111111';
  const OWNER_UNKNOWN = '@aws-cdk/aws-cloudformation:stackSetAssetBucketOwnerUnknown';

  function ownerUnknownMessage(region: string) {
    return `the asset bucket for region ${JSON.stringify(region)} is referenced, so CDK can't check that it exists or which account owns it, ` +
      'make sure that it exists and is owned by the expected account before you deploy, and in the target accounts deny the execution roles ' +
      `access to that bucket unless 's3:ResourceAccount' is the expected account [ack: ${OWNER_UNKNOWN}]`;
  }

  function hostStack(app: App = new App()) {
    return new Stack(app, 'Admin', { env: { account: ACCOUNT, region: 'us-east-1' } });
  }

  test.each([
    ['fromBucketName', (host: Stack) => s3.Bucket.fromBucketName(host, 'Bucket', 'my-assets')],
    ['fromBucketAttributes with a name', (host: Stack) => s3.Bucket.fromBucketAttributes(host, 'Bucket', { bucketName: 'my-assets' })],
    ['fromBucketAttributes with the account of the stack', (host: Stack) => s3.Bucket.fromBucketAttributes(host, 'Bucket', { bucketName: 'my-assets', account: ACCOUNT })],
    ['fromBucketAttributes with another account', (host: Stack) => s3.Bucket.fromBucketAttributes(host, 'Bucket', { bucketName: 'my-assets', account: '222222222222' })],
  ])('warns that the owner of an asset bucket referenced with %s is unknown', (_name, bucketOf) => {
    const stack = hostStack();
    new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': bucketOf(stack) }),
    });

    const annotations = Annotations.fromStack(stack);
    annotations.hasWarning('/Admin/StackSet', ownerUnknownMessage('us-east-1'));
    // The warning about the bucket policy still needs readAssets()
    annotations.hasNoWarning('*', Match.stringLikeRegexp('stackSetAssetBucketNotGranted'));
  });

  test('warns once for each region with a referenced asset bucket', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({
        'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket-us-east-1', 'my-assets-us-east-1'),
        'eu-west-1': s3.Bucket.fromBucketName(stack, 'Bucket-eu-west-1', 'my-assets-eu-west-1'),
      }),
    });
    stackSet.grants.readAssets(new iam.AccountPrincipal('222222222222'));
    stackSet.grants.readAssets(new iam.AccountPrincipal('333333333333'));

    const warnings = Annotations.fromStack(stack).findWarning('*', Match.stringLikeRegexp(OWNER_UNKNOWN));
    expect(warnings.map((warning) => warning.entry.data).sort()).toEqual([
      ownerUnknownMessage('eu-west-1'),
      ownerUnknownMessage('us-east-1'),
    ]);
  });

  test.each([
    ['in the stack that contains the StackSet', (_app: App, host: Stack) => new s3.Bucket(host, 'Bucket', { bucketName: 'my-assets-us-east-1' }), 'us-east-1'],
    ['in a stack of another region', (app: App) => new s3.Bucket(new Stack(app, 'Assets-eu-west-1', { env: { account: ACCOUNT, region: 'eu-west-1' } }), 'Bucket', { bucketName: 'my-assets-eu-west-1' }), 'eu-west-1'],
  ])('does not warn about the owner of an asset bucket defined %s', (_name, bucketOf, region) => {
    const app = new App();
    const stack = hostStack(app);
    new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ [region]: bucketOf(app, stack) }),
    });

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp(OWNER_UNKNOWN));
  });

  test('does not warn about the owner of a referenced asset bucket once acknowledged', () => {
    const stack = hostStack();
    const stackSet = new StackSet(stack, 'StackSet', {
      assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ 'us-east-1': s3.Bucket.fromBucketName(stack, 'Bucket', 'my-assets') }),
    });
    // The warning is added when the StackSet is created, so it is acknowledged after that
    expect(stackSet.node.metadata.map((entry) => entry.data)).toContain(ownerUnknownMessage('us-east-1'));
    CoreAnnotations.of(stackSet).acknowledgeWarning(OWNER_UNKNOWN, 'the bucket is created and owned by the account of the StackSet');

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp(OWNER_UNKNOWN));
  });
});
