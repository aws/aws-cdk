import { Template, Match } from '../../assertions';
import { Artifact, Pipeline } from '../../aws-codepipeline';
import { S3DeployAction, S3SourceAction } from '../../aws-codepipeline-actions';
import * as iam from '../../aws-iam';
import { Key } from '../../aws-kms';
import * as lambda from '../../aws-lambda';
import { Bucket } from '../../aws-s3';
import { Secret } from '../../aws-secretsmanager';
import { CfnDocument, StringParameter } from '../../aws-ssm';
import * as cdk from '../../core';
import {
  Application,
  HostedConfiguration,
  ConfigurationSource,
  SourcedConfiguration,
  DeploymentStrategy,
  ConfigurationType,
  ValidatorType,
  JsonSchemaValidator,
  LambdaValidator,
  ConfigurationContent,
  RolloutStrategy,
  DeletionProtectionCheck,
} from '../lib';

describe('configuration', () => {
  test('configuration with no environments and no deployTo prop', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Environment', 0);
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyHostedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration with environments and no deployTo prop', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    app.addEnvironment('MyEnv1');
    app.addEnvironment('MyEnv2');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyHostedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Environment', 2);
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration with environments and deployTo prop', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    app.addEnvironment('MyEnv1');
    const env = app.addEnvironment('MyEnv2');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deployTo: [env],
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyHostedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Deployment', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      EnvironmentId: {
        Ref: 'MyAppConfigMyEnv2350437D6',
      },
      ConfigurationVersion: {
        Ref: 'MyHostedConfig51D3877D',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      DeploymentStrategyId: {
        Ref: 'MyDeploymentStrategy60D31FB0',
      },
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Environment', 2);
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('configuration with no environment associated and no deploy method used', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration with two configurations specified', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    const env1 = app.addEnvironment('MyEnv1');
    const env2 = app.addEnvironment('MyEnv2');
    const bucket = new Bucket(stack, 'MyBucket');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deployTo: [env1],
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy1', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromBucket(bucket, 'path/to/object'),
      application: app,
      deployTo: [env2],
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy2', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyHostedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MySourcedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: {
        'Fn::Join': [
          '',
          [
            's3://',
            { Ref: 'MyBucketF68F3FF0' },
            '/path/to/object',
          ],
        ],
      },
      RetrievalRoleArn: { 'Fn::GetAtt': ['MySourcedConfigRole249449B1', 'Arn'] },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::DeploymentStrategy', {
      Name: 'MyDeploymentStrategy1',
      DeploymentDurationInMinutes: 30,
      GrowthFactor: 15,
      ReplicateTo: 'NONE',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::DeploymentStrategy', {
      Name: 'MyDeploymentStrategy2',
      DeploymentDurationInMinutes: 30,
      GrowthFactor: 15,
      ReplicateTo: 'NONE',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Deployment', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      EnvironmentId: {
        Ref: 'MyAppConfigMyEnv1B9120FA1',
      },
      ConfigurationVersion: {
        Ref: 'MyHostedConfig51D3877D',
      },
      ConfigurationProfileId: {
        Ref: 'MyHostedConfigConfigurationProfile2E1A2BBC',
      },
      DeploymentStrategyId: {
        Ref: 'MyDeploymentStrategy178099446',
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Deployment', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      EnvironmentId: {
        Ref: 'MyAppConfigMyEnv2350437D6',
      },
      ConfigurationVersion: '1',
      ConfigurationProfileId: {
        Ref: 'MySourcedConfig5455C47C',
      },
      DeploymentStrategyId: {
        Ref: 'MyDeploymentStrategy202B80715',
      },
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::ConfigurationProfile', 2);
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Environment', 2);
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 2);
  });

  test('configuration with retrievalRole undefined from bucket source should create a new role', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    const bucket = new Bucket(stack, 'MyBucket');

    // WHEN
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromBucket(bucket, 'path/to/object'),
      application: app,
    });

    // THEN
    // should have a new role provisioned with AllowAppConfigReadFromSourcePolicy
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Principal: {
              Service: 'appconfig.amazonaws.com',
            },
          },
        ],
        Version: '2012-10-17',
      },
      Policies: [
        {
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
  });

  test('configuration with retrievalRole defined should NOT create a new role', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    const bucket = new Bucket(stack, 'MyBucket');

    // WHEN
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromBucket(bucket, 'path/to/object'),
      application: app,
      retrievalRole: new iam.Role(stack, 'MyRole', {
        assumedBy: new iam.ServicePrincipal('appconfig.amazonaws.com'),
      }),
    });

    // THEN
    // should NOT have a new role provisioned with AllowAppConfigReadFromSourcePolicy
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', Match.not({
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Principal: {
              Service: 'appconfig.amazonaws.com',
            },
          },
        ],
        Version: '2012-10-17',
      },
      Policies: [
        {
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    }));
    // and should use the passed role for the retrievalRoleArn
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MySourcedConfig',
      RetrievalRoleArn: { 'Fn::GetAtt': ['MyRoleF48FFE04', 'Arn'] },
    });
  });

  test('configuration with retrievalRole undefined from CodePipeline source should NOT create a new role', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    const bucket = new Bucket(stack, 'MyBucket');
    const sourceAction = new S3SourceAction({
      actionName: 'Source',
      bucket: bucket,
      bucketKey: 'hello/world/codepipeline.txt',
      output: new Artifact('SourceOutput'),
    });
    const deployAction = new S3DeployAction({
      actionName: 'Deploy',
      input: Artifact.artifact('SourceOutput'),
      bucket: bucket,
      extract: true,
    });
    const pipeline = new Pipeline(stack, 'MyPipeline', {
      stages: [
        {
          stageName: 'beta',
          actions: [sourceAction],
        },
        {
          stageName: 'prod',
          actions: [deployAction],
        },
      ],
    });

    // WHEN
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromPipeline(pipeline),
      application: app,
    });

    // THEN
    // should NOT have a new role provisioned with AllowAppConfigReadFromSourcePolicy
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', Match.not({
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Principal: {
              Service: 'appconfig.amazonaws.com',
            },
          },
        ],
        Version: '2012-10-17',
      },
      Policies: [
        {
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    }));
  });

  test('configuration with two configurations and no deployment strategy specified', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig', {
      applicationName: 'MyApplication',
    });
    const bucket = new Bucket(stack, 'MyBucket');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
    });
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromBucket(bucket, 'path/to/object'),
      application: app,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::DeploymentStrategy', {
      Name: 'MyHostedConfig-DeploymentStrategy-A5936E60',
      DeploymentDurationInMinutes: 20,
      GrowthFactor: 10,
      ReplicateTo: 'NONE',
      FinalBakeTimeInMinutes: 10,
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::DeploymentStrategy', {
      Name: 'MySourcedConfig-DeploymentStrategy-7A104657',
      DeploymentDurationInMinutes: 20,
      GrowthFactor: 10,
      ReplicateTo: 'NONE',
      FinalBakeTimeInMinutes: 10,
    });
  });

  test('deploy secret with kms key', () => {
    const stack = new cdk.Stack();
    const key = new Key(stack, 'MyKey');
    const secret = new Secret(stack, 'MySecret');
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      versionNumber: '1',
      location: ConfigurationSource.fromSecret(secret),
      deploymentKey: key,
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Deployment', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      EnvironmentId: {
        Ref: 'MyAppConfigEnvironment833A9182',
      },
      ConfigurationVersion: '1',
      ConfigurationProfileId: {
        Ref: 'MySourcedConfig5455C47C',
      },
      DeploymentStrategyId: {
        Ref: 'MyDeploymentStrategy60D31FB0',
      },
      KmsKeyIdentifier: { 'Fn::GetAtt': ['MyKey6AB29FA6', 'Arn'] },
    });
  });

  test('default configuration from inline', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyConfiguration',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationConfigurationProfileEE0ECA85',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('default configuration from file', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfiguration', {
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      application: app,
      content: ConfigurationContent.fromFile('aws-appconfig/test/config.json'),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyConfiguration',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationConfigurationProfileEE0ECA85',
      },
      Content: '{\n  "content": "This is the configuration content"\n}',
      ContentType: 'application/json',
    });
  });

  test('default configuration from inline octet', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfiguration', {
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      application: app,
      content: ConfigurationContent.fromInline('This should be of content type application/octet'),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyConfiguration',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationConfigurationProfileEE0ECA85',
      },
      Content: 'This should be of content type application/octet',
      ContentType: 'application/octet-stream',
    });
  });

  test('default configuration from inline yaml', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfiguration', {
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      application: app,
      content: ConfigurationContent.fromInlineYaml('This should be of content type application/x-yaml'),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyConfiguration',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationConfigurationProfileEE0ECA85',
      },
      Content: 'This should be of content type application/x-yaml',
      ContentType: 'application/x-yaml',
    });
  });

  test('configuration profile with name', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfigurationProfile', {
      name: 'TestConfigProfile',
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationProfile33A97163',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration profile with type', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfigurationProfile', {
      name: 'TestConfigProfile',
      application: app,
      type: ConfigurationType.FEATURE_FLAGS,
      content: ConfigurationContent.fromInlineText('This is my content'),
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      Type: 'AWS.AppConfig.FeatureFlags',
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationProfile33A97163',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration profile with description', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfigurationProfile', {
      name: 'TestConfigProfile',
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      description: 'This is my description',
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      Description: 'This is my description',
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationProfile33A97163',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
      Description: 'This is my description',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration profile with validator', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfigurationProfile', {
      name: 'TestConfigProfile',
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [
        {
          content: 'dummy validator',
          type: ValidatorType.JSON_SCHEMA,
        },
      ],
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      Validators: [
        {
          Type: 'JSON_SCHEMA',
          Content: 'dummy validator',
        },
      ],
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationProfile33A97163',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test.each([
    DeletionProtectionCheck.ACCOUNT_DEFAULT,
    DeletionProtectionCheck.APPLY,
    DeletionProtectionCheck.BYPASS,
  ])('hosted configuration profile with deletion protection check', (deletionProtectionCheck) => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyConfigurationProfile', {
      name: 'TestConfigProfile',
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      deletionProtectionCheck,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      DeletionProtectionCheck: deletionProtectionCheck,
    });
  });

  test.each([
    DeletionProtectionCheck.ACCOUNT_DEFAULT,
    DeletionProtectionCheck.APPLY,
    DeletionProtectionCheck.BYPASS,
  ])('sourced configuration profile with deletion protection check', (deletionProtectionCheck) => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const bucket = new Bucket(stack, 'MyBucket');

    new SourcedConfiguration(stack, 'MySourcedConfig', {
      name: 'TestConfigProfile',
      versionNumber: '1',
      location: ConfigurationSource.fromBucket(bucket, 'path/to/object'),
      application: app,
      deletionProtectionCheck,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      DeletionProtectionCheck: deletionProtectionCheck,
    });
  });

  test('configuration profile with inline json schema validator', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const validatorContent = `
    {
      "type": "object",
      "properties": {
        "computeResource": {
          "type": "object",
          "properties": {
            "ComputeAL1ImageId": {
              "type": "object",
              "properties": {
                "me-south-1": { "type": "string" },
                "ap-east-1": { "type": "string" },
                "ap-northeast-1": { "type": "string" },
                "ap-northeast-2": { "type": "string" },
                "ap-south-1": { "type": "string" },
                "ap-southeast-1": { "type": "string" },
                "ap-southeast-2": { "type": "string" },
                "ca-central-1": { "type": "string" },
                "cn-north-1": { "type": "string" },
                "cn-northwest-1": { "type": "string" },
                "eu-central-1": { "type": "string" },
                "eu-north-1": { "type": "string" },
                "eu-west-1": { "type": "string" },
                "eu-west-2": { "type": "string" },
                "eu-west-3": { "type": "string" },
                "sa-east-1": { "type": "string" },
                "us-east-1": { "type": "string" },
                "us-east-2": { "type": "string" },
                "us-gov-west-1": { "type": "string" },
                "us-gov-east-1": { "type": "string" },
                "us-west-1": { "type": "string" },
                "us-west-2": { "type": "string" },
                "eu-south-1": { "type": "string" },
                "ap-northeast-3": { "type": "string" },
                "af-south-1": { "type": "string" }
              }
            },
            "GPUImageId": {
              "type": "object",
              "properties": {
                "me-south-1": { "type": "string" },
                "ap-east-1": { "type": "string" },
                "ap-northeast-1": { "type": "string" },
                "ap-northeast-2": { "type": "string" },
                "ap-south-1": { "type": "string" },
                "ap-southeast-1": { "type": "string" },
                "ap-southeast-2": { "type": "string" },
                "ca-central-1": { "type": "string" },
                "cn-north-1": { "type": "string" },
                "cn-northwest-1": { "type": "string" },
                "eu-central-1": { "type": "string" },
                "eu-north-1": { "type": "string" },
                "eu-west-1": { "type": "string" },
                "eu-west-2": { "type": "string" },
                "eu-west-3": { "type": "string" },
                "sa-east-1": { "type": "string" },
                "us-east-1": { "type": "string" },
                "us-east-2": { "type": "string" },
                "us-gov-west-1": { "type": "string" },
                "us-gov-east-1": { "type": "string" },
                "us-west-1": { "type": "string" },
                "us-west-2": { "type": "string" },
                "eu-south-1": { "type": "string" },
                "ap-northeast-3": { "type": "string" },
                "af-south-1": { "type": "string" }
              }
            },
            "ARMImageId": {
              "type": "object",
              "properties": {
                "me-south-1": { "type": "string" },
                "ap-east-1": { "type": "string" },
                "ap-northeast-1": { "type": "string" },
                "ap-northeast-2": { "type": "string" },
                "ap-south-1": { "type": "string" },
                "ap-southeast-1": { "type": "string" },
                "ap-southeast-2": { "type": "string" },
                "ca-central-1": { "type": "string" },
                "cn-north-1": { "type": "string" },
                "cn-northwest-1": { "type": "string" },
                "eu-central-1": { "type": "string" },
                "eu-north-1": { "type": "string" },
                "eu-west-1": { "type": "string" },
                "eu-west-2": { "type": "string" },
                "eu-west-3": { "type": "string" },
                "sa-east-1": { "type": "string" },
                "us-east-1": { "type": "string" },
                "us-east-2": { "type": "string" },
                "us-gov-west-1": { "type": "string" },
                "us-gov-east-1": { "type": "string" },
                "us-west-1": { "type": "string" },
                "us-west-2": { "type": "string" },
                "eu-south-1": { "type": "string" },
                "ap-northeast-3": { "type": "string" },
                "af-south-1": { "type": "string" }
              }
            },
            "ComputeAL2ImageId": {
              "type": "object",
              "properties": {
                "me-south-1": { "type": "string" },
                "ap-east-1": { "type": "string" },
                "ap-northeast-1": { "type": "string" },
                "ap-northeast-2": { "type": "string" },
                "ap-south-1": { "type": "string" },
                "ap-southeast-1": { "type": "string" },
                "ap-southeast-2": { "type": "string" },
                "ca-central-1": { "type": "string" },
                "cn-north-1": { "type": "string" },
                "cn-northwest-1": { "type": "string" },
                "eu-central-1": { "type": "string" },
                "eu-north-1": { "type": "string" },
                "eu-west-1": { "type": "string" },
                "eu-west-2": { "type": "string" },
                "eu-west-3": { "type": "string" },
                "sa-east-1": { "type": "string" },
                "us-east-1": { "type": "string" },
                "us-east-2": { "type": "string" },
                "us-gov-west-1": { "type": "string" },
                "us-gov-east-1": { "type": "string" },
                "us-west-1": { "type": "string" },
                "us-west-2": { "type": "string" },
                "eu-south-1": { "type": "string" },
                "ap-northeast-3": { "type": "string" },
                "af-south-1": { "type": "string" }
              }
            }
          }
        }
      }
    }`;
    new HostedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      application: app,
      validators: [
        JsonSchemaValidator.fromInline(validatorContent),
        JsonSchemaValidator.fromFile('aws-appconfig/test/schema.json'),
      ],
      content: ConfigurationContent.fromInlineText('This is my content'),
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      Validators: [
        {
          Type: 'JSON_SCHEMA',
          Content: '\n    {\n      \"type\": \"object\",\n      \"properties\": {\n        \"computeResource\": {\n          \"type\": \"object\",\n          \"properties\": {\n            \"ComputeAL1ImageId\": {\n              \"type\": \"object\",\n              \"properties\": {\n                \"me-south-1\": { \"type\": \"string\" },\n                \"ap-east-1\": { \"type\": \"string\" },\n                \"ap-northeast-1\": { \"type\": \"string\" },\n                \"ap-northeast-2\": { \"type\": \"string\" },\n                \"ap-south-1\": { \"type\": \"string\" },\n                \"ap-southeast-1\": { \"type\": \"string\" },\n                \"ap-southeast-2\": { \"type\": \"string\" },\n                \"ca-central-1\": { \"type\": \"string\" },\n                \"cn-north-1\": { \"type\": \"string\" },\n                \"cn-northwest-1\": { \"type\": \"string\" },\n                \"eu-central-1\": { \"type\": \"string\" },\n                \"eu-north-1\": { \"type\": \"string\" },\n                \"eu-west-1\": { \"type\": \"string\" },\n                \"eu-west-2\": { \"type\": \"string\" },\n                \"eu-west-3\": { \"type\": \"string\" },\n                \"sa-east-1\": { \"type\": \"string\" },\n                \"us-east-1\": { \"type\": \"string\" },\n                \"us-east-2\": { \"type\": \"string\" },\n                \"us-gov-west-1\": { \"type\": \"string\" },\n                \"us-gov-east-1\": { \"type\": \"string\" },\n                \"us-west-1\": { \"type\": \"string\" },\n                \"us-west-2\": { \"type\": \"string\" },\n                \"eu-south-1\": { \"type\": \"string\" },\n                \"ap-northeast-3\": { \"type\": \"string\" },\n                \"af-south-1\": { \"type\": \"string\" }\n              }\n            },\n            \"GPUImageId\": {\n              \"type\": \"object\",\n              \"properties\": {\n                \"me-south-1\": { \"type\": \"string\" },\n                \"ap-east-1\": { \"type\": \"string\" },\n                \"ap-northeast-1\": { \"type\": \"string\" },\n                \"ap-northeast-2\": { \"type\": \"string\" },\n                \"ap-south-1\": { \"type\": \"string\" },\n                \"ap-southeast-1\": { \"type\": \"string\" },\n                \"ap-southeast-2\": { \"type\": \"string\" },\n                \"ca-central-1\": { \"type\": \"string\" },\n                \"cn-north-1\": { \"type\": \"string\" },\n                \"cn-northwest-1\": { \"type\": \"string\" },\n                \"eu-central-1\": { \"type\": \"string\" },\n                \"eu-north-1\": { \"type\": \"string\" },\n                \"eu-west-1\": { \"type\": \"string\" },\n                \"eu-west-2\": { \"type\": \"string\" },\n                \"eu-west-3\": { \"type\": \"string\" },\n                \"sa-east-1\": { \"type\": \"string\" },\n                \"us-east-1\": { \"type\": \"string\" },\n                \"us-east-2\": { \"type\": \"string\" },\n                \"us-gov-west-1\": { \"type\": \"string\" },\n                \"us-gov-east-1\": { \"type\": \"string\" },\n                \"us-west-1\": { \"type\": \"string\" },\n                \"us-west-2\": { \"type\": \"string\" },\n                \"eu-south-1\": { \"type\": \"string\" },\n                \"ap-northeast-3\": { \"type\": \"string\" },\n                \"af-south-1\": { \"type\": \"string\" }\n              }\n            },\n            \"ARMImageId\": {\n              \"type\": \"object\",\n              \"properties\": {\n                \"me-south-1\": { \"type\": \"string\" },\n                \"ap-east-1\": { \"type\": \"string\" },\n                \"ap-northeast-1\": { \"type\": \"string\" },\n                \"ap-northeast-2\": { \"type\": \"string\" },\n                \"ap-south-1\": { \"type\": \"string\" },\n                \"ap-southeast-1\": { \"type\": \"string\" },\n                \"ap-southeast-2\": { \"type\": \"string\" },\n                \"ca-central-1\": { \"type\": \"string\" },\n                \"cn-north-1\": { \"type\": \"string\" },\n                \"cn-northwest-1\": { \"type\": \"string\" },\n                \"eu-central-1\": { \"type\": \"string\" },\n                \"eu-north-1\": { \"type\": \"string\" },\n                \"eu-west-1\": { \"type\": \"string\" },\n                \"eu-west-2\": { \"type\": \"string\" },\n                \"eu-west-3\": { \"type\": \"string\" },\n                \"sa-east-1\": { \"type\": \"string\" },\n                \"us-east-1\": { \"type\": \"string\" },\n                \"us-east-2\": { \"type\": \"string\" },\n                \"us-gov-west-1\": { \"type\": \"string\" },\n                \"us-gov-east-1\": { \"type\": \"string\" },\n                \"us-west-1\": { \"type\": \"string\" },\n                \"us-west-2\": { \"type\": \"string\" },\n                \"eu-south-1\": { \"type\": \"string\" },\n                \"ap-northeast-3\": { \"type\": \"string\" },\n                \"af-south-1\": { \"type\": \"string\" }\n              }\n            },\n            \"ComputeAL2ImageId\": {\n              \"type\": \"object\",\n              \"properties\": {\n                \"me-south-1\": { \"type\": \"string\" },\n                \"ap-east-1\": { \"type\": \"string\" },\n                \"ap-northeast-1\": { \"type\": \"string\" },\n                \"ap-northeast-2\": { \"type\": \"string\" },\n                \"ap-south-1\": { \"type\": \"string\" },\n                \"ap-southeast-1\": { \"type\": \"string\" },\n                \"ap-southeast-2\": { \"type\": \"string\" },\n                \"ca-central-1\": { \"type\": \"string\" },\n                \"cn-north-1\": { \"type\": \"string\" },\n                \"cn-northwest-1\": { \"type\": \"string\" },\n                \"eu-central-1\": { \"type\": \"string\" },\n                \"eu-north-1\": { \"type\": \"string\" },\n                \"eu-west-1\": { \"type\": \"string\" },\n                \"eu-west-2\": { \"type\": \"string\" },\n                \"eu-west-3\": { \"type\": \"string\" },\n                \"sa-east-1\": { \"type\": \"string\" },\n                \"us-east-1\": { \"type\": \"string\" },\n                \"us-east-2\": { \"type\": \"string\" },\n                \"us-gov-west-1\": { \"type\": \"string\" },\n                \"us-gov-east-1\": { \"type\": \"string\" },\n                \"us-west-1\": { \"type\": \"string\" },\n                \"us-west-2\": { \"type\": \"string\" },\n                \"eu-south-1\": { \"type\": \"string\" },\n                \"ap-northeast-3\": { \"type\": \"string\" },\n                \"af-south-1\": { \"type\": \"string\" }\n              }\n            }\n          }\n        }\n      }\n    }',
        },
        {
          Type: 'JSON_SCHEMA',
          Content: '{\n  \"$schema\": \"http://json-schema.org/draft-07/schema#\",\n  \"type\": \"string\"\n}',
        },
      ],
      LocationUri: 'hosted',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::HostedConfigurationVersion', {
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      ConfigurationProfileId: {
        Ref: 'MyConfigurationConfigurationProfileEE0ECA85',
      },
      Content: 'This is my content',
      ContentType: 'text/plain',
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration profile with ssm parameter', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const parameter = new StringParameter(stack, 'MyParameter', {
      stringValue: 'This is the content stored in ssm parameter',
      parameterName: 'my-parameter',
    });
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromParameter(parameter),
      versionNumber: '1',
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: {
        'Fn::Join': [
          '',
          [
            'arn:',
            { Ref: 'AWS::Partition' },
            ':ssm:',
            { Ref: 'AWS::Region' },
            ':',
            { Ref: 'AWS::AccountId' },
            ':parameter/',
            { Ref: 'MyParameter18BA547D' },
          ],
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: iam.Effect.ALLOW,
                Resource: {
                  'Fn::Join': [
                    '',
                    [
                      'arn:',
                      { Ref: 'AWS::Partition' },
                      ':ssm:',
                      { Ref: 'AWS::Region' },
                      ':',
                      { Ref: 'AWS::AccountId' },
                      ':parameter/',
                      { Ref: 'MyParameter18BA547D' },
                    ],
                  ],
                },
                Action: 'ssm:GetParameter',
              },
            ],
          },
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('configuration profile with ssm document', () => {
    const stack = new cdk.Stack();
    cdk.Validations.of(stack).acknowledge({
      id: 'CloudFormation-Validate::E3051',
      reason: 'Invalid SSM document',
    });
    const document = new CfnDocument(stack, 'MyDocument', {
      content: {
        mainSteps: [
          {
            action: 'aws:runShellScript',
          },
        ],
      },
      name: 'TestDocumentName',
    });
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromCfnDocument(document),
      versionNumber: '1',
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: {
        'Fn::Join': [
          '',
          [
            'ssm-document://',
            { Ref: 'MyDocument' },
          ],
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: iam.Effect.ALLOW,
                Resource: {
                  'Fn::Join': [
                    '',
                    [
                      'arn:',
                      { Ref: 'AWS::Partition' },
                      ':ssm:',
                      { Ref: 'AWS::Region' },
                      ':',
                      { Ref: 'AWS::AccountId' },
                      ':document/',
                      { Ref: 'MyDocument' },
                    ],
                  ],
                },
                Action: 'ssm:GetDocument',
              },
            ],
          },
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('configuration profile with s3 object', () => {
    const stack = new cdk.Stack();
    const bucket = new Bucket(stack, 'MyBucket', {
      bucketName: 'bucket',
    });
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromBucket(bucket, 'hello/file.txt'),
      versionNumber: '1',
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: {
        'Fn::Join': [
          '',
          [
            's3://',
            { Ref: 'MyBucketF68F3FF0' },
            '/hello/file.txt',
          ],
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: iam.Effect.ALLOW,
                Resource: {
                  'Fn::Join': [
                    '',
                    [
                      'arn:',
                      { Ref: 'AWS::Partition' },
                      ':s3:::',
                      { Ref: 'MyBucketF68F3FF0' },
                      '/hello/file.txt',
                    ],
                  ],
                },
                Action: [
                  's3:GetObject',
                  's3:GetObjectMetadata',
                  's3:GetObjectVersion',
                ],
              },
              {
                Effect: iam.Effect.ALLOW,
                Resource: {
                  'Fn::Join': [
                    '',
                    [
                      'arn:',
                      { Ref: 'AWS::Partition' },
                      ':s3:::',
                      { Ref: 'MyBucketF68F3FF0' },
                    ],
                  ],
                },
                Action: [
                  's3:GetBucketLocation',
                  's3:GetBucketVersioning',
                  's3:ListBucket',
                  's3:ListBucketVersions',
                ],
              },
              {
                Effect: iam.Effect.ALLOW,
                Resource: '*',
                Action: 's3:ListAllMyBuckets',
              },
            ],
          },
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('configuration profile with codepipeline', () => {
    const stack = new cdk.Stack();
    const bucket = new Bucket(stack, 'MyBucket');
    const sourceAction = new S3SourceAction({
      actionName: 'Source',
      bucket: bucket,
      bucketKey: 'hello/world/codepipeline.txt',
      output: new Artifact('SourceOutput'),
    });
    const deployAction = new S3DeployAction({
      actionName: 'Deploy',
      input: Artifact.artifact('SourceOutput'),
      bucket: bucket,
      extract: true,
    });
    const pipeline = new Pipeline(stack, 'MyPipeline', {
      stages: [
        {
          stageName: 'beta',
          actions: [sourceAction],
        },
        {
          stageName: 'prod',
          actions: [deployAction],
        },
      ],
    });
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromPipeline(pipeline),
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: {
        'Fn::Join': [
          '',
          [
            'codepipeline://',
            { Ref: 'MyPipelineAED38ECF' },
          ],
        ],
      },
    });

    Template.fromStack(stack).resourceCountIs('AWS::IAM::Role', 3);
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 3);
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 0);
  });

  test('configuration profile with secretsmanager', () => {
    const stack = new cdk.Stack();
    const secret = new Secret(stack, 'MySecret', {
      secretStringValue: cdk.SecretValue.unsafePlainText('This is the content stored in secrets manager'),
      secretName: 'secret',
    });
    Object.defineProperty(secret, 'secretArn', {
      value: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
    });
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromSecret(secret),
      versionNumber: '1',
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: iam.Effect.ALLOW,
                Resource: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
                Action: 'secretsmanager:GetSecretValue',
              },
            ],
          },
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('configuration profile with secretsmanager and kms', () => {
    const stack = new cdk.Stack();
    const key = new Key(stack, 'MyKey');
    const secret = new Secret(stack, 'MySecret', {
      secretStringValue: cdk.SecretValue.unsafePlainText('This is the content stored in secrets manager'),
      secretName: 'secret',
      encryptionKey: key,
    });
    Object.defineProperty(secret, 'secretArn', {
      value: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
    });
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MyConfiguration', {
      name: 'TestConfigProfile',
      location: ConfigurationSource.fromSecret(secret),
      versionNumber: '1',
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      deployTo: [app.addEnvironment('Environment')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'TestConfigProfile',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      LocationUri: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: iam.Effect.ALLOW,
                Resource: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-secret',
                Action: 'secretsmanager:GetSecretValue',
              },
              {
                Effect: iam.Effect.ALLOW,
                Resource: {
                  'Fn::GetAtt': ['MyKey6AB29FA6', 'Arn'],
                },
                Action: 'kms:Decrypt',
              },
            ],
          },
          PolicyName: 'AllowAppConfigReadFromSourcePolicy',
        },
      ],
    });
    Template.fromStack(stack).resourceCountIs('AWS::AppConfig::Deployment', 1);
  });

  test('hosted configuration profile with customer managed key', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const kmsKey = new Key(stack, 'MyKey');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      content: ConfigurationContent.fromInlineText('This is my content'),
      application: app,
      deploymentStrategy: new DeploymentStrategy(stack, 'MyDeploymentStrategy', {
        rolloutStrategy: RolloutStrategy.linear({
          growthFactor: 15,
          deploymentDuration: cdk.Duration.minutes(30),
        }),
      }),
      kmsKey,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ConfigurationProfile', {
      Name: 'MyHostedConfig',
      ApplicationId: {
        Ref: 'MyAppConfigB4B63E75',
      },
      KmsKeyIdentifier: stack.resolve(kmsKey.keyArn),
    });
  });
});

describe('AWS AppConfig invoke permission for a Lambda validator', () => {
  function createFunction(scope: cdk.Stack) {
    return new lambda.Function(scope, 'MyValidatorFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
  }

  function logicalIdOf(template: Template, type: string, idPrefix: string) {
    const ids = Object.keys(template.findResources(type)).filter((id) => id.startsWith(idPrefix));
    expect(ids).toHaveLength(1);
    return ids[0];
  }

  function profileArnOf(template: Template, profileIdPrefix: string) {
    return {
      'Fn::Join': [
        '',
        [
          'arn:',
          { Ref: 'AWS::Partition' },
          ':appconfig:',
          { Ref: 'AWS::Region' },
          ':',
          { Ref: 'AWS::AccountId' },
          ':application/',
          { Ref: logicalIdOf(template, 'AWS::AppConfig::Application', 'MyAppConfig') },
          '/configurationprofile/',
          { Ref: logicalIdOf(template, 'AWS::AppConfig::ConfigurationProfile', profileIdPrefix) },
        ],
      ],
    };
  }

  function expectedPermission(template: Template, profileIdPrefix: string) {
    return Match.objectEquals({
      Action: 'lambda:InvokeFunction',
      FunctionName: { 'Fn::GetAtt': [logicalIdOf(template, 'AWS::Lambda::Function', 'MyValidatorFunction'), 'Arn'] },
      Principal: 'appconfig.amazonaws.com',
      SourceAccount: { Ref: 'AWS::AccountId' },
      SourceArn: profileArnOf(template, profileIdPrefix),
    });
  }

  test('lets AWS AppConfig invoke the function only for the hosted configuration profile that uses it', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [LambdaValidator.fromFunction(createFunction(stack))],
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission(template, 'MyHostedConfigConfigurationProfile'));
  });

  test('lets AWS AppConfig invoke the function only for the sourced configuration profile that uses it', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new SourcedConfiguration(stack, 'MySourcedConfig', {
      application: app,
      location: ConfigurationSource.fromBucket(new Bucket(stack, 'MyBucket'), 'path/to/object'),
      validators: [LambdaValidator.fromFunction(createFunction(stack))],
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission(template, 'MySourcedConfig'));
  });

  test('adds one permission per configuration profile that uses the function', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const validator = LambdaValidator.fromFunction(createFunction(stack));
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [validator],
    });
    new HostedConfiguration(stack, 'MyOtherHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my other content'),
      validators: [validator],
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 2);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission(template, 'MyHostedConfigConfigurationProfile'));
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission(template, 'MyOtherHostedConfigConfigurationProfile'));
  });

  test('adds one permission for a Lambda validator listed twice', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const validator = LambdaValidator.fromFunction(createFunction(stack));
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [validator, validator],
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission(template, 'MyHostedConfigConfigurationProfile'));
  });

  test('adds no resource policy to the function when no configuration profile uses the validator', () => {
    const stack = new cdk.Stack();
    LambdaValidator.fromFunction(createFunction(stack));

    Template.fromStack(stack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('adds no resource policy to the function for a Lambda validator that is not created from the function', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [{ type: ValidatorType.LAMBDA, content: createFunction(stack).functionArn }],
    });

    Template.fromStack(stack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('starts deployments after the permission', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const env = app.addEnvironment('MyEnvironment');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [LambdaValidator.fromFunction(createFunction(stack))],
      deployTo: [env],
    });

    const template = Template.fromStack(stack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    const deployments = Object.values(template.findResources('AWS::AppConfig::Deployment'));
    expect(deployments).toHaveLength(1);
    expect(deployments[0].DependsOn).toEqual(expect.arrayContaining(permissionIds));
  });

  test('creates the hosted configuration version without waiting for the permission', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyAppConfig');
    const env = app.addEnvironment('MyEnvironment');
    new HostedConfiguration(stack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [LambdaValidator.fromFunction(createFunction(stack))],
      deployTo: [env],
    });

    const template = Template.fromStack(stack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    const versions = Object.values(template.findResources('AWS::AppConfig::HostedConfigurationVersion'));
    expect(versions).toHaveLength(1);
    expect(versions[0].DependsOn ?? []).not.toEqual(expect.arrayContaining(permissionIds));
    const deployments = Object.values(template.findResources('AWS::AppConfig::Deployment'));
    expect(deployments).toHaveLength(1);
    expect(deployments[0].DependsOn).toEqual(expect.arrayContaining(permissionIds));
  });

  test('places the permission in the stack of the configuration profile', () => {
    const cdkApp = new cdk.App();
    const functionStack = new cdk.Stack(cdkApp, 'FunctionStack');
    const configStack = new cdk.Stack(cdkApp, 'ConfigStack');
    const app = new Application(configStack, 'MyAppConfig');
    new HostedConfiguration(configStack, 'MyHostedConfig', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content'),
      validators: [LambdaValidator.fromFunction(createFunction(functionStack))],
    });

    const configTemplate = Template.fromStack(configStack);
    configTemplate.resourceCountIs('AWS::Lambda::Permission', 1);
    configTemplate.hasResourceProperties('AWS::Lambda::Permission', {
      SourceAccount: { Ref: 'AWS::AccountId' },
      SourceArn: profileArnOf(configTemplate, 'MyHostedConfigConfigurationProfile'),
    });
    Template.fromStack(functionStack).resourceCountIs('AWS::Lambda::Permission', 0);
  });
});
