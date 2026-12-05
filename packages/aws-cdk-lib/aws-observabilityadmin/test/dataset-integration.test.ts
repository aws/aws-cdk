import type { IConstruct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import * as logs from '../../aws-logs';
import * as cdk from '../../core';
import * as observabilityadmin from '../lib';

const ENV = { account: '123456789012', region: 'us-east-1' };

function arn(rest: string) {
  return { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, rest]] };
}

function logicalId(construct: IConstruct): string {
  const stack = cdk.Stack.of(construct);
  return stack.getLogicalId((construct.node.defaultChild ?? construct) as cdk.CfnElement);
}

describe('DatasetIntegration', () => {
  let app: cdk.App;
  let stack: cdk.Stack;

  beforeEach(() => {
    app = new cdk.App();
    stack = new cdk.Stack(app, 'Stack', { env: ENV });
  });

  test('creates the integration with a default execution role', () => {
    const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');
    const role = integration.node.findChild('Role');

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::ObservabilityAdmin::DatasetIntegration', 1);
    template.hasResource('AWS::ObservabilityAdmin::DatasetIntegration', {
      Properties: {
        RoleArn: { 'Fn::GetAtt': [logicalId(role), 'Arn'] },
        Tags: Match.absent(),
      },
      DependsOn: [logicalId(role.node.findChild('DefaultPolicy'))],
      DeletionPolicy: Match.absent(),
    });
  });

  test('the default role trusts logs.amazonaws.com for dataset integrations of the account', () => {
    new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Action: 'sts:AssumeRole',
          Effect: 'Allow',
          Principal: { Service: 'logs.amazonaws.com' },
          Condition: {
            StringEquals: { 'aws:SourceAccount': '123456789012' },
            ArnLike: { 'aws:SourceArn': arn(':observabilityadmin:us-east-1:123456789012:dataset-integration/default') },
          },
        }],
      },
    });
  });

  test('the default role may forward every log group and write to the account\'s Datasets', () => {
    const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'logs:IntegrateWithDataset',
            Effect: 'Allow',
            Resource: arn(':logs:us-east-1:123456789012:log-group:*'),
          },
          {
            Action: 'cloudwatch:PutRecords',
            Effect: 'Allow',
            Resource: arn(':cloudwatch:us-east-1:123456789012:dataset/default'),
          },
        ],
      },
      Roles: [{ Ref: logicalId(integration.node.findChild('Role')) }],
    });
  });

  test('uses the stack partition, Region and account tokens in an environment-agnostic stack', () => {
    const agnostic = new cdk.Stack(app, 'Agnostic');
    new observabilityadmin.DatasetIntegration(agnostic, 'DatasetIntegration');

    const template = Template.fromStack(agnostic);
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':observabilityadmin:', { Ref: 'AWS::Region' }, ':', { Ref: 'AWS::AccountId' }, ':dataset-integration/default']] },
            },
          },
        })],
      },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{
          Action: 'cloudwatch:PutRecords',
          Effect: 'Allow',
          Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:', { Ref: 'AWS::Region' }, ':', { Ref: 'AWS::AccountId' }, ':dataset/default']] },
        }]),
      },
    });
  });

  test('passes tags to the resource', () => {
    new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
      tags: { team: 'observability' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ObservabilityAdmin::DatasetIntegration', {
      Tags: [{ Key: 'team', Value: 'observability' }],
    });
  });

  test('applyRemovalPolicy retains the integration', () => {
    const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');
    integration.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);

    Template.fromStack(stack).hasResource('AWS::ObservabilityAdmin::DatasetIntegration', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });

  test('exposes the resource attributes', () => {
    const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');
    const id = logicalId(integration);

    expect(stack.resolve(integration.datasetIntegrationArn)).toEqual({ 'Fn::GetAtt': [id, 'Arn'] });
    expect(stack.resolve(integration.datasetIntegrationRef.datasetIntegrationArn)).toEqual({ 'Fn::GetAtt': [id, 'Arn'] });
    expect(stack.resolve(integration.datasetIntegrationCreatedAt)).toEqual({ 'Fn::GetAtt': [id, 'CreatedAt'] });
    expect(stack.resolve(integration.datasetIntegrationUpdatedAt)).toEqual({ 'Fn::GetAtt': [id, 'UpdatedAt'] });
    expect(integration.role).toBeDefined();
    expect(integration.grantPrincipal).toBe((integration.role as iam.Role).grantPrincipal);
  });

  describe('log group selection', () => {
    test('fromLogGroups allows the named log groups', () => {
      const appLogs = new logs.LogGroup(stack, 'AppLogs', { logGroupName: '/app/logs' });
      const audit = logs.LogGroup.fromLogGroupName(stack, 'Audit', '/app/audit');

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        logGroups: observabilityadmin.LogGroupSelection.fromLogGroups([appLogs, audit]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'logs:IntegrateWithDataset',
            Effect: 'Allow',
            Resource: [
              { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':logs:us-east-1:123456789012:log-group:', { Ref: logicalId(appLogs) }]] },
              arn(':logs:us-east-1:123456789012:log-group:/app/audit'),
            ],
          }]),
        },
      });
    });

    test('fromNamePrefixes allows log groups whose names start with a prefix', () => {
      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        logGroups: observabilityadmin.LogGroupSelection.fromNamePrefixes(['/app/', '/aws/lambda/prod-']),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'logs:IntegrateWithDataset',
            Effect: 'Allow',
            Resource: [
              arn(':logs:us-east-1:123456789012:log-group:/app/*'),
              arn(':logs:us-east-1:123456789012:log-group:/aws/lambda/prod-*'),
            ],
          }]),
        },
      });
    });

    test('excludeLogGroups denies both ARN forms of each log group', () => {
      const audit = logs.LogGroup.fromLogGroupName(stack, 'Audit', '/app/audit');

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        excludeLogGroups: observabilityadmin.LogGroupSelection.fromLogGroups([audit]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'logs:IntegrateWithDataset',
            Effect: 'Deny',
            Resource: [
              arn(':logs:us-east-1:123456789012:log-group:/app/audit'),
              arn(':logs:us-east-1:123456789012:log-group:/app/audit:*'),
            ],
          }]),
        },
      });
    });

    test('excludeLogGroups with name prefixes denies the prefixes', () => {
      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        excludeLogGroups: observabilityadmin.LogGroupSelection.fromNamePrefixes(['/aws/lambda/test-']),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'logs:IntegrateWithDataset',
            Effect: 'Deny',
            Resource: arn(':logs:us-east-1:123456789012:log-group:/aws/lambda/test-*'),
          }]),
        },
      });
    });

    test('fails when excludeLogGroups is all()', () => {
      expect(() => new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        excludeLogGroups: observabilityadmin.LogGroupSelection.all(),
      })).toThrow(/excludeLogGroups must not be LogGroupSelection.all\(\)/);
    });

    test.each([
      ['account', { account: '111111111111', region: 'us-east-1' }],
      ['Region', { account: '123456789012', region: 'eu-west-1' }],
    ])('fails when a log group is in another %s', (_, env) => {
      const otherStack = new cdk.Stack(app, 'Other', { env });
      const logGroup = new logs.LogGroup(otherStack, 'LogGroup');

      expect(() => new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        logGroups: observabilityadmin.LogGroupSelection.fromLogGroups([logGroup]),
      })).toThrow(/only forwards log groups of its own account "123456789012" and Region "us-east-1"/);
    });

    test('accepts a log group of an environment-agnostic stack', () => {
      const agnostic = new cdk.Stack(app, 'Agnostic');
      const logGroup = new logs.LogGroup(agnostic, 'LogGroup');
      const integrationStack = new cdk.Stack(app, 'Integration', { env: ENV });

      expect(() => new observabilityadmin.DatasetIntegration(integrationStack, 'DatasetIntegration', {
        logGroups: observabilityadmin.LogGroupSelection.fromLogGroups([logGroup]),
      })).not.toThrow();
    });
  });

  describe('dataset encryption key', () => {
    test('grants kms:Decrypt on the key for the Dataset through CloudWatch', () => {
      const key = new kms.Key(stack, 'Key');

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', {
        datasetEncryptionKey: key,
      });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'kms:Decrypt',
            Effect: 'Allow',
            Resource: { 'Fn::GetAtt': [logicalId(key), 'Arn'] },
            Condition: {
              StringEquals: {
                'kms:EncryptionContext:aws:cloudwatch:arn': arn(':cloudwatch:us-east-1:123456789012:dataset/default'),
                'kms:ViaService': 'cloudwatch.us-east-1.amazonaws.com',
              },
            },
          }]),
        },
      });
    });

    test('does not change the key policy', () => {
      const key = new kms.Key(stack, 'Key');
      const before = JSON.stringify(stack.resolve((key.node.defaultChild as kms.CfnKey).keyPolicy));

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', { datasetEncryptionKey: key });

      expect(JSON.stringify(stack.resolve((key.node.defaultChild as kms.CfnKey).keyPolicy))).toEqual(before);
    });

    test('adds no key statement without a key', () => {
      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');

      const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy');
      expect(JSON.stringify(policies)).not.toContain('kms:');
    });
  });

  describe('supplied role', () => {
    test('uses the role and adds the forwarding statements to it', () => {
      const role = new iam.Role(stack, 'MyRole', {
        assumedBy: observabilityadmin.DatasetIntegration.executionRolePrincipal(stack),
      });

      const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', { role });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::IAM::Role', 1);
      template.hasResource('AWS::ObservabilityAdmin::DatasetIntegration', {
        Properties: { RoleArn: { 'Fn::GetAtt': [logicalId(role), 'Arn'] } },
        DependsOn: [logicalId(role.node.findChild('DefaultPolicy'))],
      });
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'cloudwatch:PutRecords',
            Effect: 'Allow',
            Resource: arn(':cloudwatch:us-east-1:123456789012:dataset/default'),
          }]),
        },
        Roles: [{ Ref: logicalId(role) }],
      });
      expect(integration.role).toBe(role);
    });

    test('adds a policy to a mutable imported role', () => {
      const role = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/forwarding');

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', { role });

      const template = Template.fromStack(stack);
      template.hasResource('AWS::ObservabilityAdmin::DatasetIntegration', {
        Properties: { RoleArn: 'arn:aws:iam::123456789012:role/forwarding' },
        DependsOn: [logicalId(role.node.findChild('Policy'))],
      });
      template.hasResourceProperties('AWS::IAM::Policy', {
        Roles: ['forwarding'],
      });
    });

    test('adds nothing to an immutable role', () => {
      const role = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/forwarding', { mutable: false });

      new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration', { role });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::IAM::Policy', 0);
      template.resourceCountIs('AWS::IAM::Role', 0);
    });
  });

  test('addToRolePolicy adds to the execution role, which the integration waits for', () => {
    const integration = new observabilityadmin.DatasetIntegration(stack, 'DatasetIntegration');
    integration.addToRolePolicy(new iam.PolicyStatement({
      actions: ['logs:DescribeLogGroups'],
      resources: ['*'],
    }));

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{
          Action: 'logs:DescribeLogGroups',
          Effect: 'Allow',
          Resource: '*',
        }]),
      },
    });
    template.hasResource('AWS::ObservabilityAdmin::DatasetIntegration', {
      DependsOn: [logicalId(integration.node.findChild('Role').node.findChild('DefaultPolicy'))],
    });
  });

  test('executionRolePrincipal is logs.amazonaws.com with source conditions', () => {
    const principal = observabilityadmin.DatasetIntegration.executionRolePrincipal(stack);

    expect(stack.resolve(principal.policyFragment.principalJson)).toEqual({ Service: ['logs.amazonaws.com'] });
    expect(stack.resolve(principal.policyFragment.conditions)).toEqual({
      StringEquals: { 'aws:SourceAccount': '123456789012' },
      ArnLike: { 'aws:SourceArn': arn(':observabilityadmin:us-east-1:123456789012:dataset-integration/default') },
    });
  });

  describe('one integration per account and Region', () => {
    test('fails for a second integration in the same stack', () => {
      new observabilityadmin.DatasetIntegration(stack, 'First');

      expect(() => new observabilityadmin.DatasetIntegration(stack, 'Second'))
        .toThrow(/an account and Region can have only one dataset integration, and Stack\/First already forwards in the same stack Stack/);
    });

    test('fails for a second integration in the same stack without an environment', () => {
      const agnostic = new cdk.Stack(app, 'Agnostic');
      new observabilityadmin.DatasetIntegration(agnostic, 'First');

      expect(() => new observabilityadmin.DatasetIntegration(agnostic, 'Second')).toThrow(/already forwards in the same stack Agnostic/);
    });

    test('fails for integrations in two stacks with the same account and Region', () => {
      new observabilityadmin.DatasetIntegration(stack, 'First');
      const other = new cdk.Stack(app, 'Other', { env: ENV });

      expect(() => new observabilityadmin.DatasetIntegration(other, 'Second'))
        .toThrow(/Stack\/First already forwards for account 123456789012 and Region us-east-1/);
    });

    test.each([
      ['another account', { account: '111111111111', region: 'us-east-1' }],
      ['another Region', { account: '123456789012', region: 'eu-west-1' }],
    ])('accepts an integration in %s', (_, env) => {
      new observabilityadmin.DatasetIntegration(stack, 'First');
      const other = new cdk.Stack(app, 'Other', { env });

      expect(() => new observabilityadmin.DatasetIntegration(other, 'Second')).not.toThrow();
    });

    test('accepts integrations in two environment-agnostic stacks', () => {
      new observabilityadmin.DatasetIntegration(new cdk.Stack(app, 'A'), 'First');

      expect(() => new observabilityadmin.DatasetIntegration(new cdk.Stack(app, 'B'), 'Second')).not.toThrow();
    });

    test('accepts integrations in separate apps', () => {
      new observabilityadmin.DatasetIntegration(stack, 'First');
      const otherStack = new cdk.Stack(new cdk.App(), 'Stack', { env: ENV });

      expect(() => new observabilityadmin.DatasetIntegration(otherStack, 'Second')).not.toThrow();
    });
  });

  describe('references', () => {
    const ARN = 'arn:aws:observabilityadmin:us-east-1:123456789012:dataset-integration/default';

    test('fromDatasetIntegrationArn has no role and warns on addToRolePolicy', () => {
      const integration = observabilityadmin.DatasetIntegration.fromDatasetIntegrationArn(stack, 'Imported', ARN);
      integration.addToRolePolicy(new iam.PolicyStatement({ actions: ['logs:DescribeLogGroups'], resources: ['*'] }));

      expect(integration.datasetIntegrationArn).toEqual(ARN);
      expect(integration.datasetIntegrationRef.datasetIntegrationArn).toEqual(ARN);
      expect(integration.role).toBeUndefined();
      expect(integration.env).toEqual({ account: '123456789012', region: 'us-east-1' });
      Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 0);
      Annotations.fromStack(stack).hasWarning('/Stack/Imported', Match.stringLikeRegexp('Add statement to this resource\'s role'));
    });

    test('fromDatasetIntegrationAttributes with a role adds to the role', () => {
      const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/forwarding');
      const integration = observabilityadmin.DatasetIntegration.fromDatasetIntegrationAttributes(stack, 'Imported', {
        datasetIntegrationArn: ARN,
        role,
      });
      integration.addToRolePolicy(new iam.PolicyStatement({ actions: ['logs:DescribeLogGroups'], resources: ['*'] }));

      expect(integration.role).toBe(role);
      expect(integration.grantPrincipal).toBe(role.grantPrincipal);
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [{ Action: 'logs:DescribeLogGroups', Effect: 'Allow', Resource: '*' }],
        },
        Roles: ['forwarding'],
      });
    });
  });
});
