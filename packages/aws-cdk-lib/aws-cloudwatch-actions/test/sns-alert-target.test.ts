import { Match, Template } from '../../assertions';
import * as cloudwatch from '../../aws-cloudwatch';
import * as kms from '../../aws-kms';
import * as sns from '../../aws-sns';
import * as cdk from '../../core';
import * as actions from '../lib';

const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';

let stack: cdk.Stack;
let space: cloudwatch.Space;
let profile: cloudwatch.AccessProfile;

beforeEach(() => {
  stack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
  const domain = new cloudwatch.Domain(stack, 'Domain', {
    domainName: 'observability',
    identityProviders: [cloudwatch.IdentityProvider.IAM],
  });
  space = new cloudwatch.Space(stack, 'Space', {
    domain: cloudwatch.DomainIdentifier.fromDomain(domain),
    spaceName: 'observability',
  });
  profile = new cloudwatch.AccessProfile(stack, 'Profile', {
    space,
    accessProfileName: 'alerts',
  });
});

function telemetryRule(): cloudwatch.AlertRule {
  return cloudwatch.AlertRule.telemetry({
    query: 'up',
    language: cloudwatch.AlertQueryLanguage.PROMQL,
    condition: cloudwatch.AlertCondition.rowCount({
      comparator: cloudwatch.AlertComparator.LESS_THAN,
      criticalThreshold: 1,
    }),
    evaluationInterval: cdk.Duration.minutes(1),
  });
}

function newAlert(props: Partial<cloudwatch.AlertProps> = {}): cloudwatch.Alert {
  return new cloudwatch.Alert(stack, 'Alert', {
    space,
    profile,
    alertName: 'targets-down',
    rule: telemetryRule(),
    ...props,
  });
}

function logicalId(construct: cdk.IResource): string {
  return stack.getLogicalId(construct.node.defaultChild as cdk.CfnElement);
}

describe('SnsAlertTarget', () => {
  const publishStatement = {
    Effect: 'Allow',
    Action: 'sns:Publish',
    Principal: { Service: 'cloudwatch.amazonaws.com' },
    Resource: { Ref: 'TopicBFC7AF6E' },
    Condition: {
      StringEquals: { 'aws:SourceAccount': '123456789012' },
      ArnLike: {
        'aws:SourceArn': { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:us-east-1:123456789012:alert/*']] },
      },
    },
  };

  test('renders the topic and lets alerts of the account publish to it', () => {
    const topic = new sns.Topic(stack, 'Topic');
    newAlert({ notificationRules: [{ target: new actions.SnsAlertTarget(topic), states: [cloudwatch.AlertState.CRITICAL] }] });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::Alert', {
      NotificationRules: [{
        Trigger: { StateValues: ['CRITICAL'] },
        Target: Match.objectEquals({ Type: 'sns', Arn: { Ref: 'TopicBFC7AF6E' } }),
      }],
    });
    template.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: { Statement: [publishStatement] },
    });
  });

  test('two alerts on one topic share one statement', () => {
    const topic = new sns.Topic(stack, 'Topic');
    newAlert({ notificationRules: [{ target: new actions.SnsAlertTarget(topic) }] });
    new cloudwatch.Alert(stack, 'Second', {
      space,
      profile,
      alertName: 'second',
      rule: telemetryRule(),
      notificationRules: [{ target: new actions.SnsAlertTarget(topic) }],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: { Statement: [publishStatement] },
    });
  });

  test('a topic encrypted with a customer managed key gets a key policy statement', () => {
    const key = new kms.Key(stack, 'Key');
    const topic = new sns.Topic(stack, 'Topic', { masterKey: key });
    newAlert({ notificationRules: [{ target: new actions.SnsAlertTarget(topic) }] });

    Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
      KeyPolicy: {
        Statement: Match.arrayWith([{
          Effect: 'Allow',
          Action: ['kms:Decrypt', 'kms:GenerateDataKey*'],
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Resource: '*',
          Condition: publishStatement.Condition,
        }]),
      },
    });
  });

  test('a referenced topic gets no policy', () => {
    const topic = sns.Topic.fromTopicArn(stack, 'Imported', 'arn:aws:sns:us-east-1:123456789012:on-call');
    newAlert({ notificationRules: [{ target: new actions.SnsAlertTarget(topic) }] });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::SNS::TopicPolicy', 0);
    template.hasResourceProperties('AWS::CloudWatch::Alert', {
      NotificationRules: [{ Target: { Type: 'sns', Arn: 'arn:aws:sns:us-east-1:123456789012:on-call' } }],
    });
  });

  test('a topic in another stack gets the policy in its own stack, conditioned on the alert environment', () => {
    const app = new cdk.App();
    const topicStack = new cdk.Stack(app, 'TopicStack', { env: { account: '123456789012', region: 'us-east-1' } });
    const alertStack = new cdk.Stack(app, 'AlertStack', { env: { account: '123456789012', region: 'us-east-1' } });
    const topic = new sns.Topic(topicStack, 'Topic');
    const alertSpace = cloudwatch.Space.fromSpaceAttributes(alertStack, 'Space', {
      spaceArn: `arn:aws:cloudwatch:us-east-1:123456789012:space/${SPACE_ID}`,
      domainId: 'd-abc456',
    });
    new cloudwatch.Alert(alertStack, 'Alert', {
      space: alertSpace,
      profile: cloudwatch.AccessProfile.fromAccessProfileAttributes(alertStack, 'Profile', {
        space: alertSpace,
        accessProfileId: 'cw-ap-123456789012-use1-alerts-a1b2c3d4',
      }),
      alertName: 'cross-stack-topic',
      rule: telemetryRule(),
      notificationRules: [{ target: new actions.SnsAlertTarget(topic) }],
    });

    Template.fromStack(alertStack).resourceCountIs('AWS::SNS::TopicPolicy', 0);
    Template.fromStack(topicStack).hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: { Statement: [publishStatement] },
    });
  });

  test('an environment-agnostic alert conditions the policy on the stack account and Region', () => {
    const agnostic = new cdk.Stack();
    const agnosticSpace = cloudwatch.Space.fromSpaceAttributes(agnostic, 'Space', {
      spaceArn: `arn:aws:cloudwatch:us-east-1:123456789012:space/${SPACE_ID}`,
      domainId: 'd-abc456',
    });
    const alert = new cloudwatch.Alert(agnostic, 'Alert', {
      space: agnosticSpace,
      profile: cloudwatch.AccessProfile.fromAccessProfileAttributes(agnostic, 'Profile', {
        space: agnosticSpace,
        accessProfileId: 'cw-ap-123456789012-use1-alerts-a1b2c3d4',
      }),
      alertName: 'agnostic',
      rule: telemetryRule(),
    });
    const topic = new sns.Topic(agnostic, 'Topic');
    alert.addNotification({ target: new actions.SnsAlertTarget(topic) });

    Template.fromStack(agnostic).hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: {
        Statement: [Match.objectLike({
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':', { Ref: 'AWS::AccountId' }, ':alert/*',
                ]],
              },
            },
          },
        })],
      },
    });
  });

  test('the alert does not depend on the topic policy', () => {
    const topic = new sns.Topic(stack, 'Topic');
    const alert = newAlert({ notificationRules: [{ target: new actions.SnsAlertTarget(topic) }] });

    expect(Template.fromStack(stack).findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn)
      .toEqual([logicalId(profile)]);
  });
});
