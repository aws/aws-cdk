import * as path from 'path';
import type { Construct } from 'constructs';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { App, ArnFormat, CfnCapabilities, NestedStack, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as cfn from 'aws-cdk-lib/aws-cloudformation';

/**
 * Deploys two StackSets whose templates contain a NestedStack:
 *
 * - The nested stack of the first StackSet has a topic and a Lambda function. The template of the
 *   nested stack and the code of the function are file assets of the StackSet.
 * - The nested stack of the second StackSet has only a topic, so the template of the nested stack is
 *   its only file asset. That asset is only added while the app is prepared, after the dependencies
 *   and the references between stacks are resolved.
 *
 * The file assets are copied to a referenced asset bucket in the target region, and the stack
 * instances read them from there. The requirements for running this test are:
 *
 * - 2 accounts (they may be the same account):
 *  - A "deployment" account, which the test runs in. It holds the stack that contains the StackSet
 *    and the administration role of the StackSet.
 *  - A "target" account, which the StackSet deploys into. It holds the execution role of the
 *    StackSet and the assertion stack, both in the target region.
 *
 * - The deployment account must be bootstrapped in its region
 * - The target account must be bootstrapped in the target region to trust the deployment account
 *   (`--trust <deployment account>`)
 * - An S3 bucket named `asset-bucket-${deploymentAccount}-${targetRegion}`, created in advance in the
 *   deployment account and the target region. The deployment account must own it. The bucket is
 *   referenced, so CDK doesn't change its policy: if the target account is
 *   not the deployment account, the bucket policy must allow the execution role of the target account
 *   (`arn:aws:iam::<target account>:role/AWSCloudFormationStackSetExecutionRole-nested-stack`)
 *   `s3:GetObject` on `arn:aws:s3:::asset-bucket-${deploymentAccount}-${targetRegion}/cdk-stackset-assets/*`
 * - The below environment variables must be set appropriately:
 *  - `INTEG_DEPLOYMENT_ACCOUNT` and `INTEG_TARGET_ACCOUNT`: the accounts (both default to the account of
 *    the credentials, so the StackSet can also deploy to its own account). `CDK_INTEG_ACCOUNT`
 *    takes precedence over both, so it must be unset for a real deployment
 *  - `CDK_INTEG_REGION` (or `CDK_DEFAULT_REGION`): the region of the stack that contains the StackSet
 *  - `INTEG_TARGET_REGION` (default `us-east-1`): the region the StackSet deploys to
 */

const deploymentAccount = process.env.CDK_INTEG_ACCOUNT ?? process.env.INTEG_DEPLOYMENT_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;
const deploymentRegion = process.env.CDK_INTEG_REGION ?? process.env.CDK_DEFAULT_REGION;
const targetAccount = process.env.CDK_INTEG_ACCOUNT ?? process.env.INTEG_TARGET_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;
const targetRegion = process.env.INTEG_TARGET_REGION ?? 'us-east-1';
const executionRoleName = 'AWSCloudFormationStackSetExecutionRole-nested-stack';
const adminRoleName = 'AWSCloudFormationStackSetAdministrationRole-nested-stack';
const stackSetName = 'integ-stackset-nested-stack';
const topicName = 'integ-stackset-nested-stack-topic';
const topicStackSetName = 'integ-stackset-nested-topic';
const nestedTopicName = 'integ-stackset-nested-topic';
const functionName = 'integ-stackset-nested-stack-echo';
const assetBucketName = `asset-bucket-${deploymentAccount}-${targetRegion}`;

const app = new App({
  postCliContext: {
    '@aws-cdk/core:target-partitions': ['aws', 'aws-us-gov'],
  },
});

/**
 * Create the execution role in the target account first.
 * Only the StackSet administration role of the deployment account can assume it.
 */
class SupportStack extends Stack {
  public readonly executionRole: iam.IRole;
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    this.executionRole = new iam.Role(this, 'CfnExecutionRole', {
      roleName: executionRoleName,
      assumedBy: new iam.ArnPrincipal(`arn:${this.partition}:iam::${deploymentAccount}:root`).withConditions({
        ArnEquals: {
          'aws:PrincipalArn': `arn:${this.partition}:iam::${deploymentAccount}:role/${adminRoleName}`,
        },
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AdministratorAccess'),
      ],
    });
  }
}

/**
 * A nested stack with a topic, and a function whose code is a file asset of the nested stack
 */
class ResourcesNestedStack extends NestedStack {
  constructor(scope: Construct, id: string) {
    super(scope, id);

    new sns.Topic(this, 'Topic', { topicName });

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

/**
 * Create a StackSet whose template contains a nested stack
 */
class NestedStackSet extends cfn.StackSet {
  constructor(scope: Construct, id: string, props: cfn.StackSetProps) {
    super(scope, id, props);

    new ResourcesNestedStack(this, 'Nested');
  }
}

/**
 * A nested stack with a topic
 */
class TopicNestedStack extends NestedStack {
  constructor(scope: Construct, id: string) {
    super(scope, id);

    new sns.Topic(this, 'Topic', { topicName: nestedTopicName });
  }
}

/**
 * Create a StackSet whose only file asset is the template of its nested stack
 */
class NestedTopicStackSet extends cfn.StackSet {
  constructor(scope: Construct, id: string, props: cfn.StackSetProps) {
    super(scope, id, props);

    new TopicNestedStack(this, 'Nested');
  }
}

interface TestCaseProps extends StackProps {
  readonly executionRole: iam.IRole;
}

/**
 * Create the stack which will create the StackSet resource
 */
class TestCase extends Stack {
  constructor(scope: Construct, id: string, props: TestCaseProps) {
    super(scope, id, props);

    // CloudFormation may only assume the administration role on behalf of StackSets in this account
    const adminRole = new iam.Role(this, 'AdminRole', {
      roleName: adminRoleName,
      assumedBy: new iam.ServicePrincipal('cloudformation.amazonaws.com', {
        conditions: {
          StringEquals: { 'aws:SourceAccount': this.account },
          ArnLike: {
            'aws:SourceArn': this.formatArn({
              service: 'cloudformation',
              region: '*',
              resource: 'stackset',
              resourceName: '*',
              arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
            }),
          },
        },
      }),
    });

    // A referenced bucket: its policy is managed outside of the app
    const assetBuckets = cfn.StackSetAssetBuckets.fromRegionalBuckets({
      [targetRegion]: s3.Bucket.fromBucketName(this, 'AssetBucket', assetBucketName),
    });
    const targets = [cfn.StackSetTarget.fromAccounts({
      accounts: [targetAccount!],
      regions: [targetRegion],
    })];
    const deploymentType = cfn.DeploymentType.selfManaged({
      executionRoleName: props.executionRole.roleName,
      adminRole,
    });

    new NestedStackSet(this, 'StackSet', {
      stackSetName,
      assetBuckets,
      targets,
      deploymentType,
      // The function has a role
      capabilities: [CfnCapabilities.ANONYMOUS_IAM],
    });

    new NestedTopicStackSet(this, 'NestedTopicStackSet', {
      stackSetName: topicStackSetName,
      assetBuckets,
      targets,
      deploymentType,
    });
  }
}

const supportStack = new SupportStack(app, 'integ-stack-set-nested-stack-support', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

const testCase = new TestCase(app, 'integ-stack-set-nested-stack', {
  env: {
    account: deploymentAccount,
    region: deploymentRegion,
  },
  executionRole: supportStack.executionRole,
});

testCase.addStackDependency(supportStack);

// The resources of the nested stack are created by the stack instance, so the assertions run in its
// account and region
const assertionStack = new Stack(app, 'integ-stack-set-nested-stack-assertions', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

// The test runner deploys the assertion stack after the test case, but destroys them together:
// the assertion stack, which invokes the function of the nested stack, is destroyed first
assertionStack.addStackDependency(testCase);

const integ = new IntegTest(app, 'integ-stack-set-nested-stack-test', {
  testCases: [testCase],
  assertionStack,
  enableLookups: true,
});

// The topic of the nested stack exists in the target account and region
const topicArn = assertionStack.formatArn({ service: 'sns', resource: topicName });
integ.assertions.awsApiCall('SNS', 'getTopicAttributes', {
  TopicArn: topicArn,
}).expect(ExpectedResult.objectLike({
  Attributes: { TopicArn: topicArn },
}));

// The topic of the nested stack of the second StackSet exists
const nestedTopicArn = assertionStack.formatArn({ service: 'sns', resource: nestedTopicName });
integ.assertions.awsApiCall('SNS', 'getTopicAttributes', {
  TopicArn: nestedTopicArn,
}).expect(ExpectedResult.objectLike({
  Attributes: { TopicArn: nestedTopicArn },
}));

// The function only answers if it was created from its code in the asset bucket of the region
const payload = { message: 'read from the asset bucket of the region by a nested stack' };
integ.assertions.invokeFunction({
  functionName,
  payload: JSON.stringify(payload),
}).expect(ExpectedResult.objectLike({
  StatusCode: 200,
  Payload: Match.serializedJson(payload),
}));

app.synth();
