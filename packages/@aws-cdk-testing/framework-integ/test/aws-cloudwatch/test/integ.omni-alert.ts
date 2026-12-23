import { App, CfnOutput, CustomResource, Duration, Fn, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import {
  AccessGrant, AccessGrantPermission, AccessGrantPrincipal, AccessProfile, Alert, AlertComparator, AlertCondition,
  AlertRule, AlertState, AlertTarget, Domain, DomainIdentifier, IdentityProvider, AlertQueryLanguage, Space,
} from 'aws-cdk-lib/aws-cloudwatch';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { Key } from 'aws-cdk-lib/aws-kms';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId, Provider } from 'aws-cdk-lib/custom-resources';

const app = new App();
const stack = new Stack(app, 'OmniAlertIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
//
// A new access grant can take up to a minute to apply to alert creation, so an alert
// created seconds after its grants is rejected with "The alert cannot assume access profile".
// The alerts therefore wait for GrantPropagationWait, which completes 60 seconds after
// the grants are created. No API reports when a grant is ready for alert creation short of
// using it, so the test uses a fixed wait rather than polling by creating and deleting a probe alert.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-alert',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
});

const space = new Space(stack, 'Space', {
  domain: DomainIdentifier.fromDomain(domain),
  spaceName: 'cdk-integ-omni-alert',
  removalPolicy: RemovalPolicy.DESTROY,
});

const profile = new AccessProfile(stack, 'AlertsProfile', {
  space,
  accessProfileName: 'cdk integ alerts',
});

const key = new Key(stack, 'AlertTopicKey', { removalPolicy: RemovalPolicy.DESTROY, pendingWindow: Duration.days(7) });
const topic = new Topic(stack, 'AlertTopic', { masterKey: key });

// Defined before the grants, so the alert's dependencies on them come from the profile, not the order.
const targetsDown = new Alert(stack, 'TargetsDown', {
  space,
  profile,
  alertName: 'cdk-integ-targets-down',
  description: 'Scrape targets that report down.',
  rule: AlertRule.telemetry({
    query: 'up',
    language: AlertQueryLanguage.PROMQL,
    condition: AlertCondition.fieldValue('value', {
      comparator: AlertComparator.LESS_THAN,
      criticalThreshold: 1,
    }),
    evaluationInterval: Duration.minutes(1),
    pendingDuration: Duration.minutes(2),
    recoveryDuration: Duration.seconds(0),
    treatNoDataAs: AlertState.OK,
  }),
  notificationsEnabled: true,
  tags: { Purpose: 'integ-test' },
});

targetsDown.addNotification({ target: AlertTarget.sns(topic), states: [AlertState.CRITICAL, AlertState.OK] });

const minimalAlert = space.addAlert('MinimalAlert', {
  profile,
  alertName: 'cdk-integ-minimal',
  rule: AlertRule.telemetry({
    query: 'up',
    language: AlertQueryLanguage.PROMQL,
    condition: AlertCondition.rowCount({
      comparator: AlertComparator.GREATER_THAN,
      criticalThreshold: 1000,
    }),
    evaluationInterval: Duration.minutes(5),
  }),
});

const readGrant = profile.addAccessGrant('Read', { permission: AccessGrantPermission.READ });

const assumeGrant = new AccessGrant(stack, 'AlertsAssumeProfile', {
  space,
  principal: AccessGrantPrincipal.allAlerts(),
  permission: AccessGrantPermission.assumeAccessProfile(profile),
});

const waitHandler = new Function(stack, 'GrantPropagationWaitHandler', {
  runtime: Runtime.NODEJS_LATEST,
  handler: 'index.handler',
  timeout: Duration.minutes(2),
  code: Code.fromInline(
    'exports.handler = async (event) => {\n' +
    "  if (event.RequestType === 'Create') {\n" +
    '    await new Promise((resolve) => setTimeout(resolve, 60 * 1000));\n' +
    '  }\n' +
    '  return {};\n' +
    '};\n',
  ),
});
const grantPropagationWait = new CustomResource(stack, 'GrantPropagationWait', {
  serviceToken: new Provider(stack, 'GrantPropagationWaitProvider', { onEventHandler: waitHandler }).serviceToken,
});
grantPropagationWait.node.addDependency(readGrant, assumeGrant);
targetsDown.node.addDependency(grantPropagationWait);
minimalAlert.node.addDependency(grantPropagationWait);

const integ = new IntegTest(app, 'OmniAlertInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

integ.assertions.awsApiCall('SNS', 'getTopicAttributes', { TopicArn: topic.topicArn })
  .expect(ExpectedResult.objectLike({
    Attributes: { Policy: Match.stringLikeRegexp('cloudwatch\\.amazonaws\\.com') },
  }));

// The assertion Lambda's bundled SDK has no CloudWatch Omni client, so the alert is read back with
// an AwsCustomResource that installs the latest SDK.
const readBack = new AwsCustomResource(stack, 'GetTargetsDown', {
  onUpdate: {
    service: 'CloudWatchOmni',
    action: 'getAlert',
    parameters: { spaceId: targetsDown.alertRef.spaceId, alertId: targetsDown.alertId },
    physicalResourceId: PhysicalResourceId.of(targetsDown.alertId),
  },
  policy: AwsCustomResourcePolicy.fromStatements([
    new PolicyStatement({ actions: ['cloudwatch:GetAlert'], resources: [targetsDown.alertArn] }),
  ]),
  installLatestAwsSdk: true,
});

// The deployed alert's notification settings, read back above, as one output the assertion below checks.
new CfnOutput(stack, 'TargetsDownNotifications', {
  value: Fn.join('|', [
    'alert.notificationStatus',
    'alert.notificationRules.0.target.type',
    'alert.notificationRules.0.target.arn',
    'alert.notificationRules.0.trigger.stateValues.0',
    'alert.notificationRules.0.trigger.stateValues.1',
  ].map(field => readBack.getResponseField(field))),
});

integ.assertions.awsApiCall('CloudFormation', 'describeStacks', { StackName: stack.stackName })
  .expect(ExpectedResult.objectLike({
    Stacks: [{
      Outputs: Match.arrayWith([{
        OutputKey: 'TargetsDownNotifications',
        OutputValue: Fn.join('|', ['ENABLED', 'sns', topic.topicArn, 'CRITICAL', 'OK']),
      }]),
    }],
  }));

app.synth();
