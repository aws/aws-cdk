import { Annotations, Match } from '../../assertions';
import * as lambda from '../../aws-lambda';
import * as tasks from '../../aws-stepfunctions-tasks';
import * as cdk from '../../core';
import * as sfn from '../lib';

describe('JSONPath in a state machine that uses JSONata', () => {
  const WARNING_ID = '@aws-cdk/aws-stepfunctions:jsonPathInJsonataState';
  const processor = (stack: cdk.Stack) => sfn.Pass.jsonata(stack, 'Processor');
  const invoke = (stack: cdk.Stack, props: Partial<tasks.LambdaInvokeProps>) => new tasks.LambdaInvoke(stack, 'State', {
    lambdaFunction: lambda.Function.fromFunctionName(stack, 'Function', 'function'),
    ...props,
  });

  let stack: cdk.Stack;

  beforeEach(() => {
    stack = new cdk.Stack();
  });

  function createStateMachine(definition: sfn.IChainable, queryLanguage?: sfn.QueryLanguage) {
    return new sfn.StateMachine(stack, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      queryLanguage,
    });
  }

  test.each<[string, string, (stack: cdk.Stack) => sfn.IChainable]>([
    ['Pass.jsonPath', 'InputPath', s => sfn.Pass.jsonPath(s, 'State', { inputPath: '$.foo' })],
    ['Pass.jsonPath', 'OutputPath', s => sfn.Pass.jsonPath(s, 'State', { outputPath: '$.foo' })],
    ['Pass.jsonPath', 'ResultPath', s => sfn.Pass.jsonPath(s, 'State', { resultPath: sfn.JsonPath.DISCARD })],
    ['Pass.jsonPath', 'Parameters', s => sfn.Pass.jsonPath(s, 'State', { parameters: { foo: 'bar' } })],
    ['Pass.jsonPath', 'Result', s => sfn.Pass.jsonPath(s, 'State', { result: sfn.Result.fromObject({ foo: 'bar' }) })],
    ['new Pass', 'OutputPath', s => new sfn.Pass(s, 'State', { outputPath: '$.foo' })],
    ['Wait.jsonPath', 'SecondsPath', s => sfn.Wait.jsonPath(s, 'State', { time: sfn.WaitTime.secondsPath('$.foo') })],
    ['Wait.jsonPath', 'TimestampPath', s => sfn.Wait.jsonPath(s, 'State', { time: sfn.WaitTime.timestampPath('$.foo') })],
    ['Fail.jsonPath', 'ErrorPath', s => sfn.Fail.jsonPath(s, 'State', { errorPath: '$.foo' })],
    ['Fail.jsonPath', 'CausePath', s => sfn.Fail.jsonPath(s, 'State', { causePath: '$.foo' })],
    ['Parallel.jsonPath', 'ResultSelector', s => sfn.Parallel.jsonPath(s, 'State', { resultSelector: { foo: 'bar' } }).branch(processor(s))],
    ['Map.jsonPath', 'ItemsPath', s => sfn.Map.jsonPath(s, 'State', { itemsPath: '$.foo' }).itemProcessor(processor(s))],
    ['Map.jsonPath', 'MaxConcurrencyPath', s => sfn.Map.jsonPath(s, 'State', { maxConcurrencyPath: '$.foo' }).itemProcessor(processor(s))],
    ['DistributedMap.jsonPath', 'ToleratedFailureCountPath', s => sfn.DistributedMap.jsonPath(s, 'State', { toleratedFailureCountPath: '$.foo' }).itemProcessor(processor(s))],
    ['a task', 'TimeoutSecondsPath', s => invoke(s, { taskTimeout: sfn.Timeout.at('$.foo') })],
    ['CustomState', 'InputPath', s => new sfn.CustomState(s, 'State', { stateJson: { Type: 'Pass', InputPath: '$.foo' } })],
  ])('fails if %s uses %s', (_, field, definition) => {
    expect(() => createStateMachine(definition(stack), sfn.QueryLanguage.JSONATA)).toThrow(
      `'Default/State' uses fields that are only supported for JSONPath ('${field}'), but the state machine uses JSONata.`,
    );
  });

  test('reports all JSONPath fields of a state', () => {
    const pass = sfn.Pass.jsonPath(stack, 'State', { inputPath: '$.foo', outputPath: '$.bar' });

    expect(() => createStateMachine(pass, sfn.QueryLanguage.JSONATA)).toThrow("('InputPath', 'OutputPath')");
  });

  test('accepts states created with jsonPath() that do not use JSONPath', () => {
    createStateMachine(sfn.Pass.jsonPath(stack, 'State'), sfn.QueryLanguage.JSONATA);

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp(WARNING_ID));
  });

  test.each([
    ['not set', undefined],
    ['JSONPath', sfn.QueryLanguage.JSON_PATH],
  ])('accepts JSONPath fields if the query language of the state machine is %s', (_, queryLanguage) => {
    const definition = sfn.Pass.jsonPath(stack, 'JSONPath', { inputPath: '$.foo', parameters: { 'bar.$': '$.bar' } })
      .next(sfn.Pass.jsonata(stack, 'JSONata', { outputs: { foo: '{% $states.input %}' } }));

    expect(() => createStateMachine(definition, queryLanguage)).not.toThrow();
  });

  test.each<[string, (stack: cdk.Stack) => sfn.IChainable]>([
    ['Arguments', s => invoke(s, { payload: sfn.TaskInput.fromObject({ foo: sfn.JsonPath.stringAt('$.foo') }) })],
    ['Output', s => sfn.Pass.jsonata(s, 'State', { outputs: { foo: sfn.JsonPath.stringAt('$.foo') } })],
    ['Assign', s => sfn.Pass.jsonata(s, 'State', { assign: { foo: sfn.JsonPath.stringAt('$.foo') } })],
  ])('warns if %s contains a path that is not evaluated', (field, definition) => {
    createStateMachine(definition(stack), sfn.QueryLanguage.JSONATA);

    Annotations.fromStack(stack).hasWarning('/Default/State',
      `The JSONPath '$.foo' in '${field}' is not evaluated but used as a literal string, because the state machine uses JSONata. Use a JSONata expression such as '{% $states.input.foo %}' instead. [ack: ${WARNING_ID}]`);
  });

  test('suggests a JSONata expression for the context object', () => {
    createStateMachine(sfn.Pass.jsonata(stack, 'State', { outputs: { foo: sfn.JsonPath.executionId } }), sfn.QueryLanguage.JSONATA);

    Annotations.fromStack(stack).hasWarning('/Default/State', Match.stringLikeRegexp("'\\$\\$.Execution.Id' in 'Output'.*'{% \\$states.context.Execution.Id %}'"));
  });

  test('does not warn about JSONata expressions', () => {
    createStateMachine(sfn.Pass.jsonata(stack, 'State', { outputs: { foo: '{% $states.input.foo %}' } }), sfn.QueryLanguage.JSONATA);

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp(WARNING_ID));
  });
});
