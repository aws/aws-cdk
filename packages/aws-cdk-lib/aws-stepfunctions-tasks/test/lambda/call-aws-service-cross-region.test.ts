import { Annotations, Match, Template } from '../../../assertions';
import * as iam from '../../../aws-iam';
import type { CfnFunction, IFunction } from '../../../aws-lambda';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as tasks from '../../lib';

const SHARED_FUNCTION_FLAG = { [cxapi.STEPFUNCTIONS_TASKS_CALL_AWS_SERVICE_CROSS_REGION_DEDICATED_FUNCTION]: false };

/** Logical ID of the only Lambda function in the stack. */
function handlerLogicalId(stack: cdk.Stack): string {
  const ids = Object.keys(Template.fromStack(stack).findResources('AWS::Lambda::Function'));
  expect(ids).toHaveLength(1);
  return ids[0];
}

/** A low-privilege and a high-privilege task, each in its own state machine. */
function addLowAndHighStateMachines(stack: cdk.Stack) {
  const lowTask = new tasks.CallAwsServiceCrossRegion(stack, 'GetCallerIdentity', {
    service: 'sts',
    action: 'getCallerIdentity',
    region: 'us-east-1',
    iamResources: ['*'],
  });
  const highTask = new tasks.CallAwsServiceCrossRegion(stack, 'PutRolePolicy', {
    service: 'iam',
    action: 'putRolePolicy',
    region: 'us-east-1',
    iamResources: ['arn:aws:iam::111122223333:role/Target'],
  });
  const low = new sfn.StateMachine(stack, 'LowStateMachine', { definitionBody: sfn.DefinitionBody.fromChainable(lowTask) });
  const high = new sfn.StateMachine(stack, 'HighStateMachine', { definitionBody: sfn.DefinitionBody.fromChainable(highTask) });
  return { lowTask, highTask, low, high };
}

describe('default tests', () => {
  let stack: cdk.Stack;

  beforeEach(() => {
    // GIVEN
    stack = new cdk.Stack();
  });

  test('CallAwsServiceCrossRegion task', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        parameters: {
          'Bucket': 'my-bucket',
          'Key.$': '$.key',
        },
        action: 'getObject',
        region: 'us-east-1',
        service: 's3',
      },
      Retry: [
        {
          ErrorEquals: [
            'Lambda.ClientExecutionTimeoutException',
            'Lambda.ServiceException',
            'Lambda.AWSLambdaException',
            'Lambda.SdkClientException',
          ],
          IntervalSeconds: 2,
          MaxAttempts: 6,
          BackoffRate: 2,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:getObject',
            Effect: 'Allow',
            Resource: '*',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('CallAwsServiceCrossRegion task - using JSONata', () => {
    // WHEN
    const task = tasks.CallAwsServiceCrossRegion.jsonata(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: '{% $key %}',
      },
      region: 'us-east-1',
      iamResources: ['*'],
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      QueryLanguage: 'JSONata',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Arguments: {
        parameters: {
          Bucket: 'my-bucket',
          Key: '{% $key %}',
        },
        action: 'getObject',
        region: 'us-east-1',
        service: 's3',
      },
      Retry: [
        {
          ErrorEquals: [
            'Lambda.ClientExecutionTimeoutException',
            'Lambda.ServiceException',
            'Lambda.AWSLambdaException',
            'Lambda.SdkClientException',
          ],
          IntervalSeconds: 2,
          MaxAttempts: 6,
          BackoffRate: 2,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:getObject',
            Effect: 'Allow',
            Resource: '*',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('with retryOnServiceExceptions disabled', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
      retryOnServiceExceptions: false,
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        parameters: {
          'Bucket': 'my-bucket',
          'Key.$': '$.key',
        },
        action: 'getObject',
        region: 'us-east-1',
        service: 's3',
      },
    });
  });

  test('with custom IAM action', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'ListBuckets', {
      service: 's3',
      action: 'listBuckets',
      iamResources: ['*'],
      region: 'us-east-1',
      iamAction: 's3:ListAllMyBuckets',
      retryOnServiceExceptions: false,
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        action: 'listBuckets',
        region: 'us-east-1',
        service: 's3',
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:ListAllMyBuckets',
            Effect: 'Allow',
            Resource: '*',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('parameters with camelCase', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetRestApi', {
      service: 'api-gateway',
      action: 'getRestApi',
      parameters: {
        restApiId: 'id',
      },
      region: 'us-east-1',
      iamResources: ['*'],
      retryOnServiceExceptions: false,
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        action: 'getRestApi',
        region: 'us-east-1',
        service: 'api-gateway',
        parameters: {
          restApiId: 'id',
        },
      },
    });
  });

  test('does not grant sts:AssumeRole when awsSdkCredentials is not specified', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      region: 'us-east-1',
      iamResources: ['*'],
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:getObject',
            Effect: 'Allow',
            Resource: '*',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('with awsSdkCredentials of a specified role', () => {
    // WHEN
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/example-role');
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRole(role),
      },
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        parameters: {
          'Bucket': 'my-bucket',
          'Key.$': '$.key',
        },
        action: 'getObject',
        region: 'us-east-1',
        service: 's3',
        assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
      },
      Retry: [
        {
          ErrorEquals: [
            'Lambda.ClientExecutionTimeoutException',
            'Lambda.ServiceException',
            'Lambda.AWSLambdaException',
            'Lambda.SdkClientException',
          ],
          IntervalSeconds: 2,
          MaxAttempts: 6,
          BackoffRate: 2,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:getObject',
            Effect: 'Allow',
            Resource: '*',
          },
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Resource: 'arn:aws:iam::123456789012:role/example-role',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('with awsSdkCredentials of json expression roleArn', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRoleArnJsonPath('$.Input.RoleArn'),
      },
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Parameters: {
        'parameters': {
          'Bucket': 'my-bucket',
          'Key.$': '$.key',
        },
        'action': 'getObject',
        'region': 'us-east-1',
        'service': 's3',
        'assumeRoleArn.$': '$.Input.RoleArn',
      },
      Retry: [
        {
          ErrorEquals: [
            'Lambda.ClientExecutionTimeoutException',
            'Lambda.ServiceException',
            'Lambda.AWSLambdaException',
            'Lambda.SdkClientException',
          ],
          IntervalSeconds: 2,
          MaxAttempts: 6,
          BackoffRate: 2,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 's3:getObject',
            Effect: 'Allow',
            Resource: '*',
          },
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Resource: '*',
          },
        ],
        Version: '2012-10-17',
      },
    });
  });

  test('warns when awsSdkCredentials role is resolved from the state input', () => {
    // WHEN
    new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRoleArnJsonPath('$.Input.RoleArn'),
      },
    });

    // THEN
    Annotations.fromStack(stack).hasWarning('/Default/GetObject', Match.stringLikeRegexp(
      'controlled at runtime by whoever starts the execution, so they choose which role the Lambda assumes',
    ));
  });

  test('does not warn when awsSdkCredentials role is a specific role', () => {
    // WHEN
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/example-role');
    new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRole(role),
      },
    });

    // THEN
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('crossRegionAssumeRoleRuntimeRole'));
  });

  test('with awsSdkCredentials of a specified role, using JSONata', () => {
    // WHEN
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/example-role');
    const task = tasks.CallAwsServiceCrossRegion.jsonata(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: '{% $key %}',
      },
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRole(role),
      },
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      QueryLanguage: 'JSONata',
      Resource: {
        'Fn::GetAtt': [
          handlerLogicalId(stack),
          'Arn',
        ],
      },
      End: true,
      Arguments: {
        parameters: {
          Bucket: 'my-bucket',
          Key: '{% $key %}',
        },
        action: 'getObject',
        region: 'us-east-1',
        service: 's3',
        assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
      },
      Retry: [
        {
          ErrorEquals: [
            'Lambda.ClientExecutionTimeoutException',
            'Lambda.ServiceException',
            'Lambda.AWSLambdaException',
            'Lambda.SdkClientException',
          ],
          IntervalSeconds: 2,
          MaxAttempts: 6,
          BackoffRate: 2,
        },
      ],
    });
  });

  test('throws when awsSdkCredentials with TaskRole.fromRoleArnJsonPath is used with JSONata', () => {
    // WHEN
    const task = tasks.CallAwsServiceCrossRegion.jsonata(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: '{% $key %}',
      },
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRoleArnJsonPath('$.Input.RoleArn'),
      },
    });

    // THEN
    expect(() => new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    })).toThrow(
      'awsSdkCredentials created with TaskRole.fromRoleArnJsonPath() cannot be used with the JSONata query language, use TaskRole.fromRole() instead',
    );
  });

  test('throws when awsSdkCredentials with TaskRole.fromRoleArnJsonPath is used in a JSONata state machine', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRoleArnJsonPath('$.Input.RoleArn'),
      },
    });

    // THEN
    expect(() => new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
      queryLanguage: sfn.QueryLanguage.JSONATA,
    })).toThrow(
      'awsSdkCredentials created with TaskRole.fromRoleArnJsonPath() cannot be used with the JSONata query language, use TaskRole.fromRole() instead',
    );
  });

  test('throws with invalid integration pattern', () => {
    expect(() => new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      integrationPattern: sfn.IntegrationPattern.RUN_JOB,
      service: 's3',
      action: 'getObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
    })).toThrow(/The RUN_JOB integration pattern is not supported for CallAwsService/);
  });

  test('throws if action is not camelCase', () => {
    expect(() => new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'GetObject',
      parameters: {
        Bucket: 'my-bucket',
        Key: sfn.JsonPath.stringAt('$.key'),
      },
      region: 'us-east-1',
      iamResources: ['*'],
    })).toThrow(/action must be camelCase, got: GetObject/);
  });

  test('integrationPattern is WAIT_FOR_TASK_TOKEN', () => {
    // WHEN
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'StartExecution', {
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      service: 'sfn',
      action: 'startExecution',
      region: 'us-east-1',
      parameters: {
        StateMachineArn: 'dummy-arn',
        Input: sfn.TaskInput.fromObject({
          taskToken: sfn.JsonPath.taskToken,
          payload: sfn.JsonPath.stringAt('$.payload'),
        }),
      },
      iamResources: ['*'],
    });
    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [handlerLogicalId(stack), 'Arn'],
        },
        Payload: {
          action: 'startExecution',
          parameters: {
            Input: {
              type: 1,
              value: {
                'payload.$': '$.payload',
                'taskToken.$': '$$.Task.Token',
              },
            },
            StateMachineArn: 'dummy-arn',
          },
          region: 'us-east-1',
          service: 'sfn',
        },
      },
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke.waitForTaskToken',
          ],
        ],
      },
      Retry: [
        {
          BackoffRate: 2,
          ErrorEquals: ['Lambda.ClientExecutionTimeoutException', 'Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException'],
          IntervalSeconds: 2,
          MaxAttempts: 6,
        },
      ],
      Type: 'Task',
    });
  });

  test('integrationPattern is WAIT_FOR_TASK_TOKEN with awsSdkCredentials', () => {
    // WHEN
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/example-role');
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'StartExecution', {
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      service: 'sfn',
      action: 'startExecution',
      region: 'us-east-1',
      parameters: {
        StateMachineArn: 'dummy-arn',
        Input: sfn.TaskInput.fromObject({
          taskToken: sfn.JsonPath.taskToken,
          payload: sfn.JsonPath.stringAt('$.payload'),
        }),
      },
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRole(role),
      },
    });
    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [handlerLogicalId(stack), 'Arn'],
        },
        Payload: {
          action: 'startExecution',
          parameters: {
            Input: {
              type: 1,
              value: {
                'payload.$': '$.payload',
                'taskToken.$': '$$.Task.Token',
              },
            },
            StateMachineArn: 'dummy-arn',
          },
          region: 'us-east-1',
          service: 'sfn',
          assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
        },
      },
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke.waitForTaskToken',
          ],
        ],
      },
      Retry: [
        {
          BackoffRate: 2,
          ErrorEquals: ['Lambda.ClientExecutionTimeoutException', 'Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException'],
          IntervalSeconds: 2,
          MaxAttempts: 6,
        },
      ],
      Type: 'Task',
    });
  });
});

describe('feature tests', () => {
  describe('can pass additional IAM statements', () => {
    test('@aws-cdk/aws-lambda:createNewPoliciesWithAddToRolePolicy enabled', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.LAMBDA_CREATE_NEW_POLICIES_WITH_ADDTOROLEPOLICY]: true,
        },
      });
      const stack = new cdk.Stack(app);

      // WHEN
      const task = new tasks.CallAwsServiceCrossRegion(stack, 'DetectLabels', {
        service: 'rekognition',
        action: 'detectLabels',
        region: 'us-east-1',
        iamResources: ['*'],
        additionalIamStatements: [
          new iam.PolicyStatement({
            actions: ['s3:getObject'],
            resources: ['arn:aws:s3:::my-bucket/*'],
          }),
        ],
      });

      new sfn.StateMachine(stack, 'StateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(task),
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 'rekognition:detectLabels',
              Effect: 'Allow',
              Resource: '*',
            },
          ],
          Version: '2012-10-17',
        },
      });
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 's3:getObject',
              Effect: 'Allow',
              Resource: 'arn:aws:s3:::my-bucket/*',
            },
          ],
          Version: '2012-10-17',
        },
      });
    });

    test('@aws-cdk/aws-lambda:createNewPoliciesWithAddToRolePolicy disabled', () => {
      // GIVEN
      const app = new cdk.App({
        context: {
          [cxapi.LAMBDA_CREATE_NEW_POLICIES_WITH_ADDTOROLEPOLICY]: false,
        },
      });
      const stack = new cdk.Stack(app);

      // WHEN
      const task = new tasks.CallAwsServiceCrossRegion(stack, 'DetectLabels', {
        service: 'rekognition',
        action: 'detectLabels',
        region: 'us-east-1',
        iamResources: ['*'],
        additionalIamStatements: [
          new iam.PolicyStatement({
            actions: ['s3:getObject'],
            resources: ['arn:aws:s3:::my-bucket/*'],
          }),
        ],
      });

      new sfn.StateMachine(stack, 'StateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(task),
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 'rekognition:detectLabels',
              Effect: 'Allow',
              Resource: '*',
            },
            {
              Action: 's3:getObject',
              Effect: 'Allow',
              Resource: 'arn:aws:s3:::my-bucket/*',
            },
          ],
          Version: '2012-10-17',
        },
      });
    });
  });
});

describe('dedicated function', () => {
  let stack: cdk.Stack;

  beforeEach(() => {
    // GIVEN
    stack = new cdk.Stack();
  });

  /** The `Fn::GetAtt` of the function that a task invokes. */
  function invokedFunction(task: tasks.CallAwsServiceCrossRegion) {
    return stack.resolve(task.toStateJson()).Resource;
  }

  function handlerOf(task: tasks.CallAwsServiceCrossRegion): IFunction {
    return task.node.findChild('Handler') as IFunction;
  }

  test('each task has its own function and role, holding only the permissions of that task', () => {
    // WHEN
    const { lowTask, highTask } = addLowAndHighStateMachines(stack);

    // THEN
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Lambda::Function', 2);
    expect(invokedFunction(lowTask)).not.toEqual(invokedFunction(highTask));

    const lowRole = stack.getLogicalId(handlerOf(lowTask).role!.node.defaultChild as iam.CfnRole);
    const highRole = stack.getLogicalId(handlerOf(highTask).role!.node.defaultChild as iam.CfnRole);
    expect(lowRole).not.toEqual(highRole);
    template.hasResourceProperties('AWS::IAM::Policy', {
      Roles: [{ Ref: lowRole }],
      PolicyDocument: { Statement: [{ Action: 'sts:getCallerIdentity', Effect: 'Allow', Resource: '*' }] },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      Roles: [{ Ref: highRole }],
      PolicyDocument: { Statement: [{ Action: 'iam:putRolePolicy', Effect: 'Allow', Resource: 'arn:aws:iam::111122223333:role/Target' }] },
    });
  });

  test('each state machine can invoke only the function of its own task', () => {
    // WHEN
    const { lowTask, low } = addLowAndHighStateMachines(stack);

    // THEN
    const lowFunction = invokedFunction(lowTask);
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      Roles: [{ Ref: stack.getLogicalId(low.role.node.defaultChild as iam.CfnRole) }],
      PolicyDocument: {
        Statement: [{
          Action: 'lambda:InvokeFunction',
          Effect: 'Allow',
          Resource: [lowFunction, { 'Fn::Join': ['', [lowFunction, ':*']] }],
        }],
      },
    });
  });

  test('pins the service and action of the task on its function', () => {
    // WHEN
    const { lowTask, highTask } = addLowAndHighStateMachines(stack);

    // THEN
    const resources = Template.fromStack(stack).toJSON().Resources;
    expect(resources[stack.getLogicalId(handlerOf(lowTask).node.defaultChild as CfnFunction)].Properties.Environment).toEqual({
      Variables: { ALLOWED_SERVICE: 'sts', ALLOWED_ACTION: 'getCallerIdentity' },
    });
    expect(resources[stack.getLogicalId(handlerOf(highTask).node.defaultChild as CfnFunction)].Properties.Environment).toEqual({
      Variables: { ALLOWED_SERVICE: 'iam', ALLOWED_ACTION: 'putRolePolicy' },
    });
  });

  test('pins an action that is resolved at deploy time', () => {
    // GIVEN
    const action = new cdk.CfnParameter(stack, 'Action');

    // WHEN
    new tasks.CallAwsServiceCrossRegion(stack, 'Task', {
      service: 's3',
      action: action.valueAsString,
      iamAction: 's3:GetObject',
      region: 'us-east-1',
      iamResources: ['arn:aws:s3:::my-bucket/*'],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { ALLOWED_SERVICE: 's3', ALLOWED_ACTION: { Ref: 'Action' } } },
    });
  });

  test.each([
    ['JsonPath', sfn.JsonPath.stringAt('$.action'), sfn.QueryLanguage.JSON_PATH],
    ['JSONata', '{% $action %}', sfn.QueryLanguage.JSONATA],
  ])('does not pin an action resolved from the state with %s', (_, action, queryLanguage) => {
    // WHEN
    new tasks.CallAwsServiceCrossRegion(stack, 'Task', {
      service: 's3',
      action,
      iamAction: 's3:GetObject',
      region: 'us-east-1',
      iamResources: ['arn:aws:s3:::my-bucket/*'],
      queryLanguage,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectEquals({ ALLOWED_SERVICE: 's3' }) },
    });
  });

  test('does not warn about a shared function', () => {
    // WHEN
    addLowAndHighStateMachines(stack);

    // THEN
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('callAwsServiceCrossRegionDedicatedFunction'));
  });
});

describe('shared function', () => {
  let stack: cdk.Stack;

  beforeEach(() => {
    // GIVEN
    stack = new cdk.Stack(new cdk.App({ context: SHARED_FUNCTION_FLAG }));
  });

  test('all tasks in the stack share the existing function when the dedicated function flag is disabled', () => {
    // WHEN
    const { lowTask, highTask } = addLowAndHighStateMachines(stack);

    // THEN
    const legacyLogicalId = 'CrossRegionAwsSdk8a0c93f3dbef4b71ac137aaf2048ce7eF7430F4F';
    const sharedFunction = { 'Fn::GetAtt': [legacyLogicalId, 'Arn'] };
    expect(handlerLogicalId(stack)).toEqual(legacyLogicalId);
    expect(stack.resolve(lowTask.toStateJson()).Resource).toEqual(sharedFunction);
    expect(stack.resolve(highTask.toStateJson()).Resource).toEqual(sharedFunction);
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
      Environment: Match.absent(),
    });
  });

  test('warns that the function is shared', () => {
    // WHEN
    addLowAndHighStateMachines(stack);

    // THEN
    Annotations.fromStack(stack).hasWarning('/Default/GetCallerIdentity', Match.stringLikeRegexp(
      '^The feature flag \'@aws-cdk/aws-stepfunctions-tasks:callAwsServiceCrossRegionDedicatedFunction\' is disabled, .* share one Lambda function, ' +
      'including tasks in different state machines. .* Remove the flag or set it to true',
    ));
  });

  test('grants sts:AssumeRole on the shared function role with awsSdkCredentials', () => {
    // WHEN
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/example-role');
    const task = new tasks.CallAwsServiceCrossRegion(stack, 'GetObject', {
      service: 's3',
      action: 'getObject',
      region: 'us-east-1',
      iamResources: ['*'],
      awsSdkCredentials: {
        role: sfn.TaskRole.fromRole(role),
      },
    });

    new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(task),
    });

    // THEN
    expect(handlerLogicalId(stack)).toEqual('CrossRegionAwsSdk8a0c93f3dbef4b71ac137aaf2048ce7eF7430F4F');
    expect(stack.resolve(task.toStateJson()).Parameters.assumeRoleArn).toEqual('arn:aws:iam::123456789012:role/example-role');
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          {
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Resource: 'arn:aws:iam::123456789012:role/example-role',
          },
        ]),
      },
    });
  });
});
