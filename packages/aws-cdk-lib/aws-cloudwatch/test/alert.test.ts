import { Match, Template } from '../../assertions';
import * as kms from '../../aws-kms';
import * as sns from '../../aws-sns';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';

const SPACE_ARN = 'arn:aws:cloudwatch:eu-west-1:234567890123:space/abcd1234-5678-90ab-cdef-1234567890ab';
const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';
const ALERT_ID = '0123456789abcdef0123456789abcdef';

describe('Alert', () => {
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

  function telemetryRule(options: Partial<cloudwatch.TelemetryRuleOptions> = {}): cloudwatch.AlertRule {
    return cloudwatch.AlertRule.telemetry({
      query: 'up',
      language: cloudwatch.AlertQueryLanguage.PROMQL,
      condition: cloudwatch.AlertCondition.rowCount({
        comparator: cloudwatch.AlertComparator.LESS_THAN,
        criticalThreshold: 1,
      }),
      evaluationInterval: cdk.Duration.minutes(1),
      ...options,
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

  test('minimal configuration', () => {
    newAlert();

    Template.fromStack(stack).hasResource('AWS::CloudWatch::Alert', {
      Properties: Match.objectEquals({
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: 'targets-down',
        ProfileId: { 'Fn::GetAtt': [logicalId(profile), 'ProfileId'] },
        Rule: {
          TelemetryRule: {
            Query: { Expression: 'up', Language: 'PROMQL' },
            Condition: { ThresholdMode: 'COUNT_OF_RESULTS', Comparator: 'LT', CriticalThreshold: 1 },
            Evaluation: { IntervalSeconds: 60 },
          },
        },
      }),
      DependsOn: [logicalId(profile)],
      DeletionPolicy: Match.absent(),
      UpdateReplacePolicy: Match.absent(),
    });
  });

  test('description, notificationsEnabled and tags', () => {
    newAlert({ description: 'Scrape targets are down', notificationsEnabled: false, tags: { Team: 'sre' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
      Description: 'Scrape targets are down',
      NotificationsEnabled: false,
      Tags: [{ Key: 'Team', Value: 'sre' }],
    });
  });

  test('Tags.of reaches the alert', () => {
    newAlert();
    cdk.Tags.of(stack).add('Owner', 'sre');

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
      Tags: [{ Key: 'Owner', Value: 'sre' }],
    });
  });

  test('attributes and reference', () => {
    const alert = newAlert();

    expect(stack.resolve(alert.alertArn)).toEqual({ 'Fn::GetAtt': ['Alert8B5C7F27', 'Arn'] });
    expect(stack.resolve(alert.alertId)).toEqual({ 'Fn::GetAtt': ['Alert8B5C7F27', 'AlertId'] });
    expect(stack.resolve(alert.alertAccountId)).toEqual({ 'Fn::GetAtt': ['Alert8B5C7F27', 'AccountId'] });
    expect(stack.resolve(alert.alertCreatedAt)).toEqual({ 'Fn::GetAtt': ['Alert8B5C7F27', 'CreatedAt'] });
    expect(stack.resolve(alert.alertUpdatedAt)).toEqual({ 'Fn::GetAtt': ['Alert8B5C7F27', 'UpdatedAt'] });
    expect(stack.resolve(alert.alertRef)).toEqual({
      spaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
      alertId: { 'Fn::GetAtt': ['Alert8B5C7F27', 'AlertId'] },
      alertArn: { 'Fn::GetAtt': ['Alert8B5C7F27', 'Arn'] },
    });
    expect(alert.space).toBe(space);
    expect(alert.profile).toBe(profile);
  });

  test('space.addAlert defines the alert as a child of the space', () => {
    const alert = space.addAlert('TargetsDown', { profile, alertName: 'targets-down', rule: telemetryRule() });

    expect(alert.node.scope).toBe(space);
    expect(alert.space).toBe(space);
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
      SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
      Name: 'targets-down',
    });
  });

  test('referenced space has addAlert', () => {
    const importedSpace = cloudwatch.Space.fromSpaceArn(stack, 'ImportedSpace', SPACE_ARN);
    const alert = importedSpace.addAlert('Alert', { profile, alertName: 'imported-space', rule: telemetryRule() });

    expect(stack.resolve(alert.alertRef.spaceId)).toEqual(SPACE_ID);
  });

  test('CfnSpace and CfnAccessProfile', () => {
    const cfnSpace = new cloudwatch.CfnSpace(stack, 'CfnSpace', {
      domainId: 'd-abc456',
      name: 'observability',
      dataAccessRoleArn: 'arn:aws:iam::123456789012:role/DataAccess',
    });
    const cfnProfile = new cloudwatch.CfnAccessProfile(stack, 'CfnProfile', {
      spaceId: cfnSpace.attrSpaceId,
      name: 'alerts',
    });
    newAlert({ space: cfnSpace, profile: cfnProfile });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::Alert', {
      Properties: Match.objectLike({
        SpaceId: { 'Fn::GetAtt': ['CfnSpace', 'SpaceId'] },
        ProfileId: { 'Fn::Select': [1, { 'Fn::Split': ['|', { Ref: 'CfnProfile' }] }] },
      }),
      DependsOn: ['CfnProfile'],
    });
  });

  describe('rules', () => {
    test('SQL rule with every evaluation option', () => {
      newAlert({
        rule: cloudwatch.AlertRule.telemetry({
          query: 'SELECT * FROM "logs.default"',
          language: cloudwatch.AlertQueryLanguage.SQL,
          condition: cloudwatch.AlertCondition.rowCount({
            comparator: cloudwatch.AlertComparator.GREATER_THAN,
            warningThreshold: 10,
            criticalThreshold: 50,
          }),
          evaluationInterval: cdk.Duration.seconds(30),
          pendingDuration: cdk.Duration.minutes(2),
          recoveryDuration: cdk.Duration.minutes(5),
          treatNoDataAs: cloudwatch.AlertState.OK,
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        Rule: Match.objectEquals({
          TelemetryRule: {
            Query: { Expression: 'SELECT * FROM "logs.default"', Language: 'SQL' },
            Condition: { ThresholdMode: 'COUNT_OF_RESULTS', Comparator: 'GT', WarningThreshold: 10, CriticalThreshold: 50 },
            Evaluation: { IntervalSeconds: 30, PendingDurationSeconds: 120, RecoveryDurationSeconds: 300 },
            NoData: { TreatAs: 'OK' },
          },
        }),
      });
    });

    test('zero pending and recovery durations are rendered', () => {
      newAlert({ rule: telemetryRule({ pendingDuration: cdk.Duration.seconds(0), recoveryDuration: cdk.Duration.seconds(0) }) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        Rule: { TelemetryRule: { Evaluation: { IntervalSeconds: 60, PendingDurationSeconds: 0, RecoveryDurationSeconds: 0 } } },
      });
    });

    test('field value condition', () => {
      newAlert({
        rule: telemetryRule({
          condition: cloudwatch.AlertCondition.fieldValue('value', {
            comparator: cloudwatch.AlertComparator.GREATER_THAN_OR_EQUAL,
            warningThreshold: 0.8,
          }),
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        Rule: {
          TelemetryRule: {
            Condition: Match.objectEquals({
              ThresholdMode: 'FIELD_VALUE',
              ThresholdField: 'value',
              Comparator: 'GTE',
              WarningThreshold: 0.8,
            }),
          },
        },
      });
    });

    test.each([
      [cloudwatch.AlertComparator.GREATER_THAN, 'GT'],
      [cloudwatch.AlertComparator.GREATER_THAN_OR_EQUAL, 'GTE'],
      [cloudwatch.AlertComparator.LESS_THAN, 'LT'],
      [cloudwatch.AlertComparator.LESS_THAN_OR_EQUAL, 'LTE'],
      [cloudwatch.AlertComparator.of('EQ'), 'EQ'],
    ])('comparator %#', (comparator, value) => {
      expect(cloudwatch.AlertCondition.rowCount({ comparator, criticalThreshold: 1 })._condition.comparator).toEqual(value);
    });

    test.each([
      [cloudwatch.AlertState.OK, 'OK'],
      [cloudwatch.AlertState.WARNING, 'WARNING'],
      [cloudwatch.AlertState.CRITICAL, 'CRITICAL'],
      [cloudwatch.AlertState.NODATA, 'NODATA'],
      [cloudwatch.AlertState.of('UNKNOWN'), 'UNKNOWN'],
    ])('treatNoDataAs %#', (state, value) => {
      expect(telemetryRule({ treatNoDataAs: state })._render(stack).telemetryRule).toMatchObject({ noData: { treatAs: value } });
    });

    test('custom query language', () => {
      expect(telemetryRule({ language: cloudwatch.AlertQueryLanguage.of('PPL') })._render(stack).telemetryRule)
        .toMatchObject({ query: { expression: 'up', language: 'PPL' } });
    });

    test('tokenized durations are passed through', () => {
      const interval = new cdk.CfnParameter(stack, 'Interval', { type: 'Number' });
      newAlert({ rule: telemetryRule({ evaluationInterval: cdk.Duration.seconds(interval.valueAsNumber) }) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        Rule: { TelemetryRule: { Evaluation: { IntervalSeconds: { Ref: 'Interval' } } } },
      });
    });

    test.each([
      ['evaluationInterval', { evaluationInterval: cdk.Duration.millis(1500) }],
      ['pendingDuration', { pendingDuration: cdk.Duration.millis(60500) }],
      ['recoveryDuration', { recoveryDuration: cdk.Duration.millis(100) }],
    ])('fails when %s is not a whole number of seconds', (prop, options) => {
      expect(() => newAlert({ rule: telemetryRule(options) }))
        .toThrow(`${prop} must be a whole number of seconds`);
    });

    test.each([30, 45, 3600, 7200])('leaves the evaluation interval of %d seconds to the service', (seconds) => {
      expect(telemetryRule({ evaluationInterval: cdk.Duration.seconds(seconds) })._render(stack).telemetryRule)
        .toMatchObject({ evaluation: { intervalSeconds: seconds } });
    });

    test.each([
      ['pendingDuration', { pendingDuration: cdk.Duration.seconds(90) }],
      ['recoveryDuration', { recoveryDuration: cdk.Duration.seconds(30) }],
    ])('fails when %s is not a whole multiple of the interval', (prop, options) => {
      expect(() => newAlert({ rule: telemetryRule(options) }))
        .toThrow(`${prop} must be a whole multiple of evaluationInterval (60 seconds), got`);
    });

    test('accepts durations that are whole multiples of the interval, including zero', () => {
      expect(telemetryRule({ pendingDuration: cdk.Duration.minutes(3), recoveryDuration: cdk.Duration.seconds(0) })
        ._render(stack).telemetryRule).toMatchObject({ evaluation: { pendingDurationSeconds: 180, recoveryDurationSeconds: 0 } });
    });

    test('skips the multiple check when a duration is a token', () => {
      const pending = new cdk.CfnParameter(stack, 'Pending', { type: 'Number' });
      newAlert({ rule: telemetryRule({ pendingDuration: cdk.Duration.seconds(pending.valueAsNumber) }) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        Rule: { TelemetryRule: { Evaluation: { IntervalSeconds: 60, PendingDurationSeconds: { Ref: 'Pending' } } } },
      });
    });

    test('skips the multiple check when the interval is a token', () => {
      const interval = new cdk.CfnParameter(stack, 'Interval', { type: 'Number' });

      expect(() => telemetryRule({
        evaluationInterval: cdk.Duration.seconds(interval.valueAsNumber),
        pendingDuration: cdk.Duration.seconds(90),
      })._render(stack)).not.toThrow();
    });
  });

  describe('access profile ordering', () => {
    test('depends on grants that name the profile, defined before or after the alert', () => {
      const read = profile.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      const alert = newAlert();
      const assume = new cloudwatch.AccessGrant(stack, 'AlertsAssume', {
        space,
        principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
        permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(profile),
      });
      const longForm = new cloudwatch.AccessGrant(stack, 'ProfileRead', {
        space,
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile),
        permission: cloudwatch.AccessGrantPermission.READ,
      });

      const dependsOn = Template.fromStack(stack).findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn;
      expect(dependsOn).toEqual(expect.arrayContaining([
        logicalId(profile), logicalId(read), logicalId(assume), logicalId(longForm),
      ]));
      expect(dependsOn).toHaveLength(4);
    });

    test('does not depend on a grant of the profile that is scoped to the alert itself', () => {
      const read = profile.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      const alert = newAlert();
      const scoped = new cloudwatch.AccessGrant(stack, 'ReadOwnAlert', {
        space,
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile),
        permission: cloudwatch.AccessGrantPermission.custom([{
          actions: ['cloudwatch:GetAlert'],
          resources: [{ resourceType: cloudwatch.ScopedResourceType.ALERT, resourceArns: [alert.alertArn] }],
        }]),
      });

      const template = Template.fromStack(stack);
      expect(template.findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn)
        .toEqual(expect.arrayContaining([logicalId(profile), logicalId(read)]));
      expect(template.findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn).not.toContain(logicalId(scoped));
      expect(template.findResources('AWS::CloudWatch::AccessGrant')[logicalId(scoped)].DependsOn).toBeUndefined();
    });

    test('a grant from profile.addAccessGrant() scoped to the alert does not form a cycle', () => {
      const alert = newAlert();
      const grant = profile.addAccessGrant('ReadAlert', {
        permission: cloudwatch.AccessGrantPermission.custom([{
          actions: ['cloudwatch:GetAlert'],
          resources: [{ resourceType: cloudwatch.ScopedResourceType.ALERT, resourceArns: [alert.alertArn] }],
        }]),
      });

      const dependsOn = Template.fromStack(stack).findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn;
      expect(dependsOn).toContain(logicalId(profile));
      expect(dependsOn).not.toContain(logicalId(grant));
    });

    test('two alerts on one profile, each with a grant scoped to it, do not form a cycle', () => {
      const first = newAlert();
      const second = new cloudwatch.Alert(stack, 'Second', { space, profile, alertName: 'second', rule: telemetryRule() });
      const scopedTo = (id: string, arn: string) => new cloudwatch.AccessGrant(stack, id, {
        space,
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile),
        permission: cloudwatch.AccessGrantPermission.custom([{
          actions: ['cloudwatch:GetAlert'],
          resources: [{ resourceType: cloudwatch.ScopedResourceType.of('Alert'), resourceArns: [arn] }],
        }]),
      });
      const firstGrant = scopedTo('ReadFirst', first.alertArn);
      const secondGrant = scopedTo('ReadSecond', cdk.Stack.of(stack).formatArn({
        service: 'cloudwatch',
        resource: 'alert',
        resourceName: second.alertId,
        arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
      }));

      const alerts = Template.fromStack(stack).findResources('AWS::CloudWatch::Alert');
      for (const alert of [first, second]) {
        expect(alerts[logicalId(alert)].DependsOn).not.toEqual(expect.arrayContaining([logicalId(firstGrant)]));
        expect(alerts[logicalId(alert)].DependsOn).not.toEqual(expect.arrayContaining([logicalId(secondGrant)]));
      }
    });

    test('does not depend on grants that do not name the profile', () => {
      const other = new cloudwatch.AccessProfile(stack, 'Other', { space, accessProfileName: 'other' });
      other.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      space.addAccessGrant('Admins', {
        principal: cloudwatch.AccessGrantPrincipal.accountRoot(),
        permission: cloudwatch.AccessGrantPermission.SPACE_ADMIN,
      });
      const alert = newAlert();

      expect(Template.fromStack(stack).findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn)
        .toEqual([logicalId(profile)]);
    });

    test('grants do not depend on the alert or on each other', () => {
      profile.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      new cloudwatch.AccessGrant(stack, 'AlertsAssume', {
        space,
        principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
        permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(profile),
      });
      newAlert();

      for (const grant of Object.values(Template.fromStack(stack).findResources('AWS::CloudWatch::AccessGrant'))) {
        expect(grant.DependsOn).toBeUndefined();
      }
    });

    test('a referenced profile records grants in the app', () => {
      const imported = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space,
        accessProfileId: 'cw-ap-123456789012-use1-alerts-a1b2c3d4',
      });
      const read = imported.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      const alert = newAlert({ profile: imported });

      expect(Template.fromStack(stack).findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn)
        .toEqual([logicalId(read)]);
    });

    test('a grant in another stack does not make the stacks depend on each other in a cycle', () => {
      const app = new cdk.App();
      const env = { account: '123456789012', region: 'us-east-1' };
      const alertStack = new cdk.Stack(app, 'AlertStack', { env });
      const grantStack = new cdk.Stack(app, 'GrantStack', { env });
      const crossSpace = cloudwatch.Space.fromSpaceAttributes(alertStack, 'Space', {
        spaceArn: `arn:aws:cloudwatch:us-east-1:123456789012:space/${SPACE_ID}`,
        domainId: 'd-abc456',
      });
      const crossProfile = new cloudwatch.AccessProfile(alertStack, 'Profile', { space: crossSpace, accessProfileName: 'alerts' });
      new cloudwatch.AccessGrant(grantStack, 'Read', {
        space: crossSpace,
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(crossProfile),
        permission: cloudwatch.AccessGrantPermission.READ,
      });
      new cloudwatch.Alert(alertStack, 'Alert', {
        space: crossSpace,
        profile: crossProfile,
        alertName: 'targets-down',
        rule: telemetryRule(),
      });

      expect(() => app.synth()).not.toThrow();
      expect(grantStack.dependencies).toContain(alertStack);
      expect(alertStack.dependencies).not.toContain(grantStack);
    });

    test('an alert in another stack waits for the grants in the profile stack', () => {
      const app = new cdk.App();
      const env = { account: '123456789012', region: 'us-east-1' };
      const profileStack = new cdk.Stack(app, 'ProfileStack', { env });
      const alertStack = new cdk.Stack(app, 'AlertStack', { env });
      const crossSpace = cloudwatch.Space.fromSpaceAttributes(profileStack, 'Space', {
        spaceArn: `arn:aws:cloudwatch:us-east-1:123456789012:space/${SPACE_ID}`,
        domainId: 'd-abc456',
      });
      const crossProfile = new cloudwatch.AccessProfile(profileStack, 'Profile', { space: crossSpace, accessProfileName: 'alerts' });
      const read = crossProfile.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      const alert = new cloudwatch.Alert(alertStack, 'Alert', {
        space: crossSpace,
        profile: crossProfile,
        alertName: 'targets-down',
        rule: telemetryRule(),
      });

      expect(() => app.synth()).not.toThrow();
      expect(alert.node.dependencies).toContain(read);
      expect(profileStack.dependencies).not.toContain(alertStack);
    });

    test('does not wait for the grants of a referenced profile in another stack', () => {
      const app = new cdk.App();
      const env = { account: '123456789012', region: 'us-east-1' };
      const alertStack = new cdk.Stack(app, 'AlertStack', { env });
      const permStack = new cdk.Stack(app, 'PermStack', { env });
      const crossDomain = new cloudwatch.Domain(alertStack, 'Domain', {
        domainName: 'alerts-domain',
        identityProviders: [cloudwatch.IdentityProvider.IAM],
      });
      const crossSpace = new cloudwatch.Space(alertStack, 'Space', {
        domain: cloudwatch.DomainIdentifier.fromDomain(crossDomain),
        spaceName: 'alerts-space',
      });
      const imported = cloudwatch.AccessProfile.fromAccessProfileAttributes(permStack, 'Profile', {
        space: crossSpace,
        accessProfileId: 'cw-ap-123456789012-use1-alerts-a1b2c3d4',
      });
      imported.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });
      new cloudwatch.Alert(alertStack, 'Alert', { space: crossSpace, profile: imported, alertName: 'alerts', rule: telemetryRule() });

      expect(() => app.synth()).not.toThrow();
      expect(permStack.dependencies).toContain(alertStack);
      expect(alertStack.dependencies).not.toContain(permStack);
    });

    test('does not wait for a grant in the alert stack when the profile is in another stack', () => {
      const app = new cdk.App();
      const env = { account: '123456789012', region: 'us-east-1' };
      const profileStack = new cdk.Stack(app, 'ProfileStack', { env });
      const alertStack = new cdk.Stack(app, 'AlertStack', { env });
      const crossSpace = cloudwatch.Space.fromSpaceAttributes(profileStack, 'Space', {
        spaceArn: `arn:aws:cloudwatch:us-east-1:123456789012:space/${SPACE_ID}`,
        domainId: 'd-abc456',
      });
      const crossProfile = new cloudwatch.AccessProfile(profileStack, 'Profile', { space: crossSpace, accessProfileName: 'alerts' });
      new cloudwatch.AccessGrant(alertStack, 'AlertsAssume', {
        space: crossSpace,
        principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
        permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(crossProfile),
      });
      new cloudwatch.Alert(alertStack, 'Alert', {
        space: crossSpace,
        profile: crossProfile,
        alertName: 'targets-down',
        rule: telemetryRule(),
      });

      Template.fromStack(alertStack).hasResource('AWS::CloudWatch::Alert', { DependsOn: Match.absent() });
    });

    test('does not wait for grants that name a CfnAccessProfile', () => {
      const cfnProfile = new cloudwatch.CfnAccessProfile(stack, 'CfnProfile', { spaceId: SPACE_ID, name: 'alerts' });
      new cloudwatch.AccessGrant(stack, 'AlertsAssume', {
        space,
        principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
        permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(cfnProfile),
      });
      newAlert({ profile: cfnProfile });

      Template.fromStack(stack).hasResource('AWS::CloudWatch::Alert', { DependsOn: ['CfnProfile'] });
    });
  });

  describe('notifications', () => {
    const SLACK_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:integration/slack-team';
    const PAGERDUTY_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:integration/pagerduty-oncall';

    test('no notification rules renders no NotificationRules', () => {
      newAlert();

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        NotificationRules: Match.absent(),
      });
    });

    test('notificationRules prop and addNotification, in order', () => {
      const alert = newAlert({
        notificationRules: [{
          target: cloudwatch.AlertTarget.slack(SLACK_ARN, 'team-alerts'),
          states: [cloudwatch.AlertState.WARNING, cloudwatch.AlertState.CRITICAL, cloudwatch.AlertState.OK],
        }],
      });
      alert.addNotification({ target: cloudwatch.AlertTarget.pagerDuty(PAGERDUTY_ARN), states: [cloudwatch.AlertState.CRITICAL] });
      alert.addNotification({
        target: cloudwatch.AlertTarget.of(cloudwatch.AlertTargetType.SNS, 'arn:aws:sns:us-east-1:123456789012:audit', {
          metadata: { source: 'cdk' },
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        NotificationRules: [
          {
            Trigger: { StateValues: ['WARNING', 'CRITICAL', 'OK'] },
            Target: { Type: 'slack', Arn: SLACK_ARN, Metadata: { channel: 'team-alerts' } },
          },
          {
            Trigger: { StateValues: ['CRITICAL'] },
            Target: Match.objectEquals({ Type: 'pagerduty', Arn: PAGERDUTY_ARN }),
          },
          {
            Trigger: {},
            Target: { Type: 'sns', Arn: 'arn:aws:sns:us-east-1:123456789012:audit', Metadata: { source: 'cdk' } },
          },
        ],
      });
    });

    test('slack renders the channel with other metadata, and the channel argument wins', () => {
      newAlert({
        notificationRules: [{
          target: cloudwatch.AlertTarget.slack(SLACK_ARN, 'team-alerts', { metadata: { channel: 'other', mention: '@here' } }),
        }],
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        NotificationRules: [{
          Target: { Type: 'slack', Arn: SLACK_ARN, Metadata: Match.objectEquals({ channel: 'team-alerts', mention: '@here' }) },
        }],
      });
    });

    test('a rule without states renders an empty Trigger', () => {
      newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.pagerDuty(PAGERDUTY_ARN) }] });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alert', {
        NotificationRules: [{ Trigger: Match.objectEquals({}), Target: { Type: 'pagerduty' } }],
      });
    });

    test.each([
      [cloudwatch.AlertTargetType.SNS, 'sns'],
      [cloudwatch.AlertTargetType.SLACK, 'slack'],
      [cloudwatch.AlertTargetType.PAGERDUTY, 'pagerduty'],
      [cloudwatch.AlertTargetType.INVESTIGATION, 'investigation'],
      [cloudwatch.AlertTargetType.of('email'), 'email'],
    ])('target type %#', (type, value) => {
      expect(type.value).toEqual(value);
    });

    test('custom targets are bound with the alert', () => {
      const bind = jest.fn().mockReturnValue({ type: cloudwatch.AlertTargetType.SNS, arn: 'arn:aws:sns:us-east-1:123456789012:t' });
      const alert = newAlert();
      alert.addNotification({ target: { bind } });

      expect(bind).toHaveBeenCalledWith(alert, alert);
    });

    describe('SNS', () => {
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
        newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic), states: [cloudwatch.AlertState.CRITICAL] }] });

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
        newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }] });
        new cloudwatch.Alert(stack, 'Second', {
          space,
          profile,
          alertName: 'second',
          rule: telemetryRule(),
          notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }],
        });

        Template.fromStack(stack).hasResourceProperties('AWS::SNS::TopicPolicy', {
          PolicyDocument: { Statement: [publishStatement] },
        });
      });

      test('a topic encrypted with a customer managed key gets a key policy statement', () => {
        const key = new kms.Key(stack, 'Key');
        const topic = new sns.Topic(stack, 'Topic', { masterKey: key });
        newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }] });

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
        newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }] });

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
          notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }],
        });

        Template.fromStack(alertStack).resourceCountIs('AWS::SNS::TopicPolicy', 0);
        Template.fromStack(alertStack).hasResource('AWS::CloudWatch::Alert', { DependsOn: Match.absent() });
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
        alert.addNotification({ target: cloudwatch.AlertTarget.sns(topic) });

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

      test('the alert waits for the topic policy in its stack', () => {
        const topic = new sns.Topic(stack, 'Topic');
        const alert = newAlert({ notificationRules: [{ target: cloudwatch.AlertTarget.sns(topic) }] });

        const template = Template.fromStack(stack);
        const policy = Object.keys(template.findResources('AWS::SNS::TopicPolicy'))[0];
        expect(template.findResources('AWS::CloudWatch::Alert')[logicalId(alert)].DependsOn)
          .toEqual(expect.arrayContaining([logicalId(profile), policy]));
      });
    });
  });

  describe('fromAlertAttributes', () => {
    test('builds the ARN and reference from the space', () => {
      const importedSpace = cloudwatch.Space.fromSpaceArn(stack, 'ImportedSpace', SPACE_ARN);
      const alert = cloudwatch.Alert.fromAlertAttributes(stack, 'Imported', { space: importedSpace, alertId: ALERT_ID });

      const arn = { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:cloudwatch:eu-west-1:234567890123:alert/${ALERT_ID}`]] };
      expect(stack.resolve(alert.alertArn)).toEqual(arn);
      expect(alert.alertId).toEqual(ALERT_ID);
      expect(alert.alertAccountId).toEqual('234567890123');
      expect(alert.space).toBe(importedSpace);
      expect(alert.env).toEqual({ account: '234567890123', region: 'eu-west-1' });
      expect(stack.resolve(alert.alertRef)).toEqual({ spaceId: SPACE_ID, alertId: ALERT_ID, alertArn: arn });
    });

    test('with a space of the app', () => {
      const alert = cloudwatch.Alert.fromAlertAttributes(stack, 'Imported', { space, alertId: ALERT_ID });

      expect(stack.resolve(alert.alertArn)).toEqual({
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:cloudwatch:us-east-1:123456789012:alert/${ALERT_ID}`]],
      });
      expect(stack.resolve(alert.alertRef.spaceId)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] });
    });

    test.each(['alertCreatedAt', 'alertUpdatedAt'] as const)('fails to read %s', (attribute) => {
      const alert = cloudwatch.Alert.fromAlertAttributes(stack, 'Imported', { space, alertId: ALERT_ID });

      expect(() => alert[attribute]).toThrow(`${attribute} is not known for a referenced alert`);
    });
  });

  describe('fromAlertArn', () => {
    const ALERT_ARN = `arn:aws:cloudwatch:eu-west-1:234567890123:alert/${ALERT_ID}`;

    test('takes the ID, account and environment from the ARN', () => {
      const alert = cloudwatch.Alert.fromAlertArn(stack, 'Imported', ALERT_ARN);

      expect(alert.alertArn).toEqual(ALERT_ARN);
      expect(alert.alertId).toEqual(ALERT_ID);
      expect(alert.alertAccountId).toEqual('234567890123');
      expect(alert.space).toBeUndefined();
      expect(alert.env).toEqual({ account: '234567890123', region: 'eu-west-1' });
    });

    test('fails to read alertRef, because the space is not known', () => {
      const alert = cloudwatch.Alert.fromAlertArn(stack, 'Imported', ALERT_ARN);

      expect(() => alert.alertRef).toThrow(/the space of alert .* is not known; reference it with Alert.fromAlertAttributes\(\) instead/);
    });

    test.each(['alertCreatedAt', 'alertUpdatedAt'] as const)('fails to read %s', (attribute) => {
      const alert = cloudwatch.Alert.fromAlertArn(stack, 'Imported', ALERT_ARN);

      expect(() => alert[attribute]).toThrow(`${attribute} is not known for a referenced alert`);
    });

    test.each([
      `arn:aws:cloudwatch:eu-west-1:234567890123:omni-dashboard/${ALERT_ID}`,
      `arn:aws:sns:eu-west-1:234567890123:alert/${ALERT_ID}`,
      'arn:aws:cloudwatch:eu-west-1:234567890123:alert/',
    ])('fails for an ARN that is not an alert ARN: %s', (arn) => {
      expect(() => cloudwatch.Alert.fromAlertArn(stack, 'Imported', arn)).toThrow(/expected an alert ARN/);
    });

    test('accepts a token ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'AlertArn').valueAsString;
      const alert = cloudwatch.Alert.fromAlertArn(stack, 'Imported', arn);

      expect(alert.alertArn).toEqual(arn);
      expect(stack.resolve(alert.alertId)).toEqual({ 'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'AlertArn' }] }] }] }] });
    });
  });
});
