import * as fs from 'fs';
import * as path from 'path';
import { Construct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import * as kms from '../../aws-kms';
import * as lambda from '../../aws-lambda';
import * as s3 from '../../aws-s3';
import { BucketEncryption } from '../../aws-s3';
import * as s3_assets from '../../aws-s3-assets';
import { ServerSideEncryption } from '../../aws-s3-deployment';
import * as sns from '../../aws-sns';
import * as cdk from '../../core';
import * as cxapi from '../../cx-api';
import * as servicecatalog from '../lib';

/* eslint-disable @stylistic/quote-props */
describe('ProductStack', () => {
  test('Asset bucket undefined in product stack without assets', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const mainStack = new cdk.Stack(app, 'MyStack');
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack');

    // THEN
    expect(productStack._getAssetBucket()).toBeUndefined();
  });

  test('Used defined Asset bucket in product stack with assets', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    const productStack = new ProductWithAnAsset(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(productStack._getAssetBucket()).toBeDefined();
    const template = JSON.parse(fs.readFileSync(path.join(assembly.directory, productStack.templateFile), 'utf-8'));
    Template.fromJSON(template).hasResourceProperties('AWS::Lambda::Function', {
      Code: {
        S3Bucket: 'test-asset-bucket',
        S3Key: 'd3833f63e813b3a96ea04c8c50ca98209330867f5f6ac358efca11f85a3476c2.zip',
      },
    });
  });

  test('assets are published by the parent stack when the asset bucket is in the parent stack', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    new ProductWithAnAsset(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(fileAssetHashes(assembly, 'MyStack')).toContain(PRODUCT_ASSET_HASH);
    Template.fromStack(mainStack).hasResourceProperties('Custom::CDKBucketDeployment', {
      SourceObjectKeys: [`${PRODUCT_ASSET_HASH}.zip`],
    });
  });

  test('assets are published by the asset bucket stack when the asset bucket is in another stack', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const bucketStack = new cdk.Stack(app, 'BucketStack');
    const productParentStack = new cdk.Stack(app, 'ProductParentStack');
    const testAssetBucket = new s3.Bucket(bucketStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    const productStack = new ProductWithAnAsset(productParentStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(fileAssetHashes(assembly, 'BucketStack')).toContain(PRODUCT_ASSET_HASH);
    expect(fileAssetHashes(assembly, 'ProductParentStack')).not.toContain(PRODUCT_ASSET_HASH);
    Template.fromStack(bucketStack).hasResourceProperties('Custom::CDKBucketDeployment', {
      SourceObjectKeys: [`${PRODUCT_ASSET_HASH}.zip`],
    });
    Template.fromStack(productParentStack).resourceCountIs('Custom::CDKBucketDeployment', 0);
    const template = JSON.parse(fs.readFileSync(path.join(assembly.directory, productStack.templateFile), 'utf-8'));
    Template.fromJSON(template).hasResourceProperties('AWS::Lambda::Function', {
      Code: {
        S3Bucket: 'test-asset-bucket',
        S3Key: `${PRODUCT_ASSET_HASH}.zip`,
      },
    });
  });

  test('Use correct assetPath when outdir is absolute', () => {
    // GIVEN
    const app = new cdk.App({
      outdir: '/tmp/foobar',
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const mainStack = new cdk.Stack(app, 'MyStackAbsolutePath');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    new ProductWithAnAsset(mainStack, 'MyProductStackAbsolutePath', {
      assetBucket: testAssetBucket,
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(assembly.directory).toBe('/tmp/foobar');
  });

  test.each([true, false])('Can enable or disable anlaytics reporting in product stack', (enabled) => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStackAbsolutePath');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    const productStack = new ProductWithAnAsset(mainStack, 'MyProductStackAbsolutePath', {
      assetBucket: testAssetBucket,
      analyticsReporting: enabled,
      description: 'foo bar',
    });

    // THEN
    const assembly = app.synth();
    const stackTemplate = JSON.parse(fs.readFileSync(path.join(assembly.directory, productStack.templateFile), 'utf-8'));
    Template.fromJSON(stackTemplate).resourceCountIs('AWS::CDK::Metadata', enabled ? 1 : 0);
    expect(Template.fromJSON(stackTemplate).toJSON().Description).toEqual('foo bar');
  });

  test('Used defined Asset bucket in product stack with nested assets', () => {
    // GIVEN
    const app = new cdk.App(
    );
    const mainStack = new cdk.Stack(app, 'MyStack');
    let templateFileUrl = '';
    class PortfolioStage extends cdk.Stage {
      constructor(scope: Construct, id: string) {
        super(scope, id);

        const portfolioStack: cdk.Stack = new cdk.Stack(this, 'NestedStack');

        const testAssetBucket = new s3.Bucket(portfolioStack, 'TestAssetBucket', {
          bucketName: 'test-asset-bucket',
        });
        const productStack = new servicecatalog.ProductStack(portfolioStack, 'MyProductStack', {
          assetBucket: testAssetBucket,
        });

        new lambda.Function(productStack, 'HelloHandler', {
          runtime: lambda.Runtime.PYTHON_3_9,
          code: lambda.Code.fromAsset(path.join(__dirname, 'assets')),
          handler: 'index.handler',
        });

        expect(productStack._getAssetBucket()).toBeDefined();
        templateFileUrl = productStack.templateFile;
      }
    }
    const portfolioStage = new PortfolioStage(mainStack, 'PortfolioStage');

    // WHEN
    app.synth();

    // THEN
    const template = JSON.parse(fs.readFileSync(path.join(portfolioStage.outdir, templateFileUrl), 'utf-8'));
    Template.fromJSON(template).hasResourceProperties('AWS::Lambda::Function', {
      Code: {
        S3Bucket: 'test-asset-bucket',
        S3Key: 'd3833f63e813b3a96ea04c8c50ca98209330867f5f6ac358efca11f85a3476c2.zip',
      },
    });
  });

  test('nested stack in product stack', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });

    class ServiceCatalogSampleStack extends cdk.Stack {
      constructor(scope: Construct, id: string) {
        super(scope, id);

        new servicecatalog.CloudFormationProduct(this, 'SampleProduct', {
          productName: 'Sample Product',
          owner: 'owner',
          productVersions: [
            {
              productVersionName: 'v1',
              cloudFormationTemplate: servicecatalog.CloudFormationTemplate.fromProductStack(
                new SampleProductStack(this, 'SampleProductStack', {
                  assetBucket: new s3.Bucket(this, 'AssetBucket', {
                    bucketName: 'test-asset-bucket',
                  }),
                }),
              ),
            },
          ],
        });
      }
    }

    class SampleNestedStack extends cdk.NestedStack {
      constructor(scope: Construct, id: string) {
        super(scope, id);

        new lambda.Function(this, 'HelloHandler', {
          runtime: lambda.Runtime.PYTHON_3_9,
          code: lambda.Code.fromAsset(path.join(__dirname, 'assets')),
          handler: 'index.handler',
        });
      }
    }

    class SampleProductStack extends servicecatalog.ProductStack {
      constructor(scope: Construct, id: string, props: servicecatalog.ProductStackProps) {
        super(scope, id, props);

        new SampleNestedStack(this, 'SampleNestedStack');
      }
    }

    const stack = new ServiceCatalogSampleStack(app, 'ServicecatalogSampleStack');

    // WHEN
    app.synth();

    // THEN
    Template.fromJSON(Template.fromStack(stack)).hasResourceProperties('Custom::CDKBucketDeployment', {
      SourceBucketNames: [
        {
          'Fn::Sub': 'cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}',
        },
        {
          'Fn::Sub': 'cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}',
        },
      ],
      SourceObjectKeys: [
        'd3833f63e813b3a96ea04c8c50ca98209330867f5f6ac358efca11f85a3476c2.zip',
        'da185071753dd5fcd7bd1ff5f2882a5449980d60ed72cf65fe2b779dbbb30eeb.json',
      ],
      DestinationBucketName: {
        Ref: 'AssetBucket1D025086',
      },
    });
  });

  test('fails if bucketName is not specified in product stack with assets', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
    });

    // THEN
    expect(() => {
      new s3_assets.Asset(productStack, 'testAsset', {
        path: path.join(__dirname, 'assets'),
      });
    }).toThrow('A ProductStack\'s assetBucket must have a physical name');
  });

  // The synthesizer resolves the L1 `bucketName` of an owned asset bucket. If that name
  // contains a token (e.g. account/region to make it unique), resolve() returns a
  // CloudFormation intrinsic object ({ 'Fn::Join.. }) instead of a string.
  test('addFileAsset requires the asset bucket name to not contain tokens', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: `test-asset-bucket-${cdk.Aws.ACCOUNT_ID}-${cdk.Aws.REGION}`,
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
    });

    // THEN
    expect(() => {
      new s3_assets.Asset(productStack, 'testAsset', {
        path: path.join(__dirname, 'assets'),
      });
    }).toThrow('may not have Tokens in its physical name');
  });

  test('fails if Asset bucket is not defined in product stack with assets', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack');

    // THEN
    expect(() => {
      new s3_assets.Asset(productStack, 'testAsset', {
        path: path.join(__dirname, 'assets'),
      });
    }).toThrow('An Asset Bucket must be provided to use Assets');
  });

  test('fails if defined at root', () => {
    // GIVEN
    const app = new cdk.App();

    // THEN
    expect(() => {
      new servicecatalog.ProductStack(app, 'ProductStack');
    }).toThrow(/must be defined within scope of another non-product stack/);
  }),

  test('fails if defined without a parent stack', () => {
    // GIVEN
    const app = new cdk.App();
    const group = new Construct(app, 'group');

    // THEN
    expect(() => {
      new servicecatalog.ProductStack(group, 'ProductStack');
    }).toThrow(/must be defined within scope of another non-product stack/);
  });

  test('can be defined as a direct child or an indirect child of a Stack', () => {
    // GIVEN
    const parent = new cdk.Stack();

    // THEN
    expect(() => {
      new servicecatalog.ProductStack(parent, 'direct');
    }).not.toThrow();
  });

  test('product stack is not synthesized as a stack artifact into the assembly', () => {
    // GIVEN
    const app = new cdk.App();
    const parentStack = new cdk.Stack(app, 'ParentStack');
    new servicecatalog.ProductStack(parentStack, 'ProductStack');

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(assembly.artifacts.length).toEqual(3);
  });

  test('product stack records its template file in metadata', () => {
    // GIVEN
    const app = new cdk.App();
    const parent = new cdk.Stack(app, 'ParentStack');
    const productStack = new servicecatalog.ProductStack(parent, 'ProductStack');

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(assembly.getStackArtifact(parent.artifactId).findMetadataByType(cxapi.CDK_TEMPLATE_FILE_KEY)).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: `/${productStack.node.path}`, data: productStack.templateFile }),
    ]));
  });

  test('the template of the product stack is synthesized into the cloud assembly', () => {
    // GIVEN
    const app = new cdk.App();
    const parent = new cdk.Stack(app, 'ParentStack');
    const productStack = new servicecatalog.ProductStack(parent, 'ProductStack');
    new sns.Topic(productStack, 'SNSTopicProduct');

    // WHEN
    const assembly = app.synth();

    // THEN
    const template = JSON.parse(fs.readFileSync(path.join(assembly.directory, productStack.templateFile), 'utf-8'));
    expect(template).toEqual({
      Resources: {
        SNSTopicProduct20605D98: {
          Type: 'AWS::SNS::Topic',
        },
      },
    });
  });

  test('fails if KMS encryption for assetBucket enabled without a KMS key', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
      serverSideEncryption: ServerSideEncryption.AWS_KMS,
    });

    // THEN
    expect(() => {
      new s3_assets.Asset(productStack, 'testAsset', {
        path: path.join(__dirname, 'assets'),
      });
    }).toThrow('A KMS Key must be provided to use SSE_KMS');
  });

  test('fails if KMS key is provided without KMS encryption for assetBucket enabled', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testKmsKey = new kms.Key(mainStack, 'TestKmsKey');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
      serverSideEncryptionAwsKmsKeyId: testKmsKey.keyId,
    });

    // THEN
    expect(() => {
      new s3_assets.Asset(productStack, 'testAsset', {
        path: path.join(__dirname, 'assets'),
      });
    }).toThrow('A SSE_KMS encryption must be enabled if you provide KMS Key');
  });

  test('BucketDeployment with SSE_KMS encryption for assetBucket enabled', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testKmsKey = new kms.Key(mainStack, 'TestKmsKey');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
      encryptionKey: testKmsKey,
      encryption: BucketEncryption.KMS,
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
      serverSideEncryption: ServerSideEncryption.AWS_KMS,
      serverSideEncryptionAwsKmsKeyId: testKmsKey.keyId,
    });

    new lambda.Function(productStack, 'HelloHandler', {
      runtime: lambda.Runtime.PYTHON_3_9,
      code: lambda.Code.fromAsset(path.join(__dirname, 'assets')),
      handler: 'index.handler',
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(productStack._getAssetBucket()).toBeDefined();
    const mainStackTemplate = JSON.parse(fs.readFileSync(path.join(assembly.directory, mainStack.templateFile), 'utf-8'));
    Template.fromJSON(mainStackTemplate).hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: {
        sse: 'aws:kms',
        'sse-kms-key-id': {
          Ref: 'TestKmsKeyF793768B',
        },
      },
    });
  });

  test('BucketDeployment with SSE_S3 encryption for assetBucket enabled', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
      encryption: BucketEncryption.S3_MANAGED,
    });
    const productStack = new ProductWithAnAsset(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
      serverSideEncryption: ServerSideEncryption.AES_256,
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(productStack._getAssetBucket()).toBeDefined();
    const mainStackTemplate = JSON.parse(fs.readFileSync(path.join(assembly.directory, mainStack.templateFile), 'utf-8'));
    Template.fromJSON(mainStackTemplate).hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: {
        sse: 'AES256',
      },
    });
  });

  test('BucketDeployment with custom memoryLimit', () => {
    // GIVEN
    const app = new cdk.App();
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
    });
    const productStack = new servicecatalog.ProductStack(mainStack, 'MyProductStack', {
      assetBucket: testAssetBucket,
      memoryLimit: 256,
    });

    new lambda.Function(productStack, 'HelloHandler', {
      runtime: lambda.Runtime.PYTHON_3_9,
      code: lambda.Code.fromAsset(path.join(__dirname, 'assets')),
      handler: 'index.handler',
    });

    // WHEN
    const assembly = app.synth();

    // THEN
    expect(productStack._getAssetBucket()).toBeDefined();
    const mainStackTemplate = JSON.parse(fs.readFileSync(path.join(assembly.directory, mainStack.templateFile), 'utf-8'));
    Template.fromJSON(mainStackTemplate).hasResourceProperties('AWS::Lambda::Function', {
      MemorySize: 256,
    });
  });

  test('Two product stacks with assets in the same portfolio', () => {
    // GIVEN
    const app = new cdk.App({
      postCliContext: {
        '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
      },
    });
    const mainStack = new cdk.Stack(app, 'MyStack');
    const testAssetBucket = new s3.Bucket(mainStack, 'TestAssetBucket', {
      bucketName: 'test-asset-bucket',
      encryption: BucketEncryption.S3_MANAGED,
    });

    const portfolio = new servicecatalog.Portfolio(mainStack, 'Portfolio', {
      displayName: 'MyPortfolio',
      providerName: 'MyProvider',
    });

    portfolio.addProduct(new servicecatalog.CloudFormationProduct(mainStack, 'Product1', {
      productName: 'Prod 1',
      owner: 'Owner 1',
      productVersions: [{
        productVersionName: 'v1',
        cloudFormationTemplate: servicecatalog.CloudFormationTemplate.fromProductStack(
          new ProductWithAnAsset(mainStack, 'MyProductStack1', {
            assetBucket: testAssetBucket,
          }),
        ),
      }],
    }));
    portfolio.addProduct(new servicecatalog.CloudFormationProduct(mainStack, 'Product2', {
      productName: 'Prod 2',
      owner: 'Owner 2',
      productVersions: [{
        productVersionName: 'v1',
        cloudFormationTemplate: servicecatalog.CloudFormationTemplate.fromProductStack(
          new ProductWithAnAsset(mainStack, 'MyProductStack2', {
            assetBucket: testAssetBucket,
            description: 'Just a description to make the asset definitely different',
          }),
        ),
      }],
    }));

    // WHEN
    app.synth();

    // THEN - should not throw, and there will be a single CDKBucketDeployment
    const template = Template.fromStack(mainStack);
    template.hasResourceProperties('Custom::CDKBucketDeployment', {
      SourceObjectKeys: [
        // Don't care what the key is, as long as there is only one element in the array; both products use the exact
        // same asset so it only needs to be copied once.
        Match.anyValue(),
      ],
    });
  });

  test('product stack adds template-producer metadata to the cloud assembly', () => {
    // GIVEN
    const app = new cdk.App({ stackTraces: false });
    const parentStack = new cdk.Stack(app, 'ParentStack');
    const productStack = new servicecatalog.ProductStack(parentStack, 'ProductStack');
    new cdk.CfnResource(productStack, 'Resource', { type: 'AWS::Test::Resource' });

    // WHEN
    const assembly = app.synth();

    // THEN — product stack metadata is collected in the parent stack artifact
    const parentArtifact = assembly.getStackArtifact(parentStack.artifactId);
    const entries = parentArtifact.findMetadataByType(cxapi.CDK_TEMPLATE_FILE_KEY);
    const productEntry = entries.find(e => e.path.includes('ProductStack'));
    expect(productEntry).toEqual({
      path: '/' + productStack.node.path,
      type: cxapi.CDK_TEMPLATE_FILE_KEY,
      data: productStack.templateFile,
    });
  });

  test('product stack template is passed to validation plugins', () => {
    // GIVEN
    const app = new cdk.App({ stackTraces: false });
    const parentStack = new cdk.Stack(app, 'ParentStack');
    const productStack = new servicecatalog.ProductStack(parentStack, 'ProductStack');
    new cdk.CfnResource(productStack, 'Resource', { type: 'AWS::SQS::Queue' });

    const received: cdk.PolicyValidationStack[] = [];
    cdk.Validations.of(app).addPlugins({
      name: 'capturing-plugin',
      validate(context: cdk.IPolicyValidationContext) {
        received.push(...context.stackTemplates);
        return { success: true, violations: [] };
      },
    });

    // WHEN
    app.synth();

    // THEN
    const product = received.find(s => s.stackConstructPath === productStack.node.path);
    expect(product?.templatePath).toEqual(path.join(app.outdir, productStack.templateFile));
  });
});

const PRODUCT_ASSET_HASH = 'd3833f63e813b3a96ea04c8c50ca98209330867f5f6ac358efca11f85a3476c2';

function fileAssetHashes(assembly: cxapi.CloudAssembly, stackName: string): string[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(assembly.directory, `${stackName}.assets.json`), 'utf-8'));
  return Object.keys(manifest.files ?? {});
}

class ProductWithAnAsset extends servicecatalog.ProductStack {
  constructor(scope: Construct, id: string, props: servicecatalog.ProductStackProps & { description?: string }) {
    super(scope, id, props);

    new lambda.Function(this, 'HelloHandler', {
      runtime: lambda.Runtime.PYTHON_3_9,
      description: props.description,
      code: lambda.Code.fromAsset(path.join(__dirname, 'assets')),
      handler: 'index.handler',
    });
  }
}

describe('ProductStack references and dependencies', () => {
  let app: cdk.App;
  let parentStack: cdk.Stack;
  let productStack: servicecatalog.ProductStack;

  beforeEach(() => {
    app = new cdk.App();
    parentStack = new cdk.Stack(app, 'ParentStack');
    productStack = new servicecatalog.ProductStack(parentStack, 'ProductStack');
  });

  test('a ProductStack resource can reference a value in its parent stack', () => {
    // GIVEN
    const parentTopic = new sns.Topic(parentStack, 'ParentTopic');

    // WHEN
    new cdk.CfnResource(productStack, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: parentTopic.topicArn },
    });

    // THEN
    Template.fromStack(parentStack).hasOutput('*', {
      Export: { Name: Match.stringLikeRegexp('ParentStack') },
    });
    Template.fromJSON(productStackTemplate(productStack)).hasResourceProperties('Test::Consumer', {
      TopicArn: { 'Fn::ImportValue': Match.stringLikeRegexp('ParentStack') },
    });
  });

  test('a ProductStack resource can reference a value in its parent stack when the parent has an explicit environment', () => {
    // GIVEN
    const envApp = new cdk.App();
    const envParent = new cdk.Stack(envApp, 'ParentStack', { env: { account: '111111111111', region: 'us-east-1' } });
    const envProduct = new servicecatalog.ProductStack(envParent, 'ProductStack');
    // L1 on purpose: L2 physical-name checks treat the env-agnostic ProductStack as a different environment
    const producer = new cdk.CfnResource(envParent, 'Producer', { type: 'Test::Producer' });

    // WHEN
    new cdk.CfnResource(envProduct, 'Consumer', {
      type: 'Test::Consumer',
      properties: { Value: producer.getAtt('Value') },
    });

    // THEN
    Template.fromJSON(productStackTemplate(envProduct)).hasResourceProperties('Test::Consumer', {
      Value: { 'Fn::ImportValue': Match.stringLikeRegexp('ParentStack') },
    });
  });

  test('a weak reference from a ProductStack to its parent stack uses Fn::GetStackOutput', () => {
    // GIVEN
    const weakApp = new cdk.App({ context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: 'weak' } });
    const weakParent = new cdk.Stack(weakApp, 'ParentStack');
    const weakProduct = new servicecatalog.ProductStack(weakParent, 'ProductStack');
    const parentTopic = new sns.Topic(weakParent, 'ParentTopic');

    // WHEN
    new cdk.CfnResource(weakProduct, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: parentTopic.topicArn },
    });

    // THEN
    Template.fromJSON(productStackTemplate(weakProduct)).hasResourceProperties('Test::Consumer', {
      TopicArn: { 'Fn::GetStackOutput': Match.objectLike({ StackName: 'ParentStack' }) },
    });
    Template.fromStack(weakParent).hasOutput('*', { Export: Match.absent() });
  });

  test('a ProductStack reference to another top-level stack does not add a dependency to the parent stack', () => {
    // GIVEN
    const otherStack = new cdk.Stack(app, 'OtherStack');
    const otherTopic = new sns.Topic(otherStack, 'OtherTopic');

    // WHEN
    new cdk.CfnResource(productStack, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: otherTopic.topicArn },
    });
    app.synth();

    // THEN
    expect(parentStack.dependencies.map((s) => s.node.path)).toEqual([]);
  });

  test('a ProductStack reference to another top-level stack does not create a dependency cycle', () => {
    // GIVEN
    const otherStack = new cdk.Stack(app, 'OtherStack');
    const otherTopic = new sns.Topic(otherStack, 'OtherTopic');
    otherStack.addStackDependency(parentStack);

    // WHEN
    new cdk.CfnResource(productStack, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: otherTopic.topicArn },
    });

    // THEN
    expect(() => app.synth()).not.toThrow();
  });

  test('a weak reference from a ProductStack to a stack in a different region than its parent reads the output from that region', () => {
    // GIVEN
    const crApp = new cdk.App({ context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: 'weak' } });
    const crParent = new cdk.Stack(crApp, 'ParentStack', { env: { account: '111111111111', region: 'us-east-1' } });
    const crProduct = new servicecatalog.ProductStack(crParent, 'ProductStack');
    const otherStack = new cdk.Stack(crApp, 'OtherStack', { env: { account: '111111111111', region: 'us-west-2' } });
    const otherResource = new cdk.CfnResource(otherStack, 'OtherResource', { type: 'Test::Producer' });

    // WHEN
    new cdk.CfnResource(crProduct, 'Consumer', {
      type: 'Test::Consumer',
      properties: { Value: otherResource.getAtt('Value') },
    });

    // THEN - readable from any region in the producer's account, so no role is needed
    Template.fromJSON(productStackTemplate(crProduct)).hasResourceProperties('Test::Consumer', {
      Value: {
        'Fn::GetStackOutput': {
          StackName: 'OtherStack',
          Region: 'us-west-2',
          OutputName: Match.stringLikeRegexp('^PublishOutput'),
          RoleArn: Match.absent(),
        },
      },
    });
    Template.fromStack(crParent).resourceCountIs('Custom::CrossRegionExportReader', 0);
    expect(crParent.dependencies).toEqual([]);
  });

  test('a ProductStack that imports a value warns that it can only be provisioned in the producer environment', () => {
    // GIVEN
    const parentTopic = new sns.Topic(parentStack, 'ParentTopic');

    // WHEN
    new cdk.CfnResource(productStack, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: parentTopic.topicArn },
    });

    // THEN
    Annotations.fromStack(parentStack).hasWarning('/ParentStack/ProductStack',
      Match.stringLikeRegexp("consumes values from stack 'ParentStack': it can only be provisioned in the same account"));
  });

  test('fails with a user error when a parent stack resource references a value inside the ProductStack', () => {
    // GIVEN
    const productTopic = new sns.Topic(productStack, 'ProductTopic');

    // WHEN
    new cdk.CfnResource(parentStack, 'Consumer', {
      type: 'Test::Consumer',
      properties: { TopicArn: productTopic.topicArn },
    });

    // THEN
    expectUserError(() => app.synth(), /cannot reference a value .* \(inside a ProductStack\)/);
  });

  test('fails with a user error when a ProductStack resource depends on a parent stack resource', () => {
    // GIVEN
    const sibling = new sns.Topic(parentStack, 'Sibling');
    const consumer = new sns.Topic(productStack, 'Consumer');

    // WHEN
    consumer.node.addDependency(sibling);

    // THEN
    expectUserError(() => app.synth(), /\(inside a ProductStack\)/);
  });

  test('fails with a user error when productStack depends on a sibling construct in the parent stack', () => {
    // GIVEN
    const sibling = new sns.Topic(parentStack, 'Sibling');

    // WHEN
    productStack.node.addDependency(sibling);

    // THEN
    expectUserError(() => app.synth(), /can ?not add a dependency on a ProductStack/i);
  });

  test('fails with a user error when a sibling construct in the parent stack depends on productStack', () => {
    // GIVEN
    const sibling = new sns.Topic(parentStack, 'Sibling');

    // WHEN
    sibling.node.addDependency(productStack);

    // THEN
    expectUserError(() => app.synth(), /can ?not add a dependency on a ProductStack/i);
  });
});

function productStackTemplate(productStack: servicecatalog.ProductStack): any {
  const assembly = cdk.App.of(productStack)!.synth();
  return JSON.parse(fs.readFileSync(path.join(assembly.directory, productStack.templateFile), 'utf-8'));
}

function expectUserError(block: () => void, message: RegExp) {
  let error: unknown;
  try {
    block();
  } catch (e) {
    error = e;
  }
  expect(error).toBeDefined();
  expect(cdk.Errors.isValidationError(error)).toBe(true);
  expect((error as Error).message).toMatch(message);
}
