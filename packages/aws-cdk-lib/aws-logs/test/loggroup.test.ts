import type { Construct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import { Bucket } from '../../aws-s3';
import { App, CfnParameter, Fn, PhysicalName, RemovalPolicy, Stack } from '../../core';
import * as cxapi from '../../cx-api';
import type { ILogGroup, ILogSubscriptionDestination } from '../lib';
import { LogGroupGrants, LogGroup, RetentionDays, LogGroupClass, DataProtectionPolicy, DataIdentifier, CustomDataIdentifier, FilterPattern, FieldIndexPolicy, ParserProcessor, ParserProcessorType, JsonMutatorType, JsonMutatorProcessor, CfnLogGroup } from '../lib';

const READ_ACTIONS = ['logs:FilterLogEvents', 'logs:GetLogEvents', 'logs:GetLogGroupFields', 'logs:DescribeLogGroups', 'logs:DescribeLogStreams'];

describe('log group', () => {
  test('set kms key when provided', () => {
    // GIVEN
    const stack = new Stack();
    const encryptionKey = new kms.Key(stack, 'Key');

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      encryptionKey,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      KmsKeyId: { 'Fn::GetAtt': ['Key961B73FD', 'Arn'] },
    });
  });

  test('fixed retention', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      retention: RetentionDays.ONE_WEEK,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      RetentionInDays: 7,
    });
  });

  test('default retention', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      RetentionInDays: 731,
    });
  });

  test('infinite retention/dont delete log group by default', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      retention: RetentionDays.INFINITE,
    });

    // THEN
    Template.fromStack(stack).templateMatches({
      Resources: {
        LogGroupF5B46931: {
          Type: 'AWS::Logs::LogGroup',
          DeletionPolicy: 'Retain',
          UpdateReplacePolicy: 'Retain',
        },
      },
    });
  });

  test('infinite retention via legacy method', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      // Don't know why TypeScript doesn't complain about passing Infinity to
      // something where an enum is expected, but better keep this behavior for
      // existing clients.
      retention: Infinity,
    });

    // THEN
    Template.fromStack(stack).templateMatches({
      Resources: {
        LogGroupF5B46931: {
          Type: 'AWS::Logs::LogGroup',
          DeletionPolicy: 'Retain',
          UpdateReplacePolicy: 'Retain',
        },
      },
    });
  });

  test('unresolved retention', () => {
    // GIVEN
    const stack = new Stack();

    const parameter = new CfnParameter(stack, 'RetentionInDays', { default: 30, type: 'Number' });

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      retention: parameter.valueAsNumber,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      RetentionInDays: {
        Ref: 'RetentionInDays',
      },
    });
  });

  test('with INFREQUENT_ACCESS log group class', () => {
    // GIVEN
    const app = new App();
    const stack = new Stack(app, 'TestStack');

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      logGroupClass: LogGroupClass.INFREQUENT_ACCESS,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupClass: LogGroupClass.INFREQUENT_ACCESS,
    });
  });

  test('with STANDARD log group class', () => {
    // GIVEN
    const app = new App();
    const stack = new Stack(app, 'TestStack');

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      logGroupClass: LogGroupClass.STANDARD,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupClass: LogGroupClass.STANDARD,
    });
  });

  describe('DELIVERY log group class', () => {
    test('sets the class and does not apply the default retention', () => {
      // GIVEN
      const stack = new Stack();

      // WHEN
      new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupClass: 'DELIVERY',
        RetentionInDays: Match.absent(),
      });
    });

    test('fails when RetentionDays.INFINITE is set together with DELIVERY', () => {
      // GIVEN
      const stack = new Stack();

      // THEN - retention is not supported for DELIVERY, including INFINITE
      expect(() => new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        retention: RetentionDays.INFINITE,
      })).toThrow(/retention is not supported for a log group with logGroupClass DELIVERY/);
    });

    test('allows an encryption key (KMS is supported for DELIVERY)', () => {
      // GIVEN
      const stack = new Stack();
      const key = new kms.Key(stack, 'Key');

      // WHEN
      new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        encryptionKey: key,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupClass: 'DELIVERY',
        KmsKeyId: stack.resolve(key.keyArn),
        RetentionInDays: Match.absent(),
      });
    });

    test('allows deletion protection (supported for DELIVERY)', () => {
      // GIVEN
      const stack = new Stack();

      // WHEN
      new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        deletionProtectionEnabled: true,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupClass: 'DELIVERY',
        DeletionProtectionEnabled: true,
      });
    });

    test('fails when retention is set together with DELIVERY', () => {
      // GIVEN
      const stack = new Stack();

      // THEN
      expect(() => new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        retention: RetentionDays.ONE_WEEK,
      })).toThrow(/retention is not supported for a log group with logGroupClass DELIVERY/);
    });

    test('fails when dataProtectionPolicy is set together with DELIVERY', () => {
      // GIVEN
      const stack = new Stack();
      const dataProtectionPolicy = new DataProtectionPolicy({
        name: 'test-policy-name',
        description: 'test description',
        identifiers: [DataIdentifier.EMAILADDRESS],
      });

      // THEN
      expect(() => new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        dataProtectionPolicy,
      })).toThrow(/dataProtectionPolicy is not supported for a log group with logGroupClass DELIVERY/);
    });

    test('fails when fieldIndexPolicies is set together with DELIVERY', () => {
      // GIVEN
      const stack = new Stack();
      const fieldIndexPolicy = new FieldIndexPolicy({
        fields: ['RequestId'],
      });

      // THEN
      expect(() => new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.DELIVERY,
        fieldIndexPolicies: [fieldIndexPolicy],
      })).toThrow(/fieldIndexPolicies is not supported for a log group with logGroupClass DELIVERY/);
    });

    test('STANDARD class still applies the default retention (backwards compatible)', () => {
      // GIVEN
      const stack = new Stack();

      // WHEN
      new LogGroup(stack, 'LogGroup', {
        logGroupClass: LogGroupClass.STANDARD,
      });

      // THEN - the default TWO_YEARS (731 days) retention is unchanged for non-DELIVERY classes
      Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupClass: 'STANDARD',
        RetentionInDays: 731,
      });
    });
  });

  // when LogGroupClass is not specified, leave it to CFN and/or backend to default to STANDARD
  test('with default log group class', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup');

    // THEN
    Template.fromStack(stack).resourcePropertiesCountIs('AWS::Logs::LogGroup', {
      LogGroupClass: LogGroupClass.STANDARD,
    }, 0);

    Template.fromStack(stack).resourcePropertiesCountIs('AWS::Logs::LogGroup', {
      LogGroupClass: LogGroupClass.INFREQUENT_ACCESS,
    }, 0);
  });

  test('will delete log group if asked to', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new LogGroup(stack, 'LogGroup', {
      retention: Infinity,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // THEN
    Template.fromStack(stack).templateMatches({
      Resources: {
        LogGroupF5B46931: {
          Type: 'AWS::Logs::LogGroup',
          DeletionPolicy: 'Delete',
          UpdateReplacePolicy: 'Delete',
        },
      },
    });
  });

  test('import from ARN, same region', () => {
    // GIVEN
    const stack2 = new Stack();

    // WHEN
    const imported = LogGroup.fromLogGroupArn(stack2, 'lg', 'arn:aws:logs:us-east-1:123456789012:log-group:my-log-group');
    imported.addStream('MakeMeAStream');

    // THEN
    expect(imported.logGroupName).toEqual('my-log-group');
    expect(imported.logGroupArn).toEqual('arn:aws:logs:us-east-1:123456789012:log-group:my-log-group:*');
    Template.fromStack(stack2).hasResourceProperties('AWS::Logs::LogStream', {
      LogGroupName: 'my-log-group',
    });
  });

  test('import from ARN, different region', () => {
    // GIVEN
    const stack = new Stack();
    const importRegion = 'asgard-1';

    // WHEN
    const imported = LogGroup.fromLogGroupArn(stack, 'lg',
      `arn:aws:logs:${importRegion}:123456789012:log-group:my-log-group`);
    imported.addStream('MakeMeAStream');

    // THEN
    expect(imported.logGroupName).toEqual('my-log-group');
    expect(imported.logGroupArn).toEqual(`arn:aws:logs:${importRegion}:123456789012:log-group:my-log-group:*`);
    expect(imported.env.region).not.toEqual(stack.region);
    expect(imported.env.region).toEqual(importRegion);

    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogStream', {
      LogGroupName: 'my-log-group',
    });
    Template.fromStack(stack).resourceCountIs('AWS::Logs::LogGroup', 0);
  });

  test('import from name', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    const imported = LogGroup.fromLogGroupName(stack, 'lg', 'my-log-group');
    imported.addStream('MakeMeAStream');

    // THEN
    expect(imported.logGroupName).toEqual('my-log-group');
    expect(imported.logGroupArn).toMatch(/^arn:.+:logs:.+:.+:log-group:my-log-group:\*$/);

    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogStream', {
      LogGroupName: 'my-log-group',
    });
  });

  describe('loggroups imported by name have stream wildcard appended to grant ARN', () => void dataDrivenTests([
    // Regardless of whether the user put :* there already because of this bug, we
    // don't want to append it twice.
    '',
    ':*',
  ], (suffix: string) => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'Role');
    const imported = LogGroup.fromLogGroupName(stack, 'lg', `my-log-group${suffix}`);

    // WHEN
    imported.grantWrite(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': ['', [
                'arn:',
                { Ref: 'AWS::Partition' },
                ':logs:',
                { Ref: 'AWS::Region' },
                ':',
                { Ref: 'AWS::AccountId' },
                ':log-group:my-log-group:*',
              ]],
            },
          },
        ],
      },
    });

    expect(imported.logGroupName).toEqual('my-log-group');
  }));

  describe('loggroups imported by ARN have stream wildcard appended to grant ARN', () => void dataDrivenTests([
    // Regardless of whether the user put :* there already because of this bug, we
    // don't want to append it twice.
    '',
    ':*',
  ], (suffix: string) => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'Role');
    const imported = LogGroup.fromLogGroupArn(stack, 'lg', `arn:aws:logs:us-west-1:123456789012:log-group:my-log-group${suffix}`);

    // WHEN
    imported.grantWrite(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Effect: 'Allow',
            Resource: 'arn:aws:logs:us-west-1:123456789012:log-group:my-log-group:*',
          },
        ],
      },
    });

    expect(imported.logGroupName).toEqual('my-log-group');
  }));

  test('extractMetric', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    const metric = lg.extractMetric('$.myField', 'MyService', 'Field');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ $.myField = "*" }',
      LogGroupName: { Ref: 'LogGroupF5B46931' },
      MetricTransformations: [
        {
          MetricName: 'Field',
          MetricNamespace: 'MyService',
          MetricValue: '$.myField',
        },
      ],
    });

    expect(metric.namespace).toEqual('MyService');
    expect(metric.metricName).toEqual('Field');
  });

  test('extractMetric allows passing in namespaces with "/"', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    const metric = lg.extractMetric('$.myField', 'MyNamespace/MyService', 'Field');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ $.myField = "*" }',
      MetricTransformations: [
        {
          MetricName: 'Field',
          MetricNamespace: 'MyNamespace/MyService',
          MetricValue: '$.myField',
        },
      ],
    });

    expect(metric.namespace).toEqual('MyNamespace/MyService');
    expect(metric.metricName).toEqual('Field');
  });

  test('grant write', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    lg.grantWrite(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Effect: 'Allow',
            Resource: { 'Fn::GetAtt': ['LogGroupF5B46931', 'Arn'] },
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('grant read', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    lg.grantRead(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              {
                'Fn::Join': ['', [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':logs:',
                  { Ref: 'AWS::Region' },
                  ':',
                  { Ref: 'AWS::AccountId' },
                  ':log-group:',
                  { Ref: 'LogGroupF5B46931' },
                ]],
              },
              { 'Fn::GetAtt': ['LogGroupF5B46931', 'Arn'] },
            ],
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  describe('grants from a stack in a different environment include the log stream wildcard', () => {
    test.each([
      ['different account', { account: '222222222222', region: 'us-east-1' }],
      ['different region', { account: '111111111111', region: 'eu-west-1' }],
    ])('%s', (_name, consumerEnv) => {
      // GIVEN
      const app = new App();
      const logStack = new Stack(app, 'LogStack', { env: { account: '111111111111', region: 'us-east-1' } });
      const lg = new LogGroup(logStack, 'LogGroup', { logGroupName: 'my-log-group' });
      const roleStack = new Stack(app, 'RoleStack', { env: consumerEnv });
      const role = new iam.Role(roleStack, 'Role', { assumedBy: new iam.AccountRootPrincipal() });

      // WHEN
      lg.grantWrite(role);
      lg.grantRead(role);

      // THEN
      Template.fromStack(roleStack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              Effect: 'Allow',
              Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':logs:us-east-1:111111111111:log-group:my-log-group:*']] },
            },
            {
              Action: READ_ACTIONS,
              Effect: 'Allow',
              Resource: [
                { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':logs:us-east-1:111111111111:log-group:my-log-group']] },
                { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':logs:us-east-1:111111111111:log-group:my-log-group:*']] },
              ],
            },
          ],
        },
      });
    });

    test('with a generated physical name', () => {
      // GIVEN
      const app = new App();
      const logStack = new Stack(app, 'LogStack', { env: { account: '111111111111', region: 'us-east-1' } });
      const lg = new LogGroup(logStack, 'LogGroup', { logGroupName: PhysicalName.GENERATE_IF_NEEDED });
      const roleStack = new Stack(app, 'RoleStack', { env: { account: '222222222222', region: 'us-east-1' } });
      const role = new iam.Role(roleStack, 'Role', { assumedBy: new iam.AccountRootPrincipal() });

      // WHEN
      lg.grantWrite(role);

      // THEN
      const physicalName = Template.fromStack(logStack).findResources('AWS::Logs::LogGroup').LogGroupF5B46931.Properties.LogGroupName;
      Template.fromStack(roleStack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              Effect: 'Allow',
              Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:logs:us-east-1:111111111111:log-group:${physicalName}:*`]] },
            },
          ],
        },
      });
    });
  });

  test('grants.read uses both the log group ARN and the log stream ARN', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    lg.grants.read(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              Match.objectLike({ 'Fn::Join': Match.anyValue() }),
              { 'Fn::GetAtt': ['LogGroupF5B46931', 'Arn'] },
            ],
          },
        ],
      },
    });
  });

  test('grants.read for an L1 log group uses both the log group ARN and the log stream ARN', () => {
    // GIVEN
    const stack = new Stack();
    const cfnLogGroup = new CfnLogGroup(stack, 'CfnLogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    LogGroupGrants.fromLogGroup(cfnLogGroup).read(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              {
                'Fn::Join': ['', [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':logs:',
                  { Ref: 'AWS::Region' },
                  ':',
                  { Ref: 'AWS::AccountId' },
                  ':log-group:',
                  { Ref: 'CfnLogGroup' },
                ]],
              },
              { 'Fn::GetAtt': ['CfnLogGroup', 'Arn'] },
            ],
          },
        ],
      },
    });
  });

  test('grants.actions uses both the log group ARN and the log stream ARN by default', () => {
    // GIVEN
    const stack = new Stack();
    const cfnLogGroup = new CfnLogGroup(stack, 'CfnLogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    LogGroupGrants.fromLogGroup(cfnLogGroup).actions(user, ['logs:PutRetentionPolicy']);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'logs:PutRetentionPolicy',
            Effect: 'Allow',
            Resource: [
              Match.objectLike({ 'Fn::Join': Match.anyValue() }),
              { 'Fn::GetAtt': ['CfnLogGroup', 'Arn'] },
            ],
          },
        ],
      },
    });
  });

  test('grants.actions uses the given resource ARNs when provided', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    lg.grants.actions(user, ['logs:PutRetentionPolicy'], { resourceArns: ['arn:aws:logs:*:*:log-group:custom'] });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'logs:PutRetentionPolicy',
            Effect: 'Allow',
            Resource: 'arn:aws:logs:*:*:log-group:custom',
          },
        ],
      },
    });
  });

  test('grantRead on log group imported from a token ARN rebuilds the log group ARN', () => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'User');
    const imported = LogGroup.fromLogGroupArn(stack, 'lg', Fn.importValue('LogGroupArn'));

    // WHEN
    imported.grantRead(user);

    // THEN
    const arnPart = (index: number) => ({ 'Fn::Select': [index, { 'Fn::Split': [':', { 'Fn::ImportValue': 'LogGroupArn' }] }] });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              {
                'Fn::Join': ['', [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':logs:',
                  arnPart(3),
                  ':',
                  arnPart(4),
                  ':log-group:',
                  arnPart(6),
                ]],
              },
              { 'Fn::Join': ['', [{ 'Fn::ImportValue': 'LogGroupArn' }, ':*']] },
            ],
          },
        ],
      },
    });
  });

  test('grants.write only uses the log stream ARN', () => {
    // GIVEN
    const stack = new Stack();
    const cfnLogGroup = new CfnLogGroup(stack, 'CfnLogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    LogGroupGrants.fromLogGroup(cfnLogGroup).write(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Effect: 'Allow',
            Resource: { 'Fn::GetAtt': ['CfnLogGroup', 'Arn'] },
          },
        ],
      },
    });
  });

  test('grantRead on log group imported by name uses both ARN forms', () => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'User');
    const imported = LogGroup.fromLogGroupName(stack, 'lg', 'my-log-group');

    // WHEN
    imported.grantRead(user);

    // THEN
    const arnPrefix = [
      'arn:',
      { Ref: 'AWS::Partition' },
      ':logs:',
      { Ref: 'AWS::Region' },
      ':',
      { Ref: 'AWS::AccountId' },
    ];
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              { 'Fn::Join': ['', [...arnPrefix, ':log-group:my-log-group']] },
              { 'Fn::Join': ['', [...arnPrefix, ':log-group:my-log-group:*']] },
            ],
          },
        ],
      },
    });
  });

  describe('grantRead on log group imported by ARN uses both ARN forms', () => void dataDrivenTests([
    '',
    ':*',
  ], (suffix: string) => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'User');
    const imported = LogGroup.fromLogGroupArn(stack, 'lg', `arn:aws:logs:us-west-1:123456789012:log-group:my-log-group${suffix}`);

    // WHEN
    imported.grantRead(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: READ_ACTIONS,
            Effect: 'Allow',
            Resource: [
              'arn:aws:logs:us-west-1:123456789012:log-group:my-log-group',
              'arn:aws:logs:us-west-1:123456789012:log-group:my-log-group:*',
            ],
          },
        ],
      },
    });
  }));

  test('grantRead to service principal puts both ARN forms in the resource policy', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    lg.grantRead(new iam.ServicePrincipal('es.amazonaws.com'));

    // THEN
    const policies = Template.fromStack(stack).findResources('AWS::Logs::ResourcePolicy');
    const document = JSON.stringify(Object.values(policies)[0].Properties.PolicyDocument);
    expect(document).toContain('log-group:');
    expect(document).toContain('"Fn::GetAtt":["LogGroupF5B46931","Arn"]');
    expect(document).toContain('{"Ref":"LogGroupF5B46931"}');
  });

  test('grant uses both the log group ARN and the log stream ARN', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const user = new iam.User(stack, 'User');

    // WHEN
    lg.grant(user, 'logs:CreateLogStream', 'logs:PutLogEvents');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Effect: 'Allow',
            Resource: [
              {
                'Fn::Join': ['', [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':logs:',
                  { Ref: 'AWS::Region' },
                  ':',
                  { Ref: 'AWS::AccountId' },
                  ':log-group:',
                  { Ref: 'LogGroupF5B46931' },
                ]],
              },
              { 'Fn::GetAtt': ['LogGroupF5B46931', 'Arn'] },
            ],
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('grant on log group imported by name uses both ARN forms', () => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'User');
    const imported = LogGroup.fromLogGroupName(stack, 'lg', 'my-log-group');

    // WHEN
    imported.grant(user, 'logs:PutLogEvents');

    // THEN
    const arnPrefix = [
      'arn:',
      { Ref: 'AWS::Partition' },
      ':logs:',
      { Ref: 'AWS::Region' },
      ':',
      { Ref: 'AWS::AccountId' },
    ];
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'logs:PutLogEvents',
            Effect: 'Allow',
            Resource: [
              { 'Fn::Join': ['', [...arnPrefix, ':log-group:my-log-group']] },
              { 'Fn::Join': ['', [...arnPrefix, ':log-group:my-log-group:*']] },
            ],
          },
        ],
      },
    });
  });

  describe('grant on log group imported by ARN uses both ARN forms', () => void dataDrivenTests([
    '',
    ':*',
  ], (suffix: string) => {
    // GIVEN
    const stack = new Stack();
    const user = new iam.User(stack, 'User');
    const imported = LogGroup.fromLogGroupArn(stack, 'lg', `arn:aws:logs:us-west-1:123456789012:log-group:my-log-group${suffix}`);

    // WHEN
    imported.grant(user, 'logs:PutLogEvents');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'logs:PutLogEvents',
            Effect: 'Allow',
            Resource: [
              'arn:aws:logs:us-west-1:123456789012:log-group:my-log-group',
              'arn:aws:logs:us-west-1:123456789012:log-group:my-log-group:*',
            ],
          },
        ],
      },
    });
  }));

  test('grant to service principal', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');
    const sp = new iam.ServicePrincipal('es.amazonaws.com');

    // WHEN
    lg.grantWrite(sp);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::ResourcePolicy', {
      PolicyDocument: {
        'Fn::Join': [
          '',
          [
            '{"Statement":[{"Action":["logs:CreateLogStream","logs:PutLogEvents"],"Effect":"Allow","Principal":{"Service":"es.amazonaws.com"},"Resource":"',
            {
              'Fn::GetAtt': [
                'LogGroupF5B46931',
                'Arn',
              ],
            },
            '"}],"Version":"2012-10-17"}',
          ],
        ],
      },
      PolicyName: 'LogGroupPolicy643B329C',
    });
  });

  test('grant write to service principal for CfnLogGroup', () => {
    // GIVEN
    const stack = new Stack();
    const cfnLogGroup = new CfnLogGroup(stack, 'CfnLogGroup');
    const sp = new iam.ServicePrincipal('lambda.amazonaws.com');

    // WHEN
    LogGroupGrants.fromLogGroup(cfnLogGroup).write(sp);

    // THEN
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Logs::ResourcePolicy', {
      PolicyDocument: {
        'Fn::Join': [
          '',
          [
            '{"Statement":[{"Action":["logs:CreateLogStream","logs:PutLogEvents"],"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Resource":"',
            {
              'Fn::GetAtt': [
                'CfnLogGroup',
                'Arn',
              ],
            },
            '"}],"Version":"2012-10-17"}',
          ],
        ],
      },
    });
  });

  test('when added to log groups, IAM users are converted into account IDs in the resource policy', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    lg.addToResourcePolicy(new iam.PolicyStatement({
      resources: ['*'],
      actions: ['logs:PutLogEvents'],
      principals: [new iam.ArnPrincipal('arn:aws:iam::123456789012:user/user-name')],
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::ResourcePolicy', {
      PolicyDocument: '{"Statement":[{"Action":"logs:PutLogEvents","Effect":"Allow","Principal":{"AWS":"123456789012"},"Resource":"*"}],"Version":"2012-10-17"}',
      PolicyName: 'LogGroupPolicy643B329C',
    });
  });

  test('log groups accept the AnyPrincipal policy', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    lg.addToResourcePolicy(new iam.PolicyStatement({
      resources: ['*'],
      actions: ['logs:PutLogEvents'],
      principals: [new iam.AnyPrincipal()],
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::ResourcePolicy', {
      PolicyDocument: JSON.stringify({
        Statement: [{
          Action: 'logs:PutLogEvents',
          Effect: 'Allow',
          Principal: { AWS: '*' },
          Resource: '*',
        }],
        Version: '2012-10-17',
      }),
    });
  });

  test('imported values are treated as if they are ARNs and converted to account IDs via CFN pseudo parameters', () => {
    // GIVEN
    const stack = new Stack();
    const lg = new LogGroup(stack, 'LogGroup');

    // WHEN
    lg.addToResourcePolicy(new iam.PolicyStatement({
      resources: ['*'],
      actions: ['logs:PutLogEvents'],
      principals: [iam.Role.fromRoleArn(stack, 'Role', Fn.importValue('SomeRole'))],
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::ResourcePolicy', {
      PolicyDocument: {
        'Fn::Join': [
          '',
          [
            '{\"Statement\":[{\"Action\":\"logs:PutLogEvents\",\"Effect\":\"Allow\",\"Principal\":{\"AWS\":\"',
            {
              'Fn::Select': [
                4,
                { 'Fn::Split': [':', { 'Fn::ImportValue': 'SomeRole' }] },
              ],
            },
            '\"},\"Resource\":\"*\"}],\"Version\":\"2012-10-17\"}',
          ],
        ],
      },
    });
  });

  test('correctly returns physical name of the log group', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    const logGroup = new LogGroup(stack, 'LogGroup', {
      logGroupName: 'my-log-group',
    });

    // THEN
    expect(logGroup.logGroupPhysicalName()).toEqual('my-log-group');
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: 'my-log-group',
    });
  });

  test('set data protection policy with custom name and description and no audit destinations', () => {
    // GIVEN
    const stack = new Stack();

    const dataProtectionPolicy = new DataProtectionPolicy({
      name: 'test-policy-name',
      description: 'test description',
      identifiers: [DataIdentifier.EMAILADDRESS],
    });

    // WHEN
    const logGroupName = 'test-log-group';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      dataProtectionPolicy: dataProtectionPolicy,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      DataProtectionPolicy: {
        Name: 'test-policy-name',
        Description: 'test description',
        Version: '2021-06-01',
        Statement: [
          {
            Sid: 'audit-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Audit: {
                FindingsDestination: {},
              },
            },
          },
          {
            Sid: 'redact-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Deidentify: {
                MaskConfig: {},
              },
            },
          },
        ],
      },
    });
  });

  test('set data protection policy string-based data identifier', () => {
    // GIVEN
    const stack = new Stack();

    const dataProtectionPolicy = new DataProtectionPolicy({
      name: 'test-policy-name',
      description: 'test description',
      identifiers: [new DataIdentifier('NewIdentifier')],
    });

    // WHEN
    const logGroupName = 'test-log-group';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      dataProtectionPolicy: dataProtectionPolicy,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      DataProtectionPolicy: {
        Name: 'test-policy-name',
        Description: 'test description',
        Version: '2021-06-01',
        Statement: [
          {
            Sid: 'audit-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/NewIdentifier',
                  ],
                ],
              },
            ],
            Operation: {
              Audit: {
                FindingsDestination: {},
              },
            },
          },
          {
            Sid: 'redact-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/NewIdentifier',
                  ],
                ],
              },
            ],
            Operation: {
              Deidentify: {
                MaskConfig: {},
              },
            },
          },
        ],
      },
    });
  });

  test('set data protection policy with audit destinations', () => {
    // GIVEN
    const stack = new Stack();

    const auditLogGroup = new LogGroup(stack, 'LogGroupAudit', { logGroupName: 'audit-log-group' });
    const auditS3Bucket = new Bucket(stack, 'BucketAudit', { bucketName: 'audit-bucket' });
    const auditDeliveryStreamName = 'delivery-stream-name';

    const dataProtectionPolicy = new DataProtectionPolicy({
      identifiers: [DataIdentifier.EMAILADDRESS],
      logGroupAuditDestination: auditLogGroup,
      s3BucketAuditDestination: auditS3Bucket,
      deliveryStreamNameAuditDestination: auditDeliveryStreamName,
    });

    // WHEN
    const logGroupName = 'test-log-group';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      dataProtectionPolicy: dataProtectionPolicy,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      DataProtectionPolicy: {
        Name: 'data-protection-policy-cdk',
        Description: 'cdk generated data protection policy',
        Version: '2021-06-01',
        Statement: [
          {
            Sid: 'audit-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Audit: {
                FindingsDestination: {
                  CloudWatchLogs: {
                    LogGroup: {
                      Ref: 'LogGroupAudit2C8B7F73',
                    },
                  },
                  Firehose: {
                    DeliveryStream: auditDeliveryStreamName,
                  },
                  S3: {
                    Bucket: {
                      Ref: 'BucketAudit1DED3529',
                    },
                  },
                },
              },
            },
          },
          {
            Sid: 'redact-statement-cdk',
            DataIdentifier: [
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Deidentify: {
                MaskConfig: {},
              },
            },
          },
        ],
      },
    });
  });

  test('set data protection policy with custom data identifier', () => {
    // GIVEN
    const stack = new Stack();

    const dataProtectionPolicy = new DataProtectionPolicy({
      name: 'test-policy-name',
      description: 'test description',
      identifiers: [new CustomDataIdentifier('EmployeeId', 'EmployeeId-\\d{9}')],
    });

    // WHEN
    const logGroupName = 'test-log-group';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      dataProtectionPolicy: dataProtectionPolicy,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      DataProtectionPolicy: {
        Name: 'test-policy-name',
        Description: 'test description',
        Version: '2021-06-01',
        Configuration: {
          CustomDataIdentifier: [
            {
              Name: 'EmployeeId',
              Regex: 'EmployeeId-\\d{9}',
            },
          ],
        },
        Statement: [
          {
            Sid: 'audit-statement-cdk',
            DataIdentifier: [
              'EmployeeId',
            ],
            Operation: {
              Audit: {
                FindingsDestination: {},
              },
            },
          },
          {
            Sid: 'redact-statement-cdk',
            DataIdentifier: [
              'EmployeeId',
            ],
            Operation: {
              Deidentify: {
                MaskConfig: {},
              },
            },
          },
        ],
      },
    });
  });

  test('set data protection policy with mix of managed and custom data identifiers', () => {
    // GIVEN
    const stack = new Stack();

    const dataProtectionPolicy = new DataProtectionPolicy({
      name: 'test-policy-name',
      description: 'test description',
      identifiers: [new CustomDataIdentifier('EmployeeId', 'EmployeeId-\\d{9}'), DataIdentifier.EMAILADDRESS],
    });

    // WHEN
    const logGroupName = 'test-log-group';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      dataProtectionPolicy: dataProtectionPolicy,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      DataProtectionPolicy: {
        Name: 'test-policy-name',
        Description: 'test description',
        Version: '2021-06-01',
        Configuration: {
          CustomDataIdentifier: [
            {
              Name: 'EmployeeId',
              Regex: 'EmployeeId-\\d{9}',
            },
          ],
        },
        Statement: [
          {
            Sid: 'audit-statement-cdk',
            DataIdentifier: [
              'EmployeeId',
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Audit: {
                FindingsDestination: {},
              },
            },
          },
          {
            Sid: 'redact-statement-cdk',
            DataIdentifier: [
              'EmployeeId',
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    { Ref: 'AWS::Partition' },
                    ':dataprotection::aws:data-identifier/EmailAddress',
                  ],
                ],
              },
            ],
            Operation: {
              Deidentify: {
                MaskConfig: {},
              },
            },
          },
        ],
      },
    });
  });
});

test('set field index policy with four fields indexed', () => {
  // GIVEN
  const stack = new Stack();

  const fieldIndexPolicy = new FieldIndexPolicy({
    fields: ['Operation', 'RequestId', 'timestamp', 'message'],
  });

  // WHEN
  const logGroupName = 'test-field-index-log-group';
  new LogGroup(stack, 'LogGroup', {
    logGroupName: logGroupName,
    fieldIndexPolicies: [fieldIndexPolicy],
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: logGroupName,
    FieldIndexPolicies: [{
      Fields: [
        'Operation',
        'RequestId',
        'timestamp',
        'message',
      ],
    }],
  });
});

test('set more than 20 field indexes in a field index policy', () => {
  let message;
  try {
    // GIVEN
    const stack = new Stack();
    const fieldIndexPolicy = new FieldIndexPolicy({
      fields: createMoreThan20FieldIndexes(),
    });

    // WHEN
    const logGroupName = 'test-field-multiple-field-index-policies';
    new LogGroup(stack, 'LogGroup', {
      logGroupName: logGroupName,
      fieldIndexPolicies: [fieldIndexPolicy],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: logGroupName,
      FieldIndexPolicies: [{
        Fields: ['abc'],
      }],
    });
  } catch (e) {
    message = (e as Error).message;
  }

  expect(message).toBeDefined();
  expect(message).toEqual('A maximum of 20 fields can be indexed per log group');
});

describe('subscription filter', () => {
  test('add subscription filter with custom name', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    const logGroup = new LogGroup(stack, 'LogGroup');
    logGroup.addSubscriptionFilter('Subscription', {
      destination: new FakeDestination(),
      filterPattern: FilterPattern.literal('some pattern'),
      filterName: 'CustomSubscriptionFilterName',
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::SubscriptionFilter', {
      DestinationArn: 'arn:bogus',
      FilterPattern: 'some pattern',
      LogGroupName: { Ref: 'LogGroupF5B46931' },
      FilterName: 'CustomSubscriptionFilterName',
    });
  });
});

test('encrypting log group with referenced alias', () => {
  const stack = new Stack();

  const alias = kms.Alias.fromAliasName(stack, 'KmsAlias', 'alias/some-alias');

  new LogGroup(stack, 'LogGroup', {
    encryptionKey: alias,
  });

  Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
    KmsKeyId: {
      'Fn::Join': [
        '',
        [
          'arn:',
          { Ref: 'AWS::Partition' },
          ':kms:',
          { Ref: 'AWS::Region' },
          ':',
          { Ref: 'AWS::AccountId' },
          ':alias/some-alias',
        ],
      ],
    },
  });
});

describe('encryption key grant to the CloudWatch Logs service', () => {
  const LOGS_KEY_ACTIONS = [
    'kms:Encrypt*',
    'kms:Decrypt*',
    'kms:ReEncrypt*',
    'kms:GenerateDataKey*',
    'kms:Describe*',
  ];

  function stackWithFlag(enabled: boolean): Stack {
    const app = new App({ context: { [cxapi.LOG_GROUP_GRANT_ENCRYPTION_KEY]: enabled } });
    return new Stack(app, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
  }

  function logsStatements(stack: Stack): any[] {
    const keys = Template.fromStack(stack).findResources('AWS::KMS::Key');
    return Object.values(keys).flatMap((key: any) => key.Properties.KeyPolicy.Statement)
      .filter((statement: any) => statement.Principal?.Service === 'logs.us-east-1.amazonaws.com');
  }

  function logGroupArn(resourceName: string) {
    return { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:logs:us-east-1:123456789012:log-group:${resourceName}`]] };
  }

  test('allows the logs service to use an owned key for log groups in the account and Region', () => {
    // GIVEN
    const stack = stackWithFlag(true);
    const encryptionKey = new kms.Key(stack, 'Key');

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey });

    // THEN
    expect(logsStatements(stack)).toEqual([{
      Effect: 'Allow',
      Principal: { Service: 'logs.us-east-1.amazonaws.com' },
      Action: LOGS_KEY_ACTIONS,
      Resource: '*',
      Condition: { ArnLike: { 'kms:EncryptionContext:aws:logs:arn': logGroupArn('*') } },
    }]);
    Annotations.fromStack(stack).hasNoWarning('*', Match.anyValue());
  });

  test('limits the grant to the log group when its name is known', () => {
    // GIVEN
    const stack = stackWithFlag(true);
    const encryptionKey = new kms.Key(stack, 'Key');

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey, logGroupName: 'my-log-group' });

    // THEN
    expect(logsStatements(stack)).toEqual([expect.objectContaining({
      Condition: { ArnEquals: { 'kms:EncryptionContext:aws:logs:arn': logGroupArn('my-log-group') } },
    })]);
  });

  test('uses a wildcard when the log group name is a token', () => {
    // GIVEN
    const stack = stackWithFlag(true);
    const encryptionKey = new kms.Key(stack, 'Key');
    const logGroupName = new CfnParameter(stack, 'LogGroupName').valueAsString;

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey, logGroupName });

    // THEN
    expect(logsStatements(stack)).toEqual([expect.objectContaining({
      Condition: { ArnLike: { 'kms:EncryptionContext:aws:logs:arn': logGroupArn('*') } },
    })]);
  });

  test('adds the grant to an L1 key', () => {
    // GIVEN
    const stack = stackWithFlag(true);
    const encryptionKey = new kms.CfnKey(stack, 'Key', {
      keyPolicy: {
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::123456789012:root' }, Action: 'kms:*', Resource: '*' }],
      },
    });

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey });

    // THEN
    expect(logsStatements(stack)).toHaveLength(1);
  });

  test('warns when the key policy of an imported key cannot be changed', () => {
    // GIVEN
    const stack = stackWithFlag(true);
    const encryptionKey = kms.Key.fromKeyArn(stack, 'Key', 'arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012');

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
      KmsKeyId: 'arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012',
    });
    Annotations.fromStack(stack).hasWarning('/Stack/LogGroup', Match.stringLikeRegexp('Could not add a statement to the key policy'));
  });

  test('does not change the key policy when the feature flag is disabled', () => {
    // GIVEN
    const stack = stackWithFlag(false);
    const encryptionKey = new kms.Key(stack, 'Key');

    // WHEN
    new LogGroup(stack, 'LogGroup', { encryptionKey });

    // THEN
    expect(logsStatements(stack)).toEqual([]);
    Annotations.fromStack(stack).hasNoWarning('*', Match.anyValue());
  });
});

test('create a Add Key transformer against a log group', () => {
  // GIVEN
  const stack = new Stack();
  const logGroup = new LogGroup(stack, 'aws_cdk_test_log_group');

  const jsonParser = new ParserProcessor({
    type: ParserProcessorType.JSON,
  });

  const addKeysProcesor = new JsonMutatorProcessor({
    type: JsonMutatorType.ADD_KEYS,
    addKeysOptions: {
      entries: [
        { key: 'test_key1', value: 'test_value1', overwriteIfExists: true },
        { key: 'test_key2', value: 'test_value2' },
        { key: 'test_key3', value: 'test_value3', overwriteIfExists: false },
      ],
    },
  });

  // WHEN

  logGroup.addTransformer(
    'Transformer',
    {
      transformerName: 'MyTransformer',
      transformerConfig: [jsonParser, addKeysProcesor],
    },
  );

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Logs::Transformer', {
    LogGroupIdentifier: { Ref: 'awscdktestloggroup30AE39AB' },
    TransformerConfig: [
      {
        ParseJSON: { Source: '@message' },
      },
      {
        AddKeys: {
          Entries: [
            { Key: 'test_key1', Value: 'test_value1', OverwriteIfExists: true },
            { Key: 'test_key2', Value: 'test_value2', OverwriteIfExists: false },
            { Key: 'test_key3', Value: 'test_value3', OverwriteIfExists: false },
          ],
        },
      },
    ],
  });
});

test('enable deletion protection', () => {
  // GIVEN
  const stack = new Stack();

  // WHEN
  new LogGroup(stack, 'LogGroup', {
    deletionProtectionEnabled: true,
  });

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Logs::LogGroup', {
    DeletionProtectionEnabled: true,
  });
});

function dataDrivenTests(cases: string[], body: (suffix: string) => void): void {
  for (let i = 0; i < cases.length; i++) {
    const args = cases[i]; // Need to capture inside loop for safe use inside closure.
    test(`case ${i + 1}`, () => {
      body(args);
    });
  }
}

function createMoreThan20FieldIndexes(): string[] {
  let arr: string[] = [];
  for (let i = 0; i < 23; i++) {
    arr.push('abc' + i.toString());
  }
  return arr;
}

class FakeDestination implements ILogSubscriptionDestination {
  public bind(_scope: Construct, _sourceLogGroup: ILogGroup) {
    return {
      arn: 'arn:bogus',
    };
  }
}
