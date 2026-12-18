import { Annotations, Match, Template } from '../../assertions';
import { LambdaAction } from '../../aws-cloudwatch-actions/lib';
import { Role, ServicePrincipal } from '../../aws-iam';
import * as lambda from '../../aws-lambda';
import { LogGroup } from '../../aws-logs';
import { Duration, Fn, Stack, Token, Validations } from '../../core';
import type { IAlarmAction } from '../lib';
import { AlarmState, ComparisonOperator, LogAlarm, TreatMissingData } from '../lib';

describe('LogAlarm', () => {
  let stack: Stack;
  let queryRole: Role;
  let logGroup: LogGroup;

  beforeEach(() => {
    stack = new Stack();
    queryRole = new Role(stack, 'QueryRole', {
      assumedBy: new ServicePrincipal('logs.amazonaws.com'),
    });
    logGroup = new LogGroup(stack, 'LogGroup');
  });

  function baseProps() {
    return {
      threshold: 5,
      comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
      queryResultsToEvaluate: 3,
      queryResultsToAlarm: 2,
      queryString: 'fields @message | filter @message like /ERROR/',
      aggregationExpression: 'count(*)',
      logGroups: [logGroup],
      scheduledQueryRole: queryRole,
      scheduleRate: Duration.minutes(5),
    };
  }

  test('creates an AWS::CloudWatch::LogAlarm with the expected properties', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ComparisonOperator: 'GreaterThanThreshold',
      Threshold: 5,
      QueryResultsToEvaluate: 3,
      QueryResultsToAlarm: 2,
      ScheduledQueryConfiguration: {
        QueryString: 'fields @message | filter @message like /ERROR/',
        AggregationExpression: 'count(*)',
        LogGroupIdentifiers: [{
          'Fn::Select': [0, { 'Fn::Split': [':*', { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogGroup'), 'Arn'] }] }],
        }],
        ScheduleConfiguration: { ScheduleExpression: 'rate(5 minutes)' },
      },
    });
  });

  test('singularises the schedule unit when rate is 1 minute', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.minutes(1),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: { ScheduleConfiguration: { ScheduleExpression: 'rate(1 minute)' } },
    });
  });

  test('renders whole-hour rates as hours', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.hours(1),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: { ScheduleConfiguration: { ScheduleExpression: 'rate(1 hour)' } },
    });
  });

  test.each([
    [Duration.hours(2), 'rate(2 hours)'],
    [Duration.days(1), 'rate(1 day)'],
    [Duration.days(2), 'rate(2 days)'],
  ])('renders a rate of %s in the largest whole unit', (rate, expression) => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: rate,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: { ScheduleConfiguration: { ScheduleExpression: expression } },
    });
  });

  test('defaults to alarming when every evaluated result is greater than or equal to the threshold', () => {
    const { comparisonOperator, queryResultsToAlarm, ...props } = baseProps();
    void comparisonOperator;
    void queryResultsToAlarm;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      QueryResultsToEvaluate: 3,
      QueryResultsToAlarm: 3,
    });
  });

  test('renders alarmDescription', () => {
    new LogAlarm(stack, 'Alarm', { ...baseProps(), alarmDescription: 'Errors in the application log' });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      AlarmDescription: 'Errors in the application log',
    });
  });

  test('supports treatMissingData and actionsEnabled', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      treatMissingData: TreatMissingData.NOT_BREACHING,
      actionsEnabled: false,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      TreatMissingData: 'notBreaching',
      ActionsEnabled: false,
    });
  });

  test('renders the scheduled query role arn and offsets', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleStartTimeOffset: Duration.minutes(5),
      scheduleEndTimeOffset: Duration.seconds(0),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: {
        ScheduledQueryRoleARN: { 'Fn::GetAtt': [Match.stringLikeRegexp('^QueryRole'), 'Arn'] },
        ScheduleConfiguration: {
          ScheduleExpression: 'rate(5 minutes)',
          StartTimeOffset: 300,
          EndTimeOffset: 0,
        },
      },
    });
  });

  test('defaults scheduleStartTimeOffset to scheduleRate', () => {
    new LogAlarm(stack, 'Alarm', { ...baseProps(), scheduleRate: Duration.hours(1) });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: {
        ScheduleConfiguration: {
          ScheduleExpression: 'rate(1 hour)',
          StartTimeOffset: 3600,
          EndTimeOffset: Match.absent(),
        },
      },
    });
  });

  test('renders the warm-up configuration', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      warmUp: {
        warmUpPeriod: Duration.hours(1),
        onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      WarmUpConfiguration: {
        WarmUpPeriodDurationInMinutes: 60,
        OnlyStartEvaluatingAfterWarmUpPeriodEnds: true,
      },
    });
  });

  test('omits the warm-up configuration when not provided', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      WarmUpConfiguration: Match.absent(),
    });
  });

  test.each([Duration.seconds(30), Duration.minutes(2881)])('fails for a warmUpPeriod of %s', (warmUpPeriod) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      warmUp: { warmUpPeriod },
    })).toThrow(/warmUpPeriod must be a whole number of minutes between 1 and 2880/);
  });

  test('applies tags to the alarm', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      tags: { team: 'observability', env: 'prod' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      Tags: [
        { Key: 'env', Value: 'prod' },
        { Key: 'team', Value: 'observability' },
      ],
    });
  });

  test('warns when an unsupported action type is added', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    const aiopsAction: IAlarmAction = {
      bind: () => ({ alarmActionArn: 'arn:aws:aiops:us-east-1:123456789012:investigation-group/my-group' }),
    };

    alarm.addAlarmAction(aiopsAction);

    Annotations.fromStack(stack).hasWarning('/Default/Alarm',
      Match.stringLikeRegexp('log alarms do not dispatch this action type'));
  });

  test.each([
    ['an SNS subscription', 'arn:aws:sns:us-east-1:123456789012:my-topic:8b7c4d2e-1111-2222-3333-444455556666'],
    ['a Lambda layer', 'arn:aws:lambda:us-east-1:123456789012:layer:my-layer:1'],
    ['a Systems Manager automation definition', 'arn:aws:ssm:us-east-1:123456789012:automation-definition/my-runbook'],
  ])('warns for %s', (_name, alarmActionArn) => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    alarm.addAlarmAction({ bind: () => ({ alarmActionArn }) });

    Annotations.fromStack(stack).hasWarning('/Default/Alarm',
      Match.stringLikeRegexp('log alarms do not dispatch this action type'));
  });

  test.each([
    ['a Lambda function', 'arn:aws:lambda:us-east-1:123456789012:function:my-function'],
    ['a Lambda function alias', 'arn:aws:lambda:us-east-1:123456789012:function:my-function:live'],
    ['a Systems Manager OpsItem', 'arn:aws:ssm:us-east-1:123456789012:opsitem:3#CATEGORY=Availability'],
  ])('does not warn for %s', (_name, alarmActionArn) => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    alarm.addAlarmAction({ bind: () => ({ alarmActionArn }) });

    Annotations.fromStack(stack).hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('do not dispatch'));
  });

  test('warns that query permissions are unscoped when logGroups is not set', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', props);

    Annotations.fromStack(stack).hasWarning('/Default/Alarm',
      Match.stringLikeRegexp('logGroups is not set, so the query must select its own log groups with SOURCE or the alarm is rejected at deploy time; the scheduled query role is granted query permissions on every log group in the account and region, and the scheduled query role is also granted logs:DescribeLogGroups on \\*'));
  });

  test('does not warn about unscoped query permissions when logGroups is set', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    Annotations.fromStack(stack).hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('logGroups is not set'));
  });

  test('names the log line role in the unscoped permissions warning when there is one', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', { ...props, actionLogLines: { count: 5 } });

    Annotations.fromStack(stack).hasWarning('/Default/Alarm',
      Match.stringLikeRegexp('the scheduled query role and the log line role are granted query permissions on every log group in the account and region'));
  });

  test('does not warn about unscoped permissions with a log line role when logGroups is set', () => {
    new LogAlarm(stack, 'Alarm', { ...baseProps(), actionLogLines: { count: 5 } });

    Annotations.fromStack(stack).hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('logGroups is not set'));
  });

  test('attaches the action service and resource as warning context, so an acknowledgement suppresses only matching actions', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    alarm.addAlarmAction(
      { bind: () => ({ alarmActionArn: 'arn:aws:lambda:us-east-1:123456789012:layer:my-layer:1' }) },
      { bind: () => ({ alarmActionArn: 'arn:aws:ssm:us-east-1:123456789012:automation-definition/my-runbook' }) },
    );

    Validations.of(alarm).acknowledge({
      id: 'aws-cdk-lib/aws-cloudwatch:logAlarmUnsupportedAction',
      reason: 'lambda layer actions are attached intentionally',
      where: { service: 'lambda', resource: 'layer' },
    });

    const annotations = Annotations.fromStack(stack);
    annotations.hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('layer:my-layer'));
    annotations.hasWarning('/Default/Alarm', Match.stringLikeRegexp('automation-definition/my-runbook'));
  });

  test('attaches the alarm state as warning context, so an acknowledgement suppresses only actions for that state', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    alarm.addOkAction({ bind: () => ({ alarmActionArn: 'arn:aws:ssm:us-east-1:123456789012:opsitem:3' }) });
    alarm.addInsufficientDataAction({ bind: () => ({ alarmActionArn: 'arn:aws:ssm:us-east-1:123456789012:opsitem:2' }) });

    Validations.of(alarm).acknowledge({
      id: 'aws-cdk-lib/aws-cloudwatch:logAlarmUnsupportedAction',
      reason: 'the OK OpsItem action is attached intentionally',
      where: { state: AlarmState.OK },
    });

    const annotations = Annotations.fromStack(stack);
    annotations.hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('opsitem:3'));
    annotations.hasWarning('/Default/Alarm', Match.stringLikeRegexp('opsitem:2'));
  });

  test('fails for an empty aggregationExpression', () => {
    const props = baseProps();
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...props,
      aggregationExpression: '',
    })).toThrow(/aggregationExpression must be between 1 and 2048 characters, got 0/);
  });

  test('fails for a queryResultsToAlarm below 1', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryResultsToAlarm: 0,
    })).toThrow(/queryResultsToAlarm must be a positive integer/);
  });

  test('does not warn for a supported (SNS) action', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    const snsAction: IAlarmAction = {
      bind: () => ({ alarmActionArn: 'arn:aws:sns:us-east-1:123456789012:my-topic' }),
    };

    alarm.addAlarmAction(snsAction);

    Annotations.fromStack(stack).hasNoWarning('/Default/Alarm',
      Match.stringLikeRegexp('do not dispatch'));
  });

  test.each([
    ['OK', (alarm: LogAlarm, action: IAlarmAction) => alarm.addOkAction(action)],
    ['insufficient-data', (alarm: LogAlarm, action: IAlarmAction) => alarm.addInsufficientDataAction(action)],
  ])('warns for a Systems Manager OpsItem added as an %s action', (_state, add) => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    add(alarm, { bind: () => ({ alarmActionArn: 'arn:aws:ssm:us-east-1:123456789012:opsitem:3#CATEGORY=Availability' }) });

    Annotations.fromStack(stack).hasWarning('/Default/Alarm',
      Match.stringLikeRegexp('log alarms do not dispatch this action type'));
  });

  test('renders the actions added for each state into its array', () => {
    const action = (alarmActionArn: string): IAlarmAction => ({ bind: () => ({ alarmActionArn }) });
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    alarm.addAlarmAction(action('arn:aws:sns:us-east-1:123456789012:alarm-topic'));
    alarm.addOkAction(action('arn:aws:sns:us-east-1:123456789012:ok-topic'));
    alarm.addInsufficientDataAction(action('arn:aws:sns:us-east-1:123456789012:insufficient-topic'));

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      AlarmActions: ['arn:aws:sns:us-east-1:123456789012:alarm-topic'],
      OKActions: ['arn:aws:sns:us-east-1:123456789012:ok-topic'],
      InsufficientDataActions: ['arn:aws:sns:us-east-1:123456789012:insufficient-topic'],
    });
  });

  test('binds an action that reads the alarm arn', () => {
    const fn = new lambda.Function(stack, 'Function', {
      runtime: lambda.Runtime.NODEJS_LATEST,
      handler: 'index.handler',
      code: lambda.Code.fromInline('exports.handler = async () => {};'),
    });

    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    alarm.addAlarmAction(new LambdaAction(fn));

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      AlarmActions: [{ 'Fn::GetAtt': [Match.stringLikeRegexp('^Function'), 'Arn'] }],
    });
    template.hasResourceProperties('AWS::Lambda::Permission', {
      SourceArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Alarm'), 'Arn'] },
    });
  });

  test('renders action arns added after construction', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    alarm.addAlarmAction({ bind: () => ({ alarmActionArn: 'arn:aws:sns:us-east-1:123456789012:added-topic' }) });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      AlarmActions: ['arn:aws:sns:us-east-1:123456789012:added-topic'],
    });
  });

  test('does not fail synthesis for an action value that is not an ARN', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    expect(() => alarm.addAlarmAction({ bind: () => ({ alarmActionArn: 'not-an-arn' }) })).not.toThrow();
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', { AlarmActions: ['not-an-arn'] });
    Annotations.fromStack(stack).hasNoWarning('/Default/Alarm', Match.stringLikeRegexp('do not dispatch'));
  });

  test.each([
    'arn:aws:sns:us-east-1:123456789012:',
    'arn::sns:us-east-1:123456789012:my-topic',
    'arn:',
  ])('fails for a malformed action ARN of %s', (alarmActionArn) => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    expect(() => alarm.addAlarmAction({ bind: () => ({ alarmActionArn }) })).toThrow(/ARN/);
  });

  test('renders the arn for a log group imported by arn, without the trailing wildcard', () => {
    const props = baseProps();
    new LogAlarm(stack, 'Alarm', {
      ...props,
      logGroups: [LogGroup.fromLogGroupArn(stack, 'CrossAccount',
        'arn:aws:logs:us-east-1:999999999999:log-group:/aws/lambda/other:*')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        LogGroupIdentifiers: ['arn:aws:logs:us-east-1:999999999999:log-group:/aws/lambda/other'],
      }),
    });
  });

  test('renders the arn for a log group imported by name, keeping the stack account', () => {
    const props = baseProps();
    new LogAlarm(stack, 'Alarm', {
      ...props,
      logGroups: [LogGroup.fromLogGroupName(stack, 'ByName', '/aws/lambda/local')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        LogGroupIdentifiers: [{
          'Fn::Select': [0, {
            'Fn::Split': [':*', {
              'Fn::Join': ['', [
                'arn:', { Ref: 'AWS::Partition' }, ':logs:', { Ref: 'AWS::Region' }, ':',
                { Ref: 'AWS::AccountId' }, ':log-group:/aws/lambda/local:*',
              ]],
            }],
          }],
        }],
      }),
    });
  });

  test('renders the arn for a log group imported by a tokenized arn, keeping its account', () => {
    const props = baseProps();
    new LogAlarm(stack, 'Alarm', {
      ...props,
      logGroups: [LogGroup.fromLogGroupArn(stack, 'Imported', Fn.importValue('SharedLogGroupArn'))],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        LogGroupIdentifiers: [{
          'Fn::Select': [0, {
            'Fn::Split': [':*', { 'Fn::Join': ['', [{ 'Fn::ImportValue': 'SharedLogGroupArn' }, ':*']] }],
          }],
        }],
      }),
    });
  });

  test('omits logGroups when not provided (inline SOURCE query)', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        QueryString: 'fields @message | filter @message like /ERROR/',
        AggregationExpression: 'count(*)',
        LogGroupIdentifiers: Match.absent(),
      }),
    });
  });

  test('grants query permissions to a caller-supplied role, scoped to the log groups', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: ['logs:StartQuery', 'logs:GetQueryResults'],
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogGroup'), 'Arn'] },
          }),
        ]),
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^QueryRole') }],
    });
  });

  test('grants logs:DescribeLogGroups on * when the query selects its own log groups', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'logs:DescribeLogGroups', Resource: '*' }),
        ]),
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^QueryRole') }],
    });
  });

  test('does not grant logs:DescribeLogGroups when logGroups is given', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    const rendered = JSON.stringify(Object.values(Template.fromStack(stack).findResources('AWS::IAM::Policy')));
    expect(rendered).not.toContain('logs:DescribeLogGroups');
  });

  test('falls back to a region-wide log group scope when no log groups are given', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: ['logs:StartQuery', 'logs:GetQueryResults'],
            Resource: { 'Fn::Join': ['', Match.arrayWith([Match.stringLikeRegexp('log-group:\\*')])] },
          }),
        ]),
      }),
    });
  });

  test('applies tags to the scheduled query, independently of the alarm tags', () => {
    const props = baseProps();
    new LogAlarm(stack, 'Alarm', {
      ...props,
      tags: { owner: 'team-a' },
      scheduledQueryTags: { costCenter: '1234' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      Tags: [{ Key: 'owner', Value: 'team-a' }],
      ScheduledQueryConfiguration: Match.objectLike({
        Tags: [{ Key: 'costCenter', Value: '1234' }],
      }),
    });
  });

  test('omits scheduled query tags when not provided', () => {
    new LogAlarm(stack, 'Alarm', baseProps());

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({ Tags: Match.absent() }),
    });
  });

  test.each([
    ['tags', 51],
    ['scheduledQueryTags', 51],
  ])('fails when %s exceeds 50 entries', (propName, count) => {
    const tooMany = Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${i}`, 'v']));
    expect(() => new LogAlarm(stack, 'Alarm', { ...baseProps(), [propName]: tooMany }))
      .toThrow(new RegExp(`${propName} can contain at most 50 tags`));
  });

  test.each([0, 256])('fails for an alarmName of invalid length %d', (length) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      alarmName: 'a'.repeat(length),
    })).toThrow(/alarmName must be between 1 and 255 characters/);
  });

  test('renders alarmName as the alarm name', () => {
    new LogAlarm(stack, 'Alarm', { ...baseProps(), alarmName: 'my-log-alarm' });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      AlarmName: 'my-log-alarm',
    });
  });

  test.each([0, 51])('fails for a logGroups array of %d entries', (count) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      logGroups: Array.from({ length: count }, () => logGroup),
    })).toThrow(new RegExp(`logGroups must contain between 1 and 50 entries, got ${count}`));
  });

  test.each([
    ['minutes', Duration.minutes(Token.asNumber({ Ref: 'RateParam' }))],
    ['hours', Duration.hours(Token.asNumber({ Ref: 'RateParam' }))],
    ['seconds', Duration.seconds(Token.asNumber({ Ref: 'RateParam' }))],
  ])('fails for a tokenized rate given in %s', (_name, rate) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: rate,
      scheduleStartTimeOffset: Duration.minutes(5),
    })).toThrow(/scheduleRate must be known at synthesis time, got a token/);
  });

  test.each([
    ['hours', Duration.hours(Token.asNumber({ Ref: 'WarmUpParam' }))],
    ['seconds', Duration.seconds(Token.asNumber({ Ref: 'WarmUpParam' }))],
  ])('fails for a tokenized warmUpPeriod given in %s', (_name, warmUpPeriod) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      warmUp: { warmUpPeriod },
    })).toThrow(/warmUpPeriod must be given as Duration.minutes\(\) when its amount comes from a token/);
  });

  test('accepts a tokenized warmUpPeriod given in minutes', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      warmUp: { warmUpPeriod: Duration.minutes(Token.asNumber({ Ref: 'WarmUpParam' })) },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      WarmUpConfiguration: { WarmUpPeriodDurationInMinutes: { Ref: 'WarmUpParam' } },
    });
  });

  test.each([
    ['equal to scheduleStartTimeOffset', Duration.minutes(5)],
    ['greater than scheduleStartTimeOffset', Duration.minutes(10)],
  ])('fails when scheduleEndTimeOffset is %s', (_name, scheduleEndTimeOffset) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleStartTimeOffset: Duration.minutes(5),
      scheduleEndTimeOffset,
    })).toThrow(/scheduleStartTimeOffset must be greater than scheduleEndTimeOffset/);
  });

  test('fails when scheduleEndTimeOffset is not less than the scheduleRate it defaults the start offset to', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleEndTimeOffset: Duration.minutes(5),
    })).toThrow(/scheduleStartTimeOffset, which defaults to scheduleRate, must be greater than scheduleEndTimeOffset, got 300 and 300 seconds/);
  });

  test('scopes the region-wide fallback to the current account', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: ['logs:StartQuery', 'logs:GetQueryResults'],
            Resource: {
              'Fn::Join': ['', [
                'arn:', { Ref: 'AWS::Partition' }, ':logs:', { Ref: 'AWS::Region' }, ':',
                { Ref: 'AWS::AccountId' }, ':log-group:*',
              ]],
            },
          }),
        ]),
      }),
    });
  });

  test('fails when queryResultsToAlarm exceeds queryResultsToEvaluate', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryResultsToEvaluate: 2,
      queryResultsToAlarm: 3,
    })).toThrow(/queryResultsToAlarm must not exceed queryResultsToEvaluate/);
  });

  test.each([0, 1.5, 101])('fails for a queryResultsToEvaluate of %s', (queryResultsToEvaluate) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryResultsToEvaluate,
      queryResultsToAlarm: 1,
    })).toThrow(/queryResultsToEvaluate must be an integer between 1 and 100/);
  });

  test.each([0, 10001])('fails for a queryString of %d characters', (length) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryString: 'a'.repeat(length),
    })).toThrow(new RegExp(`queryString must be between 1 and 10000 characters, got ${length}`));
  });

  test('renders tokens for numeric and string properties unchanged', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryResultsToEvaluate: Token.asNumber({ Ref: 'EvaluateParam' }),
      queryResultsToAlarm: Token.asNumber({ Ref: 'AlarmParam' }),
      actionLogLines: { count: Token.asNumber({ Ref: 'LogLineCountParam' }) },
      alarmName: Token.asString({ Ref: 'AlarmNameParam' }),
      queryString: Token.asString({ Ref: 'QueryParam' }),
      aggregationExpression: Token.asString({ Ref: 'AggregationParam' }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      QueryResultsToEvaluate: { Ref: 'EvaluateParam' },
      QueryResultsToAlarm: { Ref: 'AlarmParam' },
      ActionLogLineCount: { Ref: 'LogLineCountParam' },
      AlarmName: { Ref: 'AlarmNameParam' },
      ScheduledQueryConfiguration: Match.objectLike({
        QueryString: { Ref: 'QueryParam' },
        AggregationExpression: { Ref: 'AggregationParam' },
      }),
    });
  });

  test('accepts token-based schedule offsets without validating', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleStartTimeOffset: Duration.seconds(Token.asNumber({ Ref: 'StartOffsetParam' })),
      scheduleEndTimeOffset: Duration.seconds(Token.asNumber({ Ref: 'EndOffsetParam' })),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        ScheduleConfiguration: {
          ScheduleExpression: 'rate(5 minutes)',
          StartTimeOffset: { Ref: 'StartOffsetParam' },
          EndTimeOffset: { Ref: 'EndOffsetParam' },
        },
      }),
    });
  });

  test.each([
    ['scheduleStartTimeOffset', { scheduleStartTimeOffset: Duration.minutes(Token.asNumber({ Ref: 'StartOffsetParam' })) }],
    ['scheduleEndTimeOffset', { scheduleEndTimeOffset: Duration.minutes(Token.asNumber({ Ref: 'EndOffsetParam' })) }],
  ])('fails for a tokenized %s not given in seconds', (name, offsets) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      ...offsets,
    })).toThrow(new RegExp(`${name} must be given as Duration.seconds\\(\\) when its amount comes from a token`));
  });

  test('fails for an anomaly-detection comparison operator', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      comparisonOperator: ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD,
    })).toThrow(/not supported by log alarms/);
  });

  test('auto-creates a log line role when actionLogLines is given without a role', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count: 10 },
    });

    const template = Template.fromStack(stack);
    // trusts cloudwatch.amazonaws.com with confused-deputy conditions scoped to the alarm ARN
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Action: 'sts:AssumeRole',
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':',
                  { Ref: 'AWS::AccountId' }, ':alarm:*',
                ]],
              },
            },
          },
        })],
      },
    });
    template.hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ActionLogLineCount: 10,
      ActionLogLineRoleArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^AlarmLogLineRole'), 'Arn'] },
    });
  });

  test('scopes the log line role trust policy to the alarm when alarmName is given', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      alarmName: 'my-log-alarm',
      actionLogLines: { count: 10 },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Condition: {
            StringEquals: {
              'aws:SourceAccount': { Ref: 'AWS::AccountId' },
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':',
                  { Ref: 'AWS::AccountId' }, ':alarm:my-log-alarm',
                ]],
              },
            },
          },
        })],
      },
    });
  });

  test('matches wildcard characters in a literal alarmName exactly in the log line role trust policy', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      alarmName: 'prod-*',
      actionLogLines: { count: 10 },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Condition: {
            StringEquals: {
              'aws:SourceAccount': { Ref: 'AWS::AccountId' },
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':',
                  { Ref: 'AWS::AccountId' }, ':alarm:prod-*',
                ]],
              },
            },
          },
        })],
      },
    });
  });

  test('creates the alarm after the policies of both roles', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count: 10 },
    });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::LogAlarm', {
      DependsOn: Match.arrayWith([
        Match.stringLikeRegexp('^AlarmLogLineRoleDefaultPolicy'),
        Match.stringLikeRegexp('^QueryRoleDefaultPolicy'),
      ]),
    });
  });

  test('matches any alarm in the log line role trust policy when alarmName is generated', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count: 10 },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Condition: Match.objectLike({
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':',
                  { Ref: 'AWS::AccountId' }, ':alarm:*',
                ]],
              },
            },
          }),
        })],
      },
    });
  });

  test('grants the log line role logs:GetQueryResults on the log groups', () => {
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count: 10 },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'logs:GetQueryResults', Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogGroup'), 'Arn'] } }),
        ]),
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^AlarmLogLineRole') }],
    });
  });

  test('grants the log line role logs:GetQueryResults on every log group in the region when the query selects its own log groups', () => {
    const { logGroups, ...props } = baseProps();
    void logGroups;
    new LogAlarm(stack, 'Alarm', { ...props, actionLogLines: { count: 10 } });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'logs:GetQueryResults',
            Resource: {
              'Fn::Join': ['', [
                'arn:', { Ref: 'AWS::Partition' }, ':logs:', { Ref: 'AWS::Region' }, ':',
                { Ref: 'AWS::AccountId' }, ':log-group:*',
              ]],
            },
          }),
        ]),
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^AlarmLogLineRole') }],
    });
  });

  test('uses a caller-supplied log line role and grants it read permission', () => {
    const logLineRole = new Role(stack, 'LogLineRole', {
      assumedBy: new ServicePrincipal('cloudwatch.amazonaws.com'),
    });
    new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count: 5, role: logLineRole },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ActionLogLineCount: 5,
      ActionLogLineRoleArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogLineRole'), 'Arn'] },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'logs:GetQueryResults', Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogGroup'), 'Arn'] } }),
        ]),
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^LogLineRole') }],
    });
    template.resourceCountIs('AWS::IAM::Role', 2);
  });

  test('fromLogAlarmArn derives the alarm name', () => {
    const imported = LogAlarm.fromLogAlarmArn(stack, 'Imported',
      'arn:aws:cloudwatch:us-east-1:123456789012:alarm:my-log-alarm');

    expect(stack.resolve(imported.alarmName)).toEqual('my-log-alarm');
    expect(stack.resolve(imported.alarmArn)).toEqual('arn:aws:cloudwatch:us-east-1:123456789012:alarm:my-log-alarm');
    expect(stack.resolve(imported.logAlarmRef)).toEqual({
      alarmName: 'my-log-alarm',
      logAlarmArn: 'arn:aws:cloudwatch:us-east-1:123456789012:alarm:my-log-alarm',
    });
  });

  test('exposes a log alarm reference to the alarm resource', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());

    expect(stack.resolve(alarm.logAlarmRef)).toEqual({
      alarmName: { Ref: expect.stringMatching(/^Alarm/) },
      logAlarmArn: { 'Fn::GetAtt': [expect.stringMatching(/^Alarm/), 'Arn'] },
    });
  });

  test('fromLogAlarmName formats an alarm arn and derives the name back', () => {
    const imported = LogAlarm.fromLogAlarmName(stack, 'Imported', 'my-log-alarm');

    expect(stack.resolve(imported.alarmName)).toEqual('my-log-alarm');
    expect(stack.resolve(imported.alarmArn)).toEqual({
      'Fn::Join': ['', [
        'arn:',
        { Ref: 'AWS::Partition' },
        ':cloudwatch:',
        { Ref: 'AWS::Region' },
        ':',
        { Ref: 'AWS::AccountId' },
        ':alarm:my-log-alarm',
      ]],
    });
  });

  test('grants query permissions to the auto-created scheduled query role and renders its arn', () => {
    const { scheduledQueryRole, ...props } = baseProps();
    void scheduledQueryRole;
    new LogAlarm(stack, 'Alarm', props);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: [Match.objectLike({
          Action: ['logs:StartQuery', 'logs:GetQueryResults'],
          Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('^LogGroup'), 'Arn'] },
        })],
      }),
      Roles: [{ Ref: Match.stringLikeRegexp('^AlarmScheduledQueryRole') }],
    });
    template.hasResourceProperties('AWS::CloudWatch::LogAlarm', {
      ScheduledQueryConfiguration: Match.objectLike({
        ScheduledQueryRoleARN: { 'Fn::GetAtt': [Match.stringLikeRegexp('^AlarmScheduledQueryRole'), 'Arn'] },
      }),
    });
  });

  test('auto-creates a scheduled query role when none is provided', () => {
    const { scheduledQueryRole, ...props } = baseProps();
    void scheduledQueryRole;
    new LogAlarm(stack, 'Alarm', props);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Action: 'sts:AssumeRole',
          Principal: { Service: 'logs.amazonaws.com' },
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':logs:', { Ref: 'AWS::Region' }, ':',
                  { Ref: 'AWS::AccountId' }, ':scheduled-query:*',
                ]],
              },
            },
          },
        })],
      },
    });
  });

  test.each([0, 51, 1.5])('fails for an actionLogLines count of %s', (count) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      actionLogLines: { count },
    })).toThrow(/actionLogLines.count must be an integer between 1 and 50/);
  });

  test.each([
    ['alarmActions', (alarm: LogAlarm, actions: IAlarmAction[]) => alarm.addAlarmAction(...actions)],
    ['okActions', (alarm: LogAlarm, actions: IAlarmAction[]) => alarm.addOkAction(...actions)],
    ['insufficientDataActions', (alarm: LogAlarm, actions: IAlarmAction[]) => alarm.addInsufficientDataAction(...actions)],
  ])('fails when %s gets more than 5 actions in one call', (propName, add) => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    const actions = Array.from({ length: 6 }, (_, i): IAlarmAction => ({
      bind: () => ({ alarmActionArn: `arn:aws:sns:us-east-1:123456789012:topic-${i}` }),
    }));

    expect(() => add(alarm, actions)).toThrow(new RegExp(`${propName} can contain at most 5 actions, got 6`));
  });

  test('fails when adding an action beyond 5 for a state', () => {
    const alarm = new LogAlarm(stack, 'Alarm', baseProps());
    const action = (i: number): IAlarmAction => ({ bind: () => ({ alarmActionArn: `arn:aws:sns:us-east-1:123456789012:topic-${i}` }) });
    alarm.addAlarmAction(...[0, 1, 2, 3, 4].map(action));

    expect(() => alarm.addAlarmAction(action(5))).toThrow(/alarmActions can contain at most 5 actions, got 6/);
  });

  test.each([
    [Duration.seconds(0), 0],
    [Duration.days(31), 2678400],
    [Duration.millis(1500), 1.5],
  ])('fails for a scheduleStartTimeOffset of %s', (scheduleStartTimeOffset, seconds) => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleStartTimeOffset,
    })).toThrow(new RegExp(`scheduleStartTimeOffset must be a whole number of seconds between 1 and 2592000 \\(30 days\\), got ${seconds} seconds`));
  });

  test('fails when the scheduleRate that scheduleStartTimeOffset defaults to exceeds 30 days', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.days(31),
    })).toThrow(/scheduleStartTimeOffset, which defaults to scheduleRate, must be a whole number of seconds between 1 and 2592000/);
  });

  test('fails when scheduleEndTimeOffset is not a whole number of seconds', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleEndTimeOffset: Duration.millis(500),
    })).toThrow(/scheduleEndTimeOffset must be a whole number of seconds between 0 and 2592000 \(30 days\), got 0.5 seconds/);
  });

  test('fails when scheduleEndTimeOffset exceeds 30 days', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleEndTimeOffset: Duration.days(31),
    })).toThrow(/scheduleEndTimeOffset must be a whole number of seconds between 0 and 2592000/);
  });

  test('fails when aggregationExpression exceeds 2048 characters', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      aggregationExpression: 'x'.repeat(2049),
    })).toThrow(/aggregationExpression must be between 1 and 2048 characters/);
  });

  test('fails for a non-integer queryResultsToAlarm', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      queryResultsToAlarm: 1.5,
    })).toThrow(/queryResultsToAlarm must be a positive integer/);
  });

  test('fails for a sub-minute schedule rate', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.seconds(30),
    })).toThrow(/scheduleRate must be a whole number of minutes/);
  });

  test('fails for a schedule rate with a fractional number of seconds', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.millis(90500),
      scheduleStartTimeOffset: Duration.minutes(5),
    })).toThrow(/scheduleRate must be a whole number of minutes and at least 1 minute, got 90.5 seconds/);
  });

  test('fails for a non-whole-minute schedule rate', () => {
    expect(() => new LogAlarm(stack, 'Alarm', {
      ...baseProps(),
      scheduleRate: Duration.seconds(90),
    })).toThrow(/scheduleRate must be a whole number of minutes/);
  });
});
