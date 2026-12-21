import * as path from 'path';
import type { Construct } from 'constructs';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { App, Aws, CfnCapabilities, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { CfnResource, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as cfn from 'aws-cdk-lib/aws-cloudformation';

/**
 * A service managed StackSet that deploys to an AWS Organizations organizational unit,
 * narrowed to one of its accounts by an intersection account filter. Its template has a file
 * asset (the code of a Lambda function), and the test invokes the function.
 *
 * Deploying it needs an AWS Organization with a delegated administrator account, with trusted
 * access enabled, and an organizational unit to deploy to. The requirements for running this test are:
 *
 * - The test runs in the delegated administrator account, which holds the stack that contains the
 *   StackSet and the asset bucket, in its own stack in the target region. It must be bootstrapped in
 *   its region and in the target region.
 * - The target account must be bootstrapped in the target region to trust the delegated administrator
 *   account (`--trust <deployment account>`), for the assertion stack.
 * - The below environment variables must be set appropriately:
 *  - `INTEG_DEPLOYMENT_ACCOUNT`: the delegated administrator account (defaults to the account of the
 *    credentials). `CDK_INTEG_ACCOUNT` takes precedence, so it must be unset for a real deployment
 *  - `CDK_INTEG_REGION` (or `CDK_DEFAULT_REGION`): the region of the stack that contains the StackSet
 *  - `INTEG_TARGET_OU`: the organizational unit to deploy to
 *  - `INTEG_TARGET_ACCOUNT`: an account in `INTEG_TARGET_OU` that the intersection filter deploys to
 *  - `INTEG_TARGET_REGION` (default `us-east-1`): the region the StackSet deploys to
 */

const deploymentAccount = process.env.CDK_INTEG_ACCOUNT ?? process.env.INTEG_DEPLOYMENT_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;
const deploymentRegion = process.env.CDK_INTEG_REGION ?? process.env.CDK_DEFAULT_REGION;
const targetOu = process.env.INTEG_TARGET_OU ?? 'ou-abcd-11111111';
const targetAccount = process.env.INTEG_TARGET_ACCOUNT ?? '111111111111';
const targetRegion = process.env.INTEG_TARGET_REGION ?? 'us-east-1';
const functionName = 'integ-stack-set-service-managed-echo';

const app = new App();

/**
 * Create the bucket that holds the file assets of the StackSet in the target region
 */
class AssetBucketStack extends Stack {
  public readonly bucket: s3.Bucket;
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    this.bucket = new s3.Bucket(this, 'AssetBucket', {
      bucketName: `integ-stack-set-service-managed-assets-${deploymentAccount}-${targetRegion}`,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
  }
}

/**
 * Create a StackSet with a topic and a function, whose code is a file asset
 */
class LambdaStackSet extends cfn.StackSet {
  constructor(scope: Construct, id: string, props: cfn.StackSetProps) {
    super(scope, id, props);

    new sns.Topic(this, 'Topic');
    new lambda.Function(this, 'Lambda', {
      functionName,
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'lambda')),
      // Without its own log group, the function would log to a log group that is kept when the test is destroyed
      logGroup: new logs.LogGroup(this, 'LogGroup', { removalPolicy: RemovalPolicy.DESTROY }),
    });
  }
}

interface TestCaseProps extends StackProps {
  assetBucket: s3.IBucket;
}

class TestCase extends Stack {
  constructor(scope: Construct, id: string, props: TestCaseProps) {
    super(scope, id, props);

    const stackSet = new LambdaStackSet(this, 'StackSet', {
      assetBuckets: cfn.StackSetAssetBuckets.fromRegionalBuckets({ [targetRegion]: props.assetBucket }),
      targets: [cfn.StackSetTarget.fromOrganizationalUnits({
        organizationalUnits: [targetOu],
        regions: [targetRegion],
        accountFilter: cfn.StackSetAccountFilter.intersection([targetAccount]),
      })],
      deploymentType: cfn.DeploymentType.serviceManaged(),
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });

    // Only the execution role that StackSets creates in the target account reads the code, when it
    // creates the function
    stackSet.grants.readAssets(new iam.AccountPrincipal(targetAccount).withConditions({
      ArnLike: { 'aws:PrincipalArn': `arn:${Aws.PARTITION}:iam::${targetAccount}:role/stacksets-exec-*` },
    }));
  }
}

const assetBucketStack = new AssetBucketStack(app, 'integ-stack-set-service-managed-bucket', {
  env: {
    account: deploymentAccount,
    region: targetRegion,
  },
});

// The stack that contains the StackSet depends on the stack of its asset bucket, which the StackSet adds
const testCase = new TestCase(app, 'integ-stack-set-service-managed', {
  env: {
    account: deploymentAccount,
    region: deploymentRegion,
  },
  assetBucket: assetBucketStack.bucket,
});

// The function is created by the stack instance, so the assertions run in its account and region
const assertionStack = new Stack(app, 'integ-stack-set-service-managed-assertions', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

// The test runner deploys the assertion stack after the test case, but destroys them together:
// the assertion stack, which grants invoke access on the function, is destroyed first
assertionStack.addStackDependency(testCase);

// StackSets names the execution role in the target account `stacksets-exec-<hash>`, so the bucket policy
// that `readAssets` adds can't name it with ArnEquals: it matches the name with ArnLike, and the rule is
// suppressed.
(assetBucketStack.bucket.policy!.node.defaultChild as CfnResource).addMetadata('guard', {
  SuppressedRules: ['RESOURCE_POLICY_ROOT_PRINCIPAL_NEEDS_CONDITIONS'],
});

const integ = new IntegTest(app, 'integ-stack-set-service-managed-test', {
  testCases: [testCase],
  assertionStack,
});

// The function only answers if it was created from the code in the asset bucket of its region
const payload = { message: 'read from the asset bucket of the region' };
integ.assertions.invokeFunction({
  functionName,
  payload: JSON.stringify(payload),
}).expect(ExpectedResult.objectLike({
  StatusCode: 200,
  Payload: Match.serializedJson(payload),
}));

app.synth();
