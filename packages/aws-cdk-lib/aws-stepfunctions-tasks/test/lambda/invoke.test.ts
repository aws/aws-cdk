import { testDeprecated } from '@aws-cdk/cdk-build-tools';
import { Annotations, Match } from '../../../assertions';
import * as lambda from '../../../aws-lambda';
import { TestFunction } from '../../../aws-lambda-event-sources/test/test-function';
import * as sfn from '../../../aws-stepfunctions';
import { Stack } from '../../../core';
import { LambdaInvocationType, LambdaInvoke } from '../../lib';

/* eslint-disable @stylistic/quote-props */

describe('LambdaInvoke', () => {
  let stack: Stack;
  let lambdaFunction: lambda.Function;

  beforeEach(() => {
    // GIVEN
    stack = new Stack();
    lambdaFunction = new lambda.Function(stack, 'Fn', {
      code: lambda.Code.fromInline('foo'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_LATEST,
    });
  });

  test('default settings', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      End: true,
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        'Payload.$': '$',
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

  test('default settings - using JSONata', () => {
  // WHEN
    const task = LambdaInvoke.jsonata(stack, 'Task', {
      lambdaFunction,
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      End: true,
      Type: 'Task',
      QueryLanguage: 'JSONata',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      Arguments: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        'Payload': '{% $states.input %}',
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

  testDeprecated('optional settings', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      payload: sfn.TaskInput.fromObject({
        foo: 'bar',
      }),
      invocationType: LambdaInvocationType.REQUEST_RESPONSE,
      clientContext: 'eyJoZWxsbyI6IndvcmxkIn0=',
      qualifier: '1',
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        Payload: {
          foo: 'bar',
        },
        InvocationType: 'RequestResponse',
        ClientContext: 'eyJoZWxsbyI6IndvcmxkIn0=',
        Qualifier: '1',
      },
    }));
  });

  test('resultSelector', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      resultSelector: {
        Result: sfn.JsonPath.stringAt('$.output.Payload'),
      },
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        'Payload.$': '$',
      },
      ResultSelector: {
        'Result.$': '$.output.Payload',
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
    }));
  });

  testDeprecated('invoke Lambda function and wait for task token', () => {
    // GIVEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      payload: sfn.TaskInput.fromObject({
        token: sfn.JsonPath.taskToken,
      }),
      qualifier: 'my-alias',
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      Type: 'Task',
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
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        Payload: {
          'token.$': '$$.Task.Token',
        },
        Qualifier: 'my-alias',
      },
    }));
  });

  test('pass part of state input as input to Lambda function ', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      payload: sfn.TaskInput.fromJsonPathAt('$.foo'),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      End: true,
      Parameters: {
        'FunctionName': {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        'Payload.$': '$.foo',
      },
    }));
  });

  test('Invoke lambda with payloadResponseOnly', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      payloadResponseOnly: true,
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      End: true,
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          'Fn9270CBC0',
          'Arn',
        ],
      },
    }));
  });

  test('Invoke lambda with payloadResponseOnly with payload', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      payloadResponseOnly: true,
      payload: sfn.TaskInput.fromObject({
        foo: 'bar',
      }),
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({
      End: true,
      Type: 'Task',
      Resource: {
        'Fn::GetAtt': [
          'Fn9270CBC0',
          'Arn',
        ],
      },
      Parameters: {
        foo: 'bar',
      },
    }));
  });

  describe('payloadResponseOnly with a JSONPath payload', () => {
    const WARNING_ID = '@aws-cdk/aws-stepfunctions-tasks:lambdaInvokePayloadPathNotEvaluated';

    test.each([
      ['$'],
      ['$.foo'],
      ['$.foo[0].bar'],
      ['$$.Execution.Input'],
      ['$variable.foo'],
    ])('uses %s as the input of the function', (path) => {
      // WHEN
      const task = new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromJsonPathAt(path),
        resultPath: '$.result',
      });

      // THEN
      const state = stack.resolve(task.toStateJson());
      expect(state).toEqual(expect.objectContaining({ InputPath: path, ResultPath: '$.result' }));
      expect(state).not.toHaveProperty('Parameters');
      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp(WARNING_ID));
    });

    test.each([
      ['inputPath is also set', '$.foo', '$.bar'],
      ['the payload is an intrinsic function', "States.Format('{}', $.foo)", undefined],
    ])('warns that the path is not evaluated when %s', (_, path, inputPath) => {
      // WHEN
      const task = new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromJsonPathAt(path),
        inputPath,
      });

      // THEN
      const state = stack.resolve(task.toStateJson());
      expect(state.Parameters).toEqual(path);
      expect(state.InputPath).toEqual(inputPath);
      Annotations.fromStack(stack).hasWarning('/Default/Task', Match.stringLikeRegexp(WARNING_ID));
    });

    test('keeps passing the state input through inputPath if there is no payload', () => {
      // WHEN
      const task = new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        inputPath: '$.foo',
      });

      // THEN
      expect(stack.resolve(task.toStateJson())).toEqual(expect.objectContaining({ InputPath: '$.foo' }));
    });

    test('does not affect JSONata payloads', () => {
      // WHEN
      const task = LambdaInvoke.jsonata(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromText('{% $states.input.foo %}'),
      });

      // THEN
      const state = stack.resolve(task.toStateJson());
      expect(state).toEqual(expect.objectContaining({ Arguments: '{% $states.input.foo %}' }));
      expect(state).not.toHaveProperty('InputPath');
    });
  });

  test('with retryOnServiceExceptions set to false', () => {
    // WHEN
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction,
      retryOnServiceExceptions: false,
    });

    // THEN
    expect(stack.resolve(task.toStateJson())).toEqual({
      End: true,
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'Fn9270CBC0',
            'Arn',
          ],
        },
        'Payload.$': '$',
      },
    });
  });

  test('fails when integrationPattern used with payloadResponseOnly', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
        payload: sfn.TaskInput.fromObject({
          token: sfn.JsonPath.taskToken,
        }),
      });
    }).toThrow(/The 'payloadResponseOnly' property cannot be used if 'integrationPattern', 'invocationType', 'clientContext', or 'qualifier' are specified./);
  });

  test('fails when invocationType used with payloadResponseOnly', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromObject({
          foo: 'bar',
        }),
        invocationType: LambdaInvocationType.REQUEST_RESPONSE,
      });
    }).toThrow(/The 'payloadResponseOnly' property cannot be used if 'integrationPattern', 'invocationType', 'clientContext', or 'qualifier' are specified./);
  });

  test('fails when clientContext used with payloadResponseOnly', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromObject({
          foo: 'bar',
        }),
        clientContext: 'eyJoZWxsbyI6IndvcmxkIn0=',
      });
    }).toThrow(/The 'payloadResponseOnly' property cannot be used if 'integrationPattern', 'invocationType', 'clientContext', or 'qualifier' are specified./);
  });

  testDeprecated('fails when qualifier used with payloadResponseOnly', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        payloadResponseOnly: true,
        payload: sfn.TaskInput.fromObject({
          foo: 'bar',
        }),
        qualifier: '1',
      });
    }).toThrow(/The 'payloadResponseOnly' property cannot be used if 'integrationPattern', 'invocationType', 'clientContext', or 'qualifier' are specified./);
  });

  test('fails when WAIT_FOR_TASK_TOKEN integration pattern is used without supplying a task token in payload', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      });
    }).toThrow(/Task Token is required in `payload` for callback. Use JsonPath.taskToken to set the token./);
  });

  test('fails when RUN_JOB integration pattern is used', () => {
    expect(() => {
      new LambdaInvoke(stack, 'Task', {
        lambdaFunction,
        integrationPattern: sfn.IntegrationPattern.RUN_JOB,
      });
    }).toThrow(/Unsupported service integration pattern. Supported Patterns: REQUEST_RESPONSE,WAIT_FOR_TASK_TOKEN. Received: RUN_JOB/);
  });

  test('Lambda function is invoked with context object fields', () => {
    const testFunction = new TestFunction(stack, 'TestFunction');
    const task = new LambdaInvoke(stack, 'Task', {
      lambdaFunction: testFunction,
      payload: sfn.TaskInput.fromObject({
        execId: sfn.JsonPath.executionId,
        execInput: sfn.JsonPath.executionInput,
        execName: sfn.JsonPath.executionName,
        execRoleArn: sfn.JsonPath.executionRoleArn,
        execStartTime: sfn.JsonPath.executionStartTime,
        stateEnteredTime: sfn.JsonPath.stateEnteredTime,
        stateName: sfn.JsonPath.stateName,
        stateRetryCount: sfn.JsonPath.stateRetryCount,
        stateMachineId: sfn.JsonPath.stateMachineId,
        stateMachineName: sfn.JsonPath.stateMachineName,
      }),
      retryOnServiceExceptions: false,
    });
    new sfn.StateMachine(stack, 'StateMachine', {
      definition: task,
    });

    expect(stack.resolve(task.toStateJson())).toEqual({
      Type: 'Task',
      Resource: {
        'Fn::Join': [
          '',
          [
            'arn:',
            {
              Ref: 'AWS::Partition',
            },
            ':states:::lambda:invoke',
          ],
        ],
      },
      End: true,
      Parameters: {
        FunctionName: {
          'Fn::GetAtt': [
            'TestFunction22AD90FC',
            'Arn',
          ],
        },
        Payload: {
          'execId.$': '$$.Execution.Id',
          'execInput.$': '$$.Execution.Input',
          'execName.$': '$$.Execution.Name',
          'execRoleArn.$': '$$.Execution.RoleArn',
          'execStartTime.$': '$$.Execution.StartTime',
          'stateEnteredTime.$': '$$.State.EnteredTime',
          'stateName.$': '$$.State.Name',
          'stateRetryCount.$': '$$.State.RetryCount',
          'stateMachineId.$': '$$.StateMachine.Id',
          'stateMachineName.$': '$$.StateMachine.Name',
        },
      },
    });
  });
});
