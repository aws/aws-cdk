import { Construct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import { EventBus } from '../../aws-events';
import { Effect, Role, ServicePrincipal } from '../../aws-iam';
import * as lambda from '../../aws-lambda';
import { Bucket } from '../../aws-s3';
import { Topic } from '../../aws-sns';
import { Queue } from '../../aws-sqs';
import * as cdk from '../../core';
import {
  Action,
  ActionPoint,
  Application,
  ConfigurationContent,
  Environment,
  Extension,
  HostedConfiguration,
  LambdaValidator,
  Parameter,
  LambdaDestination,
  SqsDestination,
  SnsDestination,
  EventBridgeDestination,
} from '../lib';

describe('extension', () => {
  test('simple extension with lambda', () => {
    const stack = new cdk.Stack();
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
            ActionPoint.ON_DEPLOYMENT_ROLLED_BACK,
            ActionPoint.AT_DEPLOYMENT_TICK,
          ],
          eventDestination: new LambdaDestination(func),
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: { 'Fn::GetAtt': ['MyFunction3BAA72D1', 'Arn'] },
          },
        ],
        ON_DEPLOYMENT_ROLLED_BACK: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: { 'Fn::GetAtt': ['MyFunction3BAA72D1', 'Arn'] },
          },
        ],
        AT_DEPLOYMENT_TICK: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: { 'Fn::GetAtt': ['MyFunction3BAA72D1', 'Arn'] },
          },
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: Effect.ALLOW,
                Resource: { 'Fn::GetAtt': ['MyFunction3BAA72D1', 'Arn'] },
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('simple extension with two lambdas', () => {
    const stack = new cdk.Stack();
    const func1 = new lambda.Function(stack, 'MyFunction1', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    const func2 = new lambda.Function(stack, 'MyFunction2', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    Object.defineProperty(func1, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
    });
    Object.defineProperty(func2, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-diff-function',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
          ],
          eventDestination: new LambdaDestination(func1),
        }),
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_ROLLED_BACK,
          ],
          eventDestination: new LambdaDestination(func2),
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
          },
        ],
        ON_DEPLOYMENT_ROLLED_BACK: [
          {
            Name: 'MyExtension-1',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRoleBE614F182C70A', 'Arn'] },
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-diff-function',
          },
        ],
      },
    });
    Template.fromStack(stack).resourcePropertiesCountIs('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    }, 1);
    Template.fromStack(stack).resourcePropertiesCountIs('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:lambda:us-east-1:123456789012:function:my-diff-function',
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    }, 1);
  });

  test('extension with all props using lambda', () => {
    const stack = new cdk.Stack();
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    Object.defineProperty(func, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
    });
    const appconfig = new Application(stack, 'MyApplication', {
      applicationName: 'MyApplication',
    });
    const ext = new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
          ],
          eventDestination: new LambdaDestination(func),
        }),
      ],
      extensionName: 'TestExtension',
      description: 'This is my extension',
      parameters: [
        Parameter.required('testVariable', 'hello'),
        Parameter.notRequired('testNotRequiredVariable'),
      ],
      latestVersionNumber: 1,
    });
    appconfig.addExtension(ext);

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'TestExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'TestExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRoleCA98491716207', 'Arn'] },
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
          },
        ],
      },
      Description: 'This is my extension',
      Parameters: {
        testVariable: { Required: true },
        testNotRequiredVariable: { Required: false },
      },
      LatestVersionNumber: 1,
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ExtensionAssociation', {
      ExtensionIdentifier: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'Id'],
      },
      ExtensionVersionNumber: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'VersionNumber'],
      },
      Parameters: {
        testVariable: 'hello',
      },
      ResourceIdentifier: {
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
            { Ref: 'MyApplication5C63EC1D' },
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
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('extension with queue', () => {
    const stack = new cdk.Stack();
    const queue = new Queue(stack, 'MyQueue');
    Object.defineProperty(queue, 'queueArn', {
      value: 'arn:aws:sqs:us-east-1:123456789012:my-queue',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_ROLLED_BACK,
          ],
          eventDestination: new SqsDestination(queue),
          name: 'ActionTestName',
          description: 'This is my action description',
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_ROLLED_BACK: [
          {
            Description: 'This is my action description',
            Name: 'ActionTestName',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole76B022BC4F2BC', 'Arn'] },
            Uri: 'arn:aws:sqs:us-east-1:123456789012:my-queue',
          },
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:sqs:us-east-1:123456789012:my-queue',
                Action: 'sqs:SendMessage',
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('extension with topic', () => {
    const stack = new cdk.Stack();
    const topic = new Topic(stack, 'MyTopic');
    Object.defineProperty(topic, 'topicArn', {
      value: 'arn:aws:sns:us-east-1:123456789012:my-topic',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_BAKING,
          ],
          eventDestination: new SnsDestination(topic),
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_BAKING: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: 'arn:aws:sns:us-east-1:123456789012:my-topic',
          },
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      Policies: [
        {
          PolicyDocument: {
            Statement: [
              {
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:sns:us-east-1:123456789012:my-topic',
                Action: 'sns:Publish',
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('extension with bus', () => {
    const stack = new cdk.Stack();
    const bus = new EventBus(stack, 'MyEventBus');
    Object.defineProperty(bus, 'eventBusArn', {
      value: 'arn:aws:events:us-east-1:123456789012:event-bus/aws.partner/PartnerName/acct1/repo1',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_BAKING,
          ],
          eventDestination: new EventBridgeDestination(bus),
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_BAKING: [
          {
            Name: 'MyExtension-0',
            Uri: 'arn:aws:events:us-east-1:123456789012:event-bus/aws.partner/PartnerName/acct1/repo1',
          },
        ],
      },
    });
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Role', 0);
  });

  test('extension with associated environment', () => {
    const stack = new cdk.Stack();
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    Object.defineProperty(func, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
    });
    const app = new Application(stack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    const ext = new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
          ],
          eventDestination: new LambdaDestination(func),
        }),
      ],
    });
    env.addExtension(ext);

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
          },
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ExtensionAssociation', {
      ExtensionIdentifier: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'Id'],
      },
      ExtensionVersionNumber: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'VersionNumber'],
      },
      ResourceIdentifier: {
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
            { Ref: 'MyApplication5C63EC1D' },
            '/environment/',
            { Ref: 'MyApplicationMyEnvironment10D94356' },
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
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('extension with associated configuration profile', () => {
    const stack = new cdk.Stack();
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    Object.defineProperty(func, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
    });
    const app = new Application(stack, 'MyApplication');
    const configProfile = new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineJson('This is my content.'),
    });
    const ext = new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
          ],
          eventDestination: new LambdaDestination(func),
        }),
      ],
    });
    configProfile.addExtension(ext);

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'MyExtension-0',
            RoleArn: { 'Fn::GetAtt': ['MyExtensionRole467D6FCDEEFA5', 'Arn'] },
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
          },
        ],
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::ExtensionAssociation', {
      ExtensionIdentifier: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'Id'],
      },
      ExtensionVersionNumber: {
        'Fn::GetAtt': ['MyExtension89A915D0', 'VersionNumber'],
      },
      ResourceIdentifier: {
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
            { Ref: 'MyApplication5C63EC1D' },
            '/configurationprofile/',
            { Ref: 'MyConfigurationConfigurationProfileEE0ECA85' },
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
                Effect: Effect.ALLOW,
                Resource: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
                Action: [
                  'lambda:InvokeFunction',
                  'lambda:InvokeAsync',
                ],
              },
            ],
          },
          PolicyName: 'AllowAppConfigInvokeExtensionEventSourcePolicy',
        },
      ],
    });
  });

  test('extension with execution role', () => {
    const stack = new cdk.Stack();
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
    Object.defineProperty(func, 'functionArn', {
      value: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
    });
    const role = new Role(stack, 'MyRole', {
      assumedBy: new ServicePrincipal('appconfig.amazonaws.com'),
    });
    Object.defineProperty(role, 'roleArn', {
      value: 'arn:iam::123456789012:role/my-role',
    });
    new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.ON_DEPLOYMENT_COMPLETE,
          ],
          eventDestination: new LambdaDestination(func),
          executionRole: role,
        }),
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::AppConfig::Extension', {
      Name: 'MyExtension',
      Actions: {
        ON_DEPLOYMENT_COMPLETE: [
          {
            Name: 'MyExtension-0',
            RoleArn: 'arn:iam::123456789012:role/my-role',
            Uri: 'arn:aws:lambda:us-east-1:123456789012:function:my-function',
          },
        ],
      },
    });
  });

  test('from extension arn', () => {
    const stack = new cdk.Stack();
    const extension = Extension.fromExtensionArn(stack, 'MyExtension',
      'arn:aws:appconfig:us-west-2:123456789012:extension/abc123/1');

    expect(extension.extensionId).toEqual('abc123');
    expect(extension.extensionVersionNumber).toEqual(1);
    expect(extension.env.account).toEqual('123456789012');
    expect(extension.env.region).toEqual('us-west-2');
  });

  test('from extension arn with no resource name', () => {
    const stack = new cdk.Stack();
    expect(() => {
      Extension.fromExtensionArn(stack, 'MyExtension',
        'arn:aws:appconfig:us-west-2:123456789012:extension/');
    }).toThrow('Missing required /$/{extensionId}//$/{extensionVersionNumber} from configuration profile ARN:');
  });

  test('from extension arn with no extension id', () => {
    const stack = new cdk.Stack();
    expect(() => {
      Extension.fromExtensionArn(stack, 'MyExtension',
        'arn:aws:appconfig:us-west-2:123456789012:extension//1');
    }).toThrow('Missing required parameters for extension ARN: format should be /$/{extensionId}//$/{extensionVersionNumber}');
  });

  test('from extension arn with no extension version number', () => {
    const stack = new cdk.Stack();
    expect(() => {
      Extension.fromExtensionArn(stack, 'MyExtension',
        'arn:aws:appconfig:us-west-2:123456789012:extension/abc123/');
    }).toThrow('Missing required parameters for extension ARN: format should be /$/{extensionId}//$/{extensionVersionNumber}');
  });

  test('from extension id', () => {
    const cdkApp = new cdk.App();
    const stack = new cdk.Stack(cdkApp, 'Stack', {
      env: {
        region: 'us-west-2',
        account: '123456789012',
      },
    });
    const extension = Extension.fromExtensionAttributes(stack, 'Extension', {
      extensionId: 'abc123',
      extensionVersionNumber: 1,
    });

    expect(extension.extensionId).toEqual('abc123');
    expect(extension.extensionVersionNumber).toEqual(1);
    expect(extension.env.account).toEqual('123456789012');
    expect(extension.env.region).toEqual('us-west-2');
  });
});

describe('AWS AppConfig invoke permission for a Lambda destination', () => {
  function createFunction(scope: Construct, id = 'MyFunction') {
    return new lambda.Function(scope, id, {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
    });
  }

  function createExtension(scope: Construct, func: lambda.IFunction, invokeWithoutExecutionRole: boolean) {
    return new Extension(scope, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [
            ActionPoint.PRE_CREATE_HOSTED_CONFIGURATION_VERSION,
            ActionPoint.PRE_START_DEPLOYMENT,
          ],
          eventDestination: new LambdaDestination(func),
          invokeWithoutExecutionRole,
        }),
      ],
    });
  }

  function lambdaActionWithoutExecutionRole(func: lambda.IFunction) {
    return new Action({
      actionPoints: [ActionPoint.PRE_CREATE_HOSTED_CONFIGURATION_VERSION],
      eventDestination: new LambdaDestination(func),
      invokeWithoutExecutionRole: true,
    });
  }

  function nestedStackDependsOn(parentTemplate: Template, nestedStack: cdk.NestedStack): string[] {
    const parentStack = cdk.Stack.of(nestedStack.nestedStackResource!);
    return parentTemplate.toJSON().Resources[parentStack.getLogicalId(nestedStack.nestedStackResource!)].DependsOn ?? [];
  }

  function acknowledgeNestedVersionNumberOutput(nestedStack: cdk.NestedStack) {
    cdk.Validations.of(nestedStack).acknowledge({
      id: 'CloudFormation-Validate::F6101',
      reason: 'The association in the parent stack reads the nested extension\'s integer VersionNumber through a string output',
    });
  }

  function logicalIdOf(template: Template, type: string, idPrefix: string) {
    const ids = Object.keys(template.findResources(type)).filter((id) => id.startsWith(idPrefix));
    expect(ids).toHaveLength(1);
    return ids[0];
  }

  function expectedPermission(funcLogicalId: string, associationLogicalId: string) {
    return Match.objectEquals({
      Action: 'lambda:InvokeFunction',
      FunctionName: { 'Fn::GetAtt': [funcLogicalId, 'Arn'] },
      Principal: 'appconfig.amazonaws.com',
      SourceAccount: { Ref: 'AWS::AccountId' },
      SourceArn: { 'Fn::GetAtt': [associationLogicalId, 'Arn'] },
    });
  }

  test('adds no resource policy to the function when the action uses an execution role', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    app.addExtension(createExtension(stack, func, false));
    app.onDeploymentStart(new LambdaDestination(func));

    Template.fromStack(stack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('adds no resource policy to the function when the extension is not associated', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    createExtension(stack, func, true);

    Template.fromStack(stack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('lets AWS AppConfig invoke the function only for the extension association, when the action has no execution role', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    app.addExtension(createExtension(stack, func, true));

    const template = Template.fromStack(stack);
    const associationId = logicalIdOf(template, 'AWS::AppConfig::ExtensionAssociation', 'MyApplication');
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission('MyFunction3BAA72D1', associationId));
  });

  test('adds one permission per extension association that uses the function', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    const config = new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });
    const extension = createExtension(stack, func, true);
    app.addExtension(extension);
    env.addExtension(extension);
    config.addExtension(extension);

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 3);
    for (const associationScope of ['MyApplicationAssociationResource', 'MyApplicationMyEnvironmentAssociationResource', 'MyConfigurationAssociationResource']) {
      const associationId = logicalIdOf(template, 'AWS::AppConfig::ExtensionAssociation', associationScope);
      template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission('MyFunction3BAA72D1', associationId));
    }
  });

  test('adds one permission per extension that uses the function on the same resource', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    app.addExtension(createExtension(new Construct(stack, 'First'), func, true));
    app.addExtension(createExtension(new Construct(stack, 'Second'), func, true));

    const template = Template.fromStack(stack);
    const associationIds = Object.keys(template.findResources('AWS::AppConfig::ExtensionAssociation'));
    expect(associationIds).toHaveLength(2);
    template.resourceCountIs('AWS::Lambda::Permission', 2);
    for (const associationId of associationIds) {
      template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission('MyFunction3BAA72D1', associationId));
    }
  });

  test('adds one permission for two actions of an extension that use the same function', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    app.addExtension(new Extension(stack, 'MyExtension', {
      actions: [
        new Action({
          actionPoints: [ActionPoint.PRE_CREATE_HOSTED_CONFIGURATION_VERSION],
          eventDestination: new LambdaDestination(func),
          invokeWithoutExecutionRole: true,
        }),
        new Action({
          actionPoints: [ActionPoint.PRE_START_DEPLOYMENT],
          eventDestination: new LambdaDestination(func),
          invokeWithoutExecutionRole: true,
        }),
      ],
    }));

    const template = Template.fromStack(stack);
    const associationId = logicalIdOf(template, 'AWS::AppConfig::ExtensionAssociation', 'MyApplication');
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission('MyFunction3BAA72D1', associationId));
  });

  test('adds the permission for an imported extension whose actions are given', () => {
    const stack = new cdk.Stack();
    const func = createFunction(stack);
    const app = new Application(stack, 'MyApplication');
    app.addExtension(Extension.fromExtensionAttributes(stack, 'ImportedExtension', {
      extensionId: 'abc123',
      extensionVersionNumber: 1,
      actions: [
        new Action({
          actionPoints: [ActionPoint.ON_DEPLOYMENT_START],
          eventDestination: new LambdaDestination(func),
          invokeWithoutExecutionRole: true,
        }),
      ],
    }));

    const template = Template.fromStack(stack);
    const associationId = logicalIdOf(template, 'AWS::AppConfig::ExtensionAssociation', 'MyApplication');
    template.resourceCountIs('AWS::Lambda::Permission', 1);
    template.hasResourceProperties('AWS::Lambda::Permission', expectedPermission('MyFunction3BAA72D1', associationId));
  });

  test('creates hosted configuration versions and deployments after the permissions of their application, environment and configuration', () => {
    const stack = new cdk.Stack();
    const app = new Application(stack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    const config = new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });
    app.addExtension(createExtension(new Construct(stack, 'ForApplication'), createFunction(stack, 'AppFunction'), true));
    env.addExtension(createExtension(new Construct(stack, 'ForEnvironment'), createFunction(stack, 'EnvFunction'), true));
    config.addExtension(createExtension(new Construct(stack, 'ForConfiguration'), createFunction(stack, 'ConfigFunction'), true));

    const template = Template.fromStack(stack);
    const permissionOf = (funcPrefix: string) => {
      const ids = Object.entries(template.findResources('AWS::Lambda::Permission'))
        .filter(([, resource]) => resource.Properties.FunctionName['Fn::GetAtt'][0].startsWith(funcPrefix))
        .map(([id]) => id);
      expect(ids).toHaveLength(1);
      return ids[0];
    };
    const appPermission = permissionOf('AppFunction');
    const envPermission = permissionOf('EnvFunction');
    const configPermission = permissionOf('ConfigFunction');

    const dependsOnOf = (type: string) => {
      const resources = Object.values(template.findResources(type));
      expect(resources).toHaveLength(1);
      return resources[0].DependsOn;
    };
    expect(dependsOnOf('AWS::AppConfig::HostedConfigurationVersion')).toEqual(expect.arrayContaining([appPermission, configPermission]));
    expect(dependsOnOf('AWS::AppConfig::Deployment')).toEqual(expect.arrayContaining([appPermission, envPermission, configPermission]));
  });

  test('places the permission in the stack of the extension association', () => {
    const cdkApp = new cdk.App();
    const functionStack = new cdk.Stack(cdkApp, 'FunctionStack');
    const appStack = new cdk.Stack(cdkApp, 'AppStack');
    const func = createFunction(functionStack);
    const app = new Application(appStack, 'MyApplication');
    app.addExtension(createExtension(appStack, func, true));

    const appTemplate = Template.fromStack(appStack);
    const associationId = logicalIdOf(appTemplate, 'AWS::AppConfig::ExtensionAssociation', 'MyApplication');
    appTemplate.resourceCountIs('AWS::Lambda::Permission', 1);
    appTemplate.hasResourceProperties('AWS::Lambda::Permission', {
      SourceArn: { 'Fn::GetAtt': [associationId, 'Arn'] },
    });
    Template.fromStack(functionStack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('places the permission of an imported extension in the stack of the extension association, and the configuration there waits for it', () => {
    const cdkApp = new cdk.App();
    const functionStack = new cdk.Stack(cdkApp, 'FunctionStack');
    const appStack = new cdk.Stack(cdkApp, 'AppStack');
    const func = createFunction(functionStack);
    const app = new Application(appStack, 'MyApplication');
    // the validator's permission is in the application's stack too, so that stack depends on the function's stack
    new HostedConfiguration(appStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      validators: [LambdaValidator.fromFunction(func)],
    });
    app.addExtension(Extension.fromExtensionAttributes(appStack, 'ImportedExtension', {
      extensionId: 'abc123',
      extensionVersionNumber: 1,
      actions: [lambdaActionWithoutExecutionRole(func)],
    }));

    const appTemplate = Template.fromStack(appStack);
    const associationId = logicalIdOf(appTemplate, 'AWS::AppConfig::ExtensionAssociation', 'MyApplication');
    const associationPermissionIds = Object.entries(appTemplate.findResources('AWS::Lambda::Permission'))
      .filter(([, resource]) => resource.Properties.SourceArn['Fn::GetAtt']?.[0] === associationId)
      .map(([id]) => id);
    expect(associationPermissionIds).toHaveLength(1);
    const versions = Object.values(appTemplate.findResources('AWS::AppConfig::HostedConfigurationVersion'));
    expect(versions).toHaveLength(1);
    expect(versions[0].DependsOn).toEqual(expect.arrayContaining(associationPermissionIds));
    Template.fromStack(functionStack).resourceCountIs('AWS::Lambda::Permission', 0);
  });

  test('has no dependency cycle when the extension, its function and the configuration are in a nested stack of the application', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    acknowledgeNestedVersionNumberOutput(nestedStack);
    const app = new Application(parentStack, 'MyApplication');
    app.addExtension(createExtension(nestedStack, createFunction(nestedStack), true));
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });

    // synthesis fails on a dependency cycle
    Template.fromStack(parentStack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test('has no dependency cycle when the function and the configuration are in a nested stack of the application and the extension', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    const app = new Application(parentStack, 'MyApplication');
    app.addExtension(createExtension(parentStack, createFunction(nestedStack), true));
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });

    // synthesis fails on a dependency cycle
    Template.fromStack(parentStack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test('has no dependency cycle when the deployment, the extension and its function are in a nested stack of the environment', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    acknowledgeNestedVersionNumberOutput(nestedStack);
    const app = new Application(parentStack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    env.addExtension(createExtension(nestedStack, createFunction(nestedStack), true));
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });

    // synthesis fails on a dependency cycle
    Template.fromStack(parentStack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test('creates hosted configuration versions and deployments after the permissions in the same nested stack', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    const app = new Application(nestedStack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });
    app.addExtension(createExtension(nestedStack, createFunction(parentStack), true));

    const template = Template.fromStack(nestedStack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    for (const type of ['AWS::AppConfig::HostedConfigurationVersion', 'AWS::AppConfig::Deployment']) {
      const resources = Object.values(template.findResources(type));
      expect(resources).toHaveLength(1);
      expect(resources[0].DependsOn).toEqual(expect.arrayContaining(permissionIds));
    }
  });

  test.each([
    ['the parent stack', 1],
    ['the parent stack', 2],
    ['another stack', 1],
  ])('does not make the nested stack of a configuration wait for the permissions of the application and environment in its parent stack, with the function in %s and the configuration %d nested stacks below', (functionLocation, depth) => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const topNestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    let configStack: cdk.Stack = topNestedStack;
    for (let level = 2; level <= depth; level++) {
      configStack = new cdk.NestedStack(configStack, `NestedStack${level}`);
    }
    const func = createFunction(functionLocation === 'another stack' ? new cdk.Stack(cdkApp, 'FunctionStack') : parentStack);
    const app = new Application(parentStack, 'MyApplication');
    const env = app.addEnvironment('MyEnvironment');
    new HostedConfiguration(configStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });
    app.addExtension(createExtension(new Construct(parentStack, 'ForApplication'), func, true));
    env.addExtension(createExtension(new Construct(parentStack, 'ForEnvironment'), func, true));

    const template = Template.fromStack(parentStack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(2);
    for (const permissionId of permissionIds) {
      expect(nestedStackDependsOn(template, topNestedStack)).not.toContain(permissionId);
    }
  });

  test.each([
    ['the role of the function reads a bucket in the nested stack', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      new Bucket(nestedStack, 'MyBucket').grantRead(func);
      const app = new Application(parentStack, 'MyApplication');
      new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
      });
      app.addExtension(createExtension(parentStack, func, true));
    }],
    ['the function has the ID of the configuration profile in an environment variable', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      const app = new Application(parentStack, 'MyApplication');
      const config = new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
      });
      func.addEnvironment('PROFILE_ID', config.configurationProfileId);
      app.addExtension(createExtension(parentStack, func, true));
    }],
    ['the extension has another action that sends to a queue in the nested stack', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      const app = new Application(parentStack, 'MyApplication');
      new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
      });
      app.addExtension(new Extension(parentStack, 'MyExtension', {
        actions: [
          lambdaActionWithoutExecutionRole(func),
          new Action({
            actionPoints: [ActionPoint.ON_DEPLOYMENT_COMPLETE],
            eventDestination: new SqsDestination(new Queue(nestedStack, 'MyQueue')),
          }),
        ],
      }));
    }],
    ['an extension parameter of the application has the URL of a queue in the nested stack', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      const app = new Application(parentStack, 'MyApplication');
      new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
      });
      app.addExtension(new Extension(parentStack, 'MyExtension', {
        actions: [lambdaActionWithoutExecutionRole(func)],
        parameters: [Parameter.required('QueueUrl', new Queue(nestedStack, 'MyQueue').queueUrl)],
      }));
    }],
    ['an extension parameter of the environment has the URL of a queue in the nested stack', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      const app = new Application(parentStack, 'MyApplication');
      const env = app.addEnvironment('MyEnvironment');
      new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
        deployTo: [env],
      });
      env.addExtension(new Extension(parentStack, 'MyExtension', {
        actions: [lambdaActionWithoutExecutionRole(func)],
        parameters: [Parameter.required('QueueUrl', new Queue(nestedStack, 'MyQueue').queueUrl)],
      }));
    }],
    ['the application is imported with an ID from the nested stack', (parentStack: cdk.Stack, nestedStack: cdk.NestedStack) => {
      const func = createFunction(parentStack);
      const app = Application.fromApplicationId(parentStack, 'MyApplication', new Application(nestedStack, 'NestedApplication').applicationId);
      new HostedConfiguration(nestedStack, 'MyConfiguration', {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
      });
      app.addExtension(createExtension(parentStack, func, true));
    }],
  ])('has no dependency cycle when the configuration is in a nested stack below the application and %s', (_, createLayout) => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    createLayout(parentStack, nestedStack);

    // the unit tests validate templates strictly, so synthesis fails on a dependency cycle
    const template = Template.fromStack(parentStack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    expect(nestedStackDependsOn(template, nestedStack)).not.toContain(permissionIds[0]);
  });

  test.each(['application', 'environment'])('makes the nested stack of a configuration wait for the permission when the configuration depends on the %s', (owner) => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    const app = new Application(parentStack, 'MyApplication');
    const env = new Environment(parentStack, 'MyEnvironment', { application: app });
    const config = new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });
    const extensible = owner === 'application' ? app : env;
    extensible.addExtension(createExtension(parentStack, createFunction(parentStack), true));
    config.node.addDependency(extensible);

    const template = Template.fromStack(parentStack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    expect(nestedStackDependsOn(template, nestedStack)).toContain(permissionIds[0]);
  });

  test('has no dependency cycle when the extension and the configuration are in a nested stack of the application and the function', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(parentStack, 'NestedStack');
    acknowledgeNestedVersionNumberOutput(nestedStack);
    const app = new Application(parentStack, 'MyApplication');
    app.addExtension(createExtension(nestedStack, createFunction(parentStack), true));
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });

    // synthesis fails on a dependency cycle
    Template.fromStack(parentStack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test('has no dependency cycle when the function and the configuration are two nested stacks below the application', () => {
    const cdkApp = new cdk.App();
    const parentStack = new cdk.Stack(cdkApp, 'ParentStack');
    const nestedStack = new cdk.NestedStack(new cdk.NestedStack(parentStack, 'NestedStack'), 'NestedStack2');
    const app = new Application(parentStack, 'MyApplication');
    app.addExtension(createExtension(parentStack, createFunction(nestedStack), true));
    new HostedConfiguration(nestedStack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });

    // synthesis fails on a dependency cycle
    Template.fromStack(parentStack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test.each([
    ['fromApplicationArn', (scope: Construct) => Application.fromApplicationArn(scope, 'MyApplication', 'arn:aws:appconfig:us-east-1:123456789012:application/abc123')],
    ['fromApplicationId', (scope: Construct) => Application.fromApplicationId(scope, 'MyApplication', 'abc123')],
  ])('creates hosted configuration versions and deployments after the permissions of an application imported with %s', (_, importApplication) => {
    const stack = new cdk.Stack();
    const app = importApplication(stack);
    const env = new Environment(stack, 'MyEnvironment', { application: app });
    new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [env],
    });
    app.addExtension(createExtension(stack, createFunction(stack), true));

    const template = Template.fromStack(stack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    for (const type of ['AWS::AppConfig::HostedConfigurationVersion', 'AWS::AppConfig::Deployment']) {
      const resources = Object.values(template.findResources(type));
      expect(resources).toHaveLength(1);
      expect(resources[0].DependsOn).toEqual(expect.arrayContaining(permissionIds));
    }
  });

  const importTwoApplications = [
    ['fromApplicationArn', (scope: Construct, id: string, applicationId: string) => Application.fromApplicationArn(scope, id, `arn:aws:appconfig:us-east-1:123456789012:application/${applicationId}`)],
    ['fromApplicationId', (scope: Construct, id: string, applicationId: string) => Application.fromApplicationId(scope, id, applicationId)],
  ] as const;

  test.each(importTwoApplications)('creates the configurations of an application imported with %s after the permissions of that application only', (_, importApplication) => {
    const stack = new cdk.Stack();
    const appWithExtension = importApplication(stack, 'AppWithExtension', 'abc123');
    const otherApp = importApplication(stack, 'OtherApp', 'def456');
    for (const [id, app] of [['WithExtension', appWithExtension], ['Other', otherApp]] as const) {
      new HostedConfiguration(stack, `${id}Configuration`, {
        application: app,
        content: ConfigurationContent.fromInlineText('This is my content.'),
        deployTo: [new Environment(stack, `${id}Environment`, { application: app })],
      });
    }
    appWithExtension.addExtension(createExtension(stack, createFunction(stack), true));

    const template = Template.fromStack(stack);
    const permissionIds = Object.keys(template.findResources('AWS::Lambda::Permission'));
    expect(permissionIds).toHaveLength(1);
    for (const type of ['AWS::AppConfig::HostedConfigurationVersion', 'AWS::AppConfig::Deployment']) {
      const resources = template.findResources(type);
      expect(Object.keys(resources)).toHaveLength(2);
      for (const [logicalId, resource] of Object.entries(resources)) {
        if (logicalId.startsWith('WithExtension')) {
          expect(resource.DependsOn).toEqual(expect.arrayContaining(permissionIds));
        } else {
          expect(resource.DependsOn ?? []).not.toEqual(expect.arrayContaining(permissionIds));
        }
      }
    }
  });

  test.each(importTwoApplications)('has no dependency cycle when the function of an extension on an application imported with %s refers to a configuration of another application imported into the same scope', (_, importApplication) => {
    const stack = new cdk.Stack();
    const appWithExtension = importApplication(stack, 'AppWithExtension', 'abc123');
    const otherApp = importApplication(stack, 'OtherApp', 'def456');
    const config = new HostedConfiguration(stack, 'MyConfiguration', {
      application: otherApp,
      content: ConfigurationContent.fromInlineText('This is my content.'),
    });
    const func = new lambda.Function(stack, 'MyFunction', {
      runtime: lambda.Runtime.PYTHON_3_8,
      code: lambda.Code.fromInline('# dummy func'),
      handler: 'index.handler',
      environment: { CONFIGURATION_VERSION: config.versionNumber! },
    });
    appWithExtension.addExtension(createExtension(stack, func, true));

    // synthesis fails on a dependency cycle
    Template.fromStack(stack).resourceCountIs('AWS::Lambda::Permission', 1);
  });

  test('adds no permission and no dependency for a function in another account', () => {
    const stack = new cdk.Stack(undefined, 'Stack', { env: { account: '111111111111', region: 'us-east-1' } });
    const func = lambda.Function.fromFunctionArn(stack, 'ImportedFunction', 'arn:aws:lambda:us-east-1:222222222222:function:other');
    const app = new Application(stack, 'MyApplication');
    new HostedConfiguration(stack, 'MyConfiguration', {
      application: app,
      content: ConfigurationContent.fromInlineText('This is my content.'),
      deployTo: [app.addEnvironment('MyEnvironment')],
    });
    app.addExtension(createExtension(stack, func, true));

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Permission', 0);
    for (const type of ['AWS::AppConfig::HostedConfigurationVersion', 'AWS::AppConfig::Deployment']) {
      const resources = Object.values(template.findResources(type));
      expect(resources).toHaveLength(1);
      expect(resources[0].DependsOn).toBeUndefined();
    }
    Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp('addPermission\\(\\) has no effect'));
  });
});
