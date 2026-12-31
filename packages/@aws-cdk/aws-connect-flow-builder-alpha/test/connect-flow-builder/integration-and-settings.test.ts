import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  DisconnectParticipant,
  DurationValue,
  FlowContent,
  FlowLoggingBehavior,
  InvokeLambdaFunction,
  LambdaFunctionValue,
  LambdaInvocationType,
  LambdaResponseType,
  Message,
  MessageParticipant,
  ParameterValue,
  TextToSpeechEngine,
  TextToSpeechStyle,
  UpdateContactTextToSpeechVoice,
  UpdateFlowAttributes,
  UpdateFlowLoggingBehavior,
} from '../../lib';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
  return content.Actions[0];
}

describe('InvokeLambdaFunction', () => {
  test('renders every parameter, nesting the response type', () => {
    const invoke = new InvokeLambdaFunction(stack, 'Invoke', {
      identifier: 'Invoke',
      lambdaFunction: LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:123456789012:function:LookUp'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(3)),
      invocationType: LambdaInvocationType.SYNCHRONOUS,
      invocationAttributes: {
        callerNumber: ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
        source: ParameterValue.fromString('ivr'),
      },
      responseType: LambdaResponseType.JSON,
    });
    invoke.next(end);

    expect(renderAction(invoke)).toEqual({
      Identifier: 'Invoke',
      Type: 'InvokeLambdaFunction',
      Parameters: {
        LambdaFunctionARN: 'arn:aws:lambda:us-east-1:123456789012:function:LookUp',
        InvocationTimeLimitSeconds: '3',
        InvocationType: 'SYNCHRONOUS',
        LambdaInvocationAttributes: {
          callerNumber: '$.CustomerEndpoint.Address',
          source: 'ivr',
        },
        ResponseValidation: { ResponseType: 'JSON' },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders only the function and its time limit when nothing else is set', () => {
    const invoke = new InvokeLambdaFunction(stack, 'Invoke', {
      identifier: 'Invoke',
      lambdaFunction: LambdaFunctionValue.fromString('function-arn'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(3)),
    });
    invoke.next(end);

    expect(renderAction(invoke).Parameters).toEqual({
      LambdaFunctionARN: 'function-arn',
      InvocationTimeLimitSeconds: '3',
    });
  });

  test('an explicit error transition replaces the fall-through', () => {
    const apology = new MessageParticipant(stack, 'Apology', {
      identifier: 'Apology',
      message: Message.text(ParameterValue.fromString('Sorry.')),
    });
    apology.next(end);

    const invoke = new InvokeLambdaFunction(stack, 'Invoke', {
      identifier: 'Invoke',
      lambdaFunction: LambdaFunctionValue.fromString('function-arn'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(3)),
    });
    invoke.next(end);
    invoke.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, apology);

    expect(renderAction(invoke).Transitions.Errors).toEqual([
      { NextAction: 'Apology', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('UpdateFlowAttributes', () => {
  test('wraps each value in its own object and requires an error transition', () => {
    const remember = new UpdateFlowAttributes(stack, 'Remember', {
      identifier: 'Remember',
      attributes: {
        attemptedMenu: ParameterValue.fromString('main'),
        callerTier: ParameterValue.fromJsonPath('$.External.tier'),
      },
    });
    remember.next(end);

    expect(renderAction(remember)).toEqual({
      Identifier: 'Remember',
      Type: 'UpdateFlowAttributes',
      Parameters: {
        FlowAttributes: {
          attemptedMenu: { Value: 'main' },
          callerTier: { Value: '$.External.tier' },
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('an attribute is read back with a $.FlowAttributes path', () => {
    expect(ParameterValue.fromJsonPath('$.FlowAttributes.attemptedMenu').jsonValue).toEqual('$.FlowAttributes.attemptedMenu');
  });
});

describe('UpdateContactTextToSpeechVoice', () => {
  test('renders the voice, engine and style, leaving errors unrouted', () => {
    const voice = new UpdateContactTextToSpeechVoice(stack, 'SetVoice', {
      identifier: 'SetVoice',
      voice: ParameterValue.fromString('Matthew'),
      engine: TextToSpeechEngine.NEURAL,
      style: TextToSpeechStyle.NEWSCASTER,
    });
    voice.next(end);

    expect(renderAction(voice)).toEqual({
      Identifier: 'SetVoice',
      Type: 'UpdateContactTextToSpeechVoice',
      Parameters: {
        TextToSpeechVoice: 'Matthew',
        TextToSpeechEngine: 'Neural',
        TextToSpeechStyle: 'Newscaster',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [],
      },
    });
  });

  test('an error transition is rendered when one is asked for', () => {
    const apology = new MessageParticipant(stack, 'Apology', {
      identifier: 'Apology',
      message: Message.text(ParameterValue.fromString('Sorry.')),
    });
    apology.next(end);

    const voice = new UpdateContactTextToSpeechVoice(stack, 'SetVoice', {
      identifier: 'SetVoice',
      voice: ParameterValue.fromJsonPath('$.Attributes.voice'),
    });
    voice.next(end);
    voice.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, apology);

    expect(renderAction(voice).Transitions.Errors).toEqual([
      { NextAction: 'Apology', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('omits the engine and style when they are not set', () => {
    const voice = new UpdateContactTextToSpeechVoice(stack, 'SetVoice', {
      identifier: 'SetVoice',
      voice: ParameterValue.fromString('Joanna'),
    });
    voice.next(end);

    expect(renderAction(voice).Parameters).toEqual({ TextToSpeechVoice: 'Joanna' });
    expect(renderAction(voice).Transitions.Errors).toEqual([]);
  });

  test('an engine and style can be chosen at contact time', () => {
    const voice = new UpdateContactTextToSpeechVoice(stack, 'SetVoice', {
      identifier: 'SetVoice',
      voice: ParameterValue.fromJsonPath('$.Attributes.voice'),
      engine: TextToSpeechEngine.of(ParameterValue.fromJsonPath('$.Attributes.engine')),
      style: TextToSpeechStyle.of(ParameterValue.fromString('Standard')),
    });
    voice.next(end);

    expect(renderAction(voice).Parameters).toEqual({
      TextToSpeechVoice: '$.Attributes.voice',
      TextToSpeechEngine: '$.Attributes.engine',
      TextToSpeechStyle: 'Standard',
    });
  });
});

describe('UpdateFlowLoggingBehavior', () => {
  test.each([
    [FlowLoggingBehavior.ENABLED, 'Enabled'],
    [FlowLoggingBehavior.DISABLED, 'Disabled'],
  ])('renders %s and needs no error transition', (loggingBehavior, rendered) => {
    const logging = new UpdateFlowLoggingBehavior(stack, `Logging${rendered}`, {
      identifier: 'Logging',
      loggingBehavior,
    });
    logging.next(end);

    expect(renderAction(logging)).toEqual({
      Identifier: 'Logging',
      Type: 'UpdateFlowLoggingBehavior',
      Parameters: { FlowLoggingBehavior: rendered },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [],
      },
    });
  });
});
