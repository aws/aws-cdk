import type { Construct } from 'constructs';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { App, Stack } from 'aws-cdk-lib';
import type { CfnResource, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as cfn from 'aws-cdk-lib/aws-cloudformation';
import { USE_LEGACY_IDS_FOR_STACKSET_MIGRATION } from 'aws-cdk-lib/cx-api';

/**
 * A self managed StackSet with the `@aws-cdk/aws-cloudformation:useLegacyIdsForStackSetMigration` feature
 * flag gets the logical IDs and the default name that the cdklabs/cdk-stacksets package gives the same
 * StackSet. The test checks them in the deployed stack.
 *
 * The stack that contains the StackSet has an explicit stack name, one of the cases where the default
 * StackSetName differs without the flag. The expected values are the ones that cdk-stacksets synthesizes
 * for the same app.
 *
 * The requirements for running this test are:
 *
 * - 2 accounts (they may be the same account):
 *  - A "deployment" account, which the test runs in. It holds the stack that contains the StackSet and
 *    the administration role that the StackSet creates.
 *  - A "target" account, which the StackSet deploys into. It holds the execution role of the StackSet.
 *
 * - The target account must be bootstrapped to trust the deployment account (`--trust <deployment account>`)
 * - The below environment variables must be set appropriately:
 *  - `INTEG_DEPLOYMENT_ACCOUNT` and `INTEG_TARGET_ACCOUNT`: the accounts (both default to the account of
 *    the credentials, so the StackSet can also deploy to its own account). `CDK_INTEG_ACCOUNT`
 *    takes precedence over both, so it must be unset for a real deployment
 *  - `CDK_INTEG_REGION` (or `CDK_DEFAULT_REGION`): the region of the stack that contains the StackSet
 *  - `INTEG_TARGET_REGION` (default `us-east-1`): the region the StackSet deploys to
 */

const deploymentAccount = process.env.CDK_INTEG_ACCOUNT ?? process.env.INTEG_DEPLOYMENT_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;
const targetAccount = process.env.CDK_INTEG_ACCOUNT ?? process.env.INTEG_TARGET_ACCOUNT ?? process.env.CDK_DEFAULT_ACCOUNT;
const deploymentRegion = process.env.CDK_INTEG_REGION ?? process.env.CDK_DEFAULT_REGION;
const targetRegion = process.env.INTEG_TARGET_REGION ?? 'us-east-1';
const executionRoleName = 'AWSCloudFormationStackSetExecutionRole-integ-legacy-ids';
const hostStackName = 'integ-stackset-legacy-ids-host';

/** The logical IDs and the name that cdk-stacksets gives the StackSet of this app */
const CDK_STACKSETS = {
  stackSetLogicalId: 'StackSet6E6355CF',
  adminRoleLogicalId: 'AdminRole38563C57',
  adminRolePolicyLogicalId: 'AdminRoleDefaultPolicy1C2AB961',
  stackSetName: 'integstacksetlegacyidshostStackSet9B49629C',
};

const app = new App({
  postCliContext: {
    '@aws-cdk/core:target-partitions': ['aws', 'aws-us-gov'],
    [USE_LEGACY_IDS_FOR_STACKSET_MIGRATION]: true,
  },
});

/**
 * Create the execution role in the target account first.
 * This is the role that CloudFormation will use (comparable to the cfn-exec bootstrap role)
 */
class SupportStack extends Stack {
  public readonly executionRole: iam.IRole;
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // Only the administration role that the StackSet creates can assume it. CloudFormation names that role
    // `<stack name>-<logical ID>-<suffix>`, so this also checks its logical ID when the StackSet deploys.
    this.executionRole = new iam.Role(this, 'CfnExecutionRole', {
      roleName: executionRoleName,
      assumedBy: new iam.ArnPrincipal(`arn:${this.partition}:iam::${deploymentAccount}:root`).withConditions({
        ArnLike: {
          'aws:PrincipalArn': `arn:${this.partition}:iam::${deploymentAccount}:role/${hostStackName}-${CDK_STACKSETS.adminRoleLogicalId}-*`,
        },
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AdministratorAccess'),
      ],
    });

    // This test uses the administration role that the StackSet creates. Its name is generated, so the
    // trust can't name it with ArnEquals: it matches the name with ArnLike, and the rule is suppressed.
    (this.executionRole.node.defaultChild as CfnResource).addMetadata('guard', {
      SuppressedRules: ['IAM_ROLE_ROOT_PRINCIPAL_NEEDS_CONDITIONS'],
    });
  }
}

/**
 * Create a StackSet that creates an SNS topic
 */
class TopicStackSet extends cfn.StackSet {
  constructor(scope: Construct, id: string, props: cfn.StackSetProps) {
    super(scope, id, props);

    new sns.Topic(this, 'Topic');
  }
}

interface TestCaseProps extends StackProps {
  executionRole: iam.IRole;
}

/**
 * Create the stack which will create the StackSet resource and its administration role
 */
class TestCase extends Stack {
  constructor(scope: Construct, id: string, props: TestCaseProps) {
    super(scope, id, props);

    new TopicStackSet(this, 'StackSet', {
      targets: [cfn.StackSetTarget.fromAccounts({
        accounts: [targetAccount!],
        regions: [targetRegion],
      })],
      permissionModel: cfn.PermissionModel.selfManaged({
        executionRoleName: props.executionRole.roleName,
      }),
    });
  }
}

const supportStack = new SupportStack(app, 'integ-stackset-legacy-ids-support', {
  env: {
    account: targetAccount,
    region: targetRegion,
  },
});

const testCase = new TestCase(app, 'integ-stackset-legacy-ids', {
  stackName: hostStackName,
  env: {
    account: deploymentAccount,
    region: deploymentRegion,
  },
  executionRole: supportStack.executionRole,
});

testCase.addStackDependency(supportStack);

const integ = new IntegTest(app, 'integ-stackset-legacy-ids-test', {
  testCases: [testCase],
});

// The deployed stack has the resources with the logical IDs of cdk-stacksets
const expectedResources: Array<[string, string]> = [
  [CDK_STACKSETS.stackSetLogicalId, 'AWS::CloudFormation::StackSet'],
  [CDK_STACKSETS.adminRoleLogicalId, 'AWS::IAM::Role'],
  [CDK_STACKSETS.adminRolePolicyLogicalId, 'AWS::IAM::Policy'],
];
for (const [logicalId, resourceType] of expectedResources) {
  integ.assertions.awsApiCall('CloudFormation', 'describeStackResource', { StackName: hostStackName, LogicalResourceId: logicalId })
    .assertAtPath('StackResourceDetail.ResourceType', ExpectedResult.stringLikeRegexp(`^${resourceType}$`));
}

// The StackSet has the name of cdk-stacksets, and its stack instance is deployed. Assert only these
// fields: DescribeStackSet returns the whole template, which is too large for an assertion.
integ.assertions.awsApiCall('CloudFormation', 'describeStackSet', { StackSetName: CDK_STACKSETS.stackSetName })
  .assertAtPath('StackSet.Status', ExpectedResult.stringLikeRegexp('^ACTIVE$'));
integ.assertions.awsApiCall('CloudFormation', 'listStackInstances', { StackSetName: CDK_STACKSETS.stackSetName })
  .assertAtPath('Summaries.0.StackInstanceStatus.DetailedStatus', ExpectedResult.stringLikeRegexp('^SUCCEEDED$'));

app.synth();
