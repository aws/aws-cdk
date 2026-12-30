import * as path from 'path';
import type { Construct } from 'constructs';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { App, ArnFormat, Stack } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cfn from 'aws-cdk-lib/aws-cloudformation';

/**
 * Deploys a StackSet whose template is a local file, uploaded as an asset of the stack that
 * contains the StackSet, and checks that CloudFormation propagates the tags of the StackSet to the
 * resources of the stack instance. The template is not defined in the app, so CDK can't tag its
 * resources itself. The requirements for running this test are:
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
const executionRoleName = 'AWSCloudFormationStackSetExecutionRole-from-asset';
const adminRoleName = 'AWSCloudFormationStackSetAdministrationRole-from-asset';
const stackSetName = 'integ-stackset-template-from-asset';
// The name of the topic in stack-set-template/template.json
const topicName = 'integ-stackset-template-from-asset-topic';
const tag = { Key: 'integ:stackset', Value: 'propagated' };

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

    new cfn.StackSet(this, 'StackSet', {
      stackSetName,
      // CloudFormation propagates the tags of the StackSet to its stack instances and their resources
      tags: { [tag.Key]: tag.Value },
      targets: [cfn.StackSetTarget.fromAccounts({
        accounts: [targetAccount!],
        regions: [targetRegion],
      })],
      template: cfn.StackSetTemplate.fromAsset(path.join(__dirname, 'stack-set-template', 'template.json')),
      permissionModel: cfn.PermissionModel.selfManaged({
        executionRoleName: props.executionRole.roleName,
        adminRole,
      }),
    });
  }
}

const supportStack = new SupportStack(app, 'integ-stack-set-template-from-asset-support', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

const testCase = new TestCase(app, 'integ-stack-set-template-from-asset', {
  env: {
    account: deploymentAccount,
    region: deploymentRegion,
  },
  executionRole: supportStack.executionRole,
});

testCase.addStackDependency(supportStack);

// The topic is created by the stack instance, so the assertions run in its account and region
const assertionStack = new Stack(app, 'integ-stack-set-template-from-asset-assertions', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

// The test runner deploys the assertion stack after the test case, but destroys them together:
// the assertion stack, which reads the topic of the stack instance, is destroyed first
assertionStack.addStackDependency(testCase);

const integ = new IntegTest(app, 'integ-stack-set-template-from-asset-test', {
  testCases: [testCase],
  assertionStack,
  enableLookups: true,
});

// The topic of the template exists in the target account and region, with the tag of the StackSet
const topicArn = assertionStack.formatArn({ service: 'sns', resource: topicName });
integ.assertions.awsApiCall('SNS', 'getTopicAttributes', {
  TopicArn: topicArn,
}).expect(ExpectedResult.objectLike({
  Attributes: { TopicArn: topicArn },
}));

integ.assertions.awsApiCall('SNS', 'listTagsForResource', {
  ResourceArn: topicArn,
}).expect(ExpectedResult.objectLike({
  Tags: Match.arrayWith([tag]),
}));

app.synth();
