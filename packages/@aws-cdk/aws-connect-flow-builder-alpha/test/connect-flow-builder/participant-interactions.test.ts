import { App, Duration, Lazy, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  AgenticCxSpeechRecognitionEngine,
  AudioFiller,
  AudioFillerType,
  AuthenticateParticipant,
  BotAliasValue,
  Condition,
  ConnectParticipantWithAgenticCx,
  ConnectParticipantWithLexBot,
  DisconnectParticipant,
  DurationValue,
  EndFlowExecution,
  FlowContent,
  IterativeMessage,
  LexBot,
  LexBotMessage,
  MediaSourceType,
  MediaType,
  Message,
  MessageParticipant,
  MessageParticipantIteratively,
  ParameterValue,
  PromptValue,
  ShowView,
  UserPoolValue,
  ViewValue,
} from '../../lib';

const ALIAS_ARN = 'arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID';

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

/**
 * Build the media struct the message properties take, so the tests do not
 * repeat it.
 */
function someMedia() {
  return {
    uri: ParameterValue.fromString('s3://bucket/hold.wav'),
    sourceType: MediaSourceType.S3,
    mediaType: MediaType.AUDIO,
  };
}

describe('ConnectParticipantWithLexBot', () => {
  test('renders a V2 bot, the opening text and both required errors', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      identifier: 'AskWhatTheyWant',
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('What can I help you with?')),
    });
    bot.next(end);

    expect(renderAction(bot)).toEqual({
      Identifier: 'AskWhatTheyWant',
      Type: 'ConnectParticipantWithLexBot',
      Parameters: {
        LexV2Bot: { AliasArn: ALIAS_ARN },
        Text: 'What can I help you with?',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
        ],
      },
    });
  });

  test('renders a V1 bot under its own property', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v1(
        ParameterValue.fromString('OrderFlowers'),
        ParameterValue.fromString('us-east-1'),
        ParameterValue.fromString('prod'),
      ),
      message: LexBotMessage.ssml(ParameterValue.fromString('<speak>Hello</speak>')),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters).toEqual({
      LexBot: { Name: 'OrderFlowers', Region: 'us-east-1', Alias: 'prod' },
      SSML: '<speak>Hello</speak>',
    });
  });

  test('renders session attributes and the chat timeout', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromJsonPath('$.Attributes.botAliasArn')),
      message: LexBotMessage.prompt(PromptValue.fromString('greeting')),
      sessionAttributes: {
        customerName: ParameterValue.fromJsonPath('$.Attributes.firstName'),
        tier: ParameterValue.fromString('gold'),
      },
      chatTimeout: DurationValue.of(Duration.minutes(5)),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters).toEqual({
      LexV2Bot: { AliasArn: '$.Attributes.botAliasArn' },
      PromptId: 'greeting',
      LexSessionAttributes: { customerName: '$.Attributes.firstName', tier: 'gold' },
      LexTimeoutSeconds: { Text: '300' },
    });
  });

  test('renders the initialization message under LexInitializationData', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.initializationMessage(ParameterValue.fromJsonPath('$.Media.InitialMessage')),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters.LexInitializationData).toEqual({
      InitialMessage: '$.Media.InitialMessage',
    });
  });

  test('renders media as the opening message', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.media(someMedia()),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters.Media).toEqual({
      Uri: 's3://bucket/hold.wav',
      SourceType: 'S3',
      MediaType: 'Audio',
    });
  });

  test('renders one condition per intent, in the order they were added', () => {
    const other = new MessageParticipant(stack, 'Other', {
      identifier: 'Other',
      message: Message.text(ParameterValue.fromString('One moment.')),
    });
    other.next(end);

    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('What can I help you with?')),
    });
    bot.whenIntent('CheckBalance', other);
    bot.whenIntent('SpeakToAgent', end);
    bot.next(end);

    expect(renderAction(bot).Transitions.Conditions).toEqual([
      { NextAction: 'Other', Condition: { Operator: 'Equals', Operands: ['CheckBalance'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['SpeakToAgent'] } },
    ]);
  });

  test('the chat input timeout error can be routed on top of the required ones', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('Still there?')),
    });
    bot.next(end);
    bot.addErrorTransition(ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED, end);

    expect(renderAction(bot).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'InputTimeLimitExceeded' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
    ]);
  });

  test('a chat timeout resolved at synthesis time is left to the service to check', () => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('Hello')),
      chatTimeout: DurationValue.of(Duration.seconds(Lazy.number({ produce: () => 120 }))),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters.LexTimeoutSeconds).toEqual({ Text: '120' });
  });

  test.each([60, 604800])('accepts a chat timeout of %d seconds', (seconds) => {
    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('Hello')),
      chatTimeout: DurationValue.of(Duration.seconds(seconds)),
    });
    bot.next(end);

    expect(renderAction(bot).Parameters.LexTimeoutSeconds).toEqual({ Text: `${seconds}` });
  });
});

describe('MessageParticipantIteratively', () => {
  let stopFlow: EndFlowExecution;

  beforeEach(() => {
    stopFlow = new EndFlowExecution(stack, 'StopFlow', { identifier: 'StopFlow' });
  });

  test('renders every kind of message, with no errors required', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      identifier: 'HoldMusic',
      messages: [
        IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.')),
        IterativeMessage.ssml(ParameterValue.fromString('<speak>Nearly there.</speak>')),
        IterativeMessage.prompt(PromptValue.fromJsonPath('$.Attributes.holdPrompt')),
        IterativeMessage.media(someMedia()),
      ],
    });
    holdMusic.next(stopFlow);

    expect(renderAction(holdMusic)).toEqual({
      Identifier: 'HoldMusic',
      Type: 'MessageParticipantIteratively',
      Parameters: {
        Messages: [
          { Text: 'Thanks for waiting.' },
          { SSML: '<speak>Nearly there.</speak>' },
          { PromptId: '$.Attributes.holdPrompt' },
          { Media: { Uri: 's3://bucket/hold.wav', SourceType: 'S3', MediaType: 'Audio' } },
        ],
      },
      Transitions: {
        NextAction: 'StopFlow',
        Conditions: [],
        Errors: [],
      },
    });
  });

  test('whenInterrupted renders the frequency and the MessagesInterrupted branch together', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      messages: [IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.'))],
    });
    holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(30)), stopFlow);
    holdMusic.next(stopFlow);

    const rendered = renderAction(holdMusic);
    expect(rendered.Parameters.InterruptFrequencySeconds).toEqual('30');
    expect(rendered.Transitions.Conditions).toEqual([
      { NextAction: 'StopFlow', Condition: { Operator: 'Equals', Operands: ['MessagesInterrupted'] } },
    ]);
  });

  test('the frequency is omitted when the loop is never interrupted', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      messages: [IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.'))],
    });
    holdMusic.next(stopFlow);

    expect(renderAction(holdMusic).Parameters.InterruptFrequencySeconds).toBeUndefined();
  });

  test('fails for a second interruption, because the action carries one frequency', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      identifier: 'HoldMusic',
      messages: [IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.'))],
    });
    holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(30)), stopFlow);

    expect(() => holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(60)), stopFlow))
      .toThrow(/already interrupted every 30 seconds; call whenInterrupted\(\) only once/);
  });

  test('an interrupt frequency resolved at synthesis time is left to the service to check', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      messages: [IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.'))],
    });
    holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(Lazy.number({ produce: () => 45 }))), stopFlow);
    holdMusic.next(stopFlow);

    expect(renderAction(holdMusic).Parameters.InterruptFrequencySeconds).toEqual('45');
  });
});

describe('ShowView', () => {
  test('renders the view, the time limit and all three required errors', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      identifier: 'TakeDetails',
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.minutes(5)),
    });
    guide.next(end);

    expect(renderAction(guide)).toEqual({
      Identifier: 'TakeDetails',
      Type: 'ShowView',
      Parameters: {
        ViewResource: { Id: 'DetailView' },
        InvocationTimeLimitSeconds: '300',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
          { NextAction: 'Disconnect', ErrorType: 'TimeLimitExceeded' },
        ],
      },
    });
  });

  test('renders the version, the view data and the sensitive data configuration', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromJsonPath('$.Attributes.viewId'),
      viewVersion: ParameterValue.fromString('3'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(60)),
      viewData: {
        Heading: ParameterValue.fromString('What can we help with?'),
        CustomerName: ParameterValue.fromJsonPath('$.Attributes.firstName'),
      },
      hideResponseFromTranscript: true,
    });
    guide.next(end);

    expect(renderAction(guide).Parameters).toEqual({
      ViewResource: { Id: '$.Attributes.viewId', Version: '3' },
      InvocationTimeLimitSeconds: '60',
      ViewData: { Heading: 'What can we help with?', CustomerName: '$.Attributes.firstName' },
      SensitiveDataConfiguration: { HideResponseOn: ['TRANSCRIPT'] },
    });
  });

  test('the sensitive data configuration is omitted when responses may be transcribed', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(60)),
      hideResponseFromTranscript: false,
    });
    guide.next(end);

    expect(renderAction(guide).Parameters.SensitiveDataConfiguration).toBeUndefined();
  });

  test('branches on the view action the participant took', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(60)),
    });
    guide.when(Condition.isEqualTo('Submit'), end);
    guide.when(Condition.textStartsWith('Cancel'), end);
    guide.next(end);

    expect(renderAction(guide).Transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Submit'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'TextStartsWith', Operands: ['Cancel'] } },
    ]);
  });

  test('an invocation time limit resolved at synthesis time is left to the service to check', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(Lazy.number({ produce: () => 90 }))),
    });
    guide.next(end);

    expect(renderAction(guide).Parameters.InvocationTimeLimitSeconds).toEqual('90');
  });

  test.each([1, 518400])('accepts an invocation time limit of %d seconds', (seconds) => {
    const guide = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(seconds)),
    });
    guide.next(end);

    expect(renderAction(guide).Parameters.InvocationTimeLimitSeconds).toEqual(`${seconds}`);
  });
});

describe('the participant interaction actions end to end', () => {
  test('a bot can hand off to a view, which hands off to the rest of the flow', () => {
    const guide = new ShowView(stack, 'TakeDetails', {
      identifier: 'TakeDetails',
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.of(Duration.minutes(5)),
    });
    guide.when(Condition.isEqualTo('Submit'), end);
    guide.next(end);

    const bot = new ConnectParticipantWithLexBot(stack, 'AskWhatTheyWant', {
      identifier: 'AskWhatTheyWant',
      bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)),
      message: LexBotMessage.text(ParameterValue.fromString('What can I help you with?')),
    });
    bot.whenIntent('OpenCase', guide);
    bot.next(end);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(bot).render()));
    expect(content.StartAction).toEqual('AskWhatTheyWant');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'ConnectParticipantWithLexBot',
      'DisconnectParticipant',
      'ShowView',
    ]);
  });

  test('a queue flow can loop messages and break out to check the queue', () => {
    const stopFlow = new EndFlowExecution(stack, 'StopFlow', { identifier: 'StopFlow' });

    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      identifier: 'HoldMusic',
      messages: [
        IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.')),
        IterativeMessage.prompt(PromptValue.fromString('CustomerHold.wav')),
      ],
    });
    holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(30)), stopFlow);
    holdMusic.next(stopFlow);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(holdMusic).render()));
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'EndFlowExecution',
      'MessageParticipantIteratively',
    ]);
  });
});

describe('ConnectParticipantWithAgenticCx', () => {
  const application = {
    workspaceId: ParameterValue.fromString('workspace-1234'),
    applicationId: ParameterValue.fromString('application-5678'),
    alias: ParameterValue.fromString('live'),
  };

  test('renders the application, the engine and the one required error', () => {
    const agent = new ConnectParticipantWithAgenticCx(stack, 'TalkToAgent', {
      identifier: 'TalkToAgent',
      application,
      speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_AGENTIC_VOICE,
    });
    agent.next(end);

    expect(renderAction(agent)).toEqual({
      Identifier: 'TalkToAgent',
      Type: 'ConnectParticipantWithAgenticCX',
      Parameters: {
        AgentConfiguration: {
          WorkspaceId: 'workspace-1234',
          ApplicationId: 'application-5678',
          Alias: 'live',
        },
        SpeechRecognitionConfiguration: { SpeechRecognitionEngine: 'AMAZON_AGENTIC_VOICE' },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' }],
      },
    });
  });

  test('renders context variables, an enabled audio filler and the idle timeout as numbers', () => {
    const agent = new ConnectParticipantWithAgenticCx(stack, 'TalkToAgent', {
      application,
      contextVariables: { customerName: ParameterValue.fromJsonPath('$.Attributes.firstName') },
      speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_TRANSCRIBE,
      audioFiller: AudioFiller.enabled({
        audioType: AudioFillerType.TYPING_QUIET_QWERTY,
        startDelay: DurationValue.of(Duration.seconds(1)),
        minimumPlayDuration: DurationValue.of(Duration.seconds(2)),
        responseDeliveryDelay: DurationValue.of(Duration.millis(500)),
      }),
      idleChatTimeout: DurationValue.of(Duration.minutes(5)),
    });
    agent.next(end);

    expect(renderAction(agent).Parameters).toEqual({
      AgentConfiguration: {
        WorkspaceId: 'workspace-1234',
        ApplicationId: 'application-5678',
        Alias: 'live',
        ContextVariables: { customerName: '$.Attributes.firstName' },
      },
      SpeechRecognitionConfiguration: { SpeechRecognitionEngine: 'AMAZON_TRANSCRIBE' },
      AudioFillerConfiguration: {
        Enabled: true,
        AudioType: 'TYPING_QUIET_QWERTY',
        StartDelayInMilliseconds: 1000,
        MinimumPlayDurationInMilliseconds: 2000,
        ResponseDeliveryDelayInMilliseconds: 500,
      },
      IdleChatTimeoutSeconds: 300,
    });
  });

  test('renders a disabled audio filler as Enabled false alone', () => {
    const agent = new ConnectParticipantWithAgenticCx(stack, 'TalkToAgent', {
      application,
      speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_SPEECH_TO_SPEECH,
      audioFiller: AudioFiller.disabled(),
    });
    agent.next(end);

    expect(renderAction(agent).Parameters.AudioFillerConfiguration).toEqual({ Enabled: false });
  });

  test('routes escalation and an explicit error ahead of the fall-through', () => {
    const transfer = new EndFlowExecution(stack, 'Transfer', { identifier: 'Transfer' });
    const agent = new ConnectParticipantWithAgenticCx(stack, 'TalkToAgent', {
      application,
      speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_AGENTIC_VOICE,
    });
    agent.whenEscalated(transfer);
    agent.addErrorTransition(ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED, transfer);
    agent.next(end);

    expect(renderAction(agent).Transitions).toEqual({
      NextAction: 'Disconnect',
      Conditions: [{
        NextAction: 'Transfer',
        Condition: { Operator: 'Equals', Operands: ['Escalation'] },
      }],
      Errors: [
        { NextAction: 'Transfer', ErrorType: 'InputTimeLimitExceeded' },
        { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
      ],
    });
  });
});

describe('DurationValue', () => {
  const application = {
    workspaceId: ParameterValue.fromString('workspace-1234'),
    applicationId: ParameterValue.fromString('application-5678'),
    alias: ParameterValue.fromString('live'),
  };

  test('a reference in seconds renders as the JSONPath in a string-typed parameter', () => {
    const view = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.secondsFromJsonPath('$.Attributes.viewTimeout'),
    });
    view.next(end);

    expect(renderAction(view).Parameters.InvocationTimeLimitSeconds).toEqual('$.Attributes.viewTimeout');
  });

  test('a reference in milliseconds renders as the JSONPath in a number-typed parameter', () => {
    const agent = new ConnectParticipantWithAgenticCx(stack, 'TalkToAgent', {
      application,
      speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_TRANSCRIBE,
      audioFiller: AudioFiller.enabled({
        audioType: AudioFillerType.MELODY_CHIPPER_CHIME,
        startDelay: DurationValue.millisecondsFromJsonPath('$.Attributes.fillerDelay'),
        minimumPlayDuration: DurationValue.of(Duration.seconds(2)),
        responseDeliveryDelay: DurationValue.of(Duration.millis(500)),
      }),
    });
    agent.next(end);

    expect(renderAction(agent).Parameters.AudioFillerConfiguration).toMatchObject({
      StartDelayInMilliseconds: '$.Attributes.fillerDelay',
      MinimumPlayDurationInMilliseconds: 2000,
      ResponseDeliveryDelayInMilliseconds: 500,
    });
  });

  test('fails for a reference in seconds where milliseconds are read', () => {
    expect(() => AudioFiller.enabled({
      audioType: AudioFillerType.MELODY_CHIPPER_CHIME,
      startDelay: DurationValue.secondsFromJsonPath('$.Attributes.d'),
      minimumPlayDuration: DurationValue.of(Duration.seconds(2)),
      responseDeliveryDelay: DurationValue.of(Duration.millis(500)),
    })).toThrow(
      'startDelay reads "$.Attributes.d" as milliseconds, but it was built as seconds; ' +
        'use DurationValue.millisecondsFromJsonPath and store the value in milliseconds',
    );
  });

  test('a reference in minutes renders where minutes are read', () => {
    const signIn = new AuthenticateParticipant(stack, 'SignIn', {
      userPool: UserPoolValue.fromString('arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE'),
      appClientId: ParameterValue.fromString('1example23456789'),
      profileObjectTypeName: ParameterValue.fromString('CognitoIdentity'),
      timeLimit: DurationValue.minutesFromJsonPath('$.Attributes.signInMinutes'),
    });
    signIn.whenOptedOut(end);
    signIn.next(end);

    expect(renderAction(signIn).Parameters.TimeLimitMinutes).toEqual('$.Attributes.signInMinutes');
  });

  test('fails for a reference in milliseconds where seconds are read', () => {
    const view = new ShowView(stack, 'TakeDetails', {
      viewId: ViewValue.fromString('DetailView'),
      invocationTimeLimit: DurationValue.millisecondsFromJsonPath('$.Attributes.viewTimeout'),
    });
    view.next(end);

    expect(() => renderAction(view)).toThrow(
      'invocationTimeLimit reads "$.Attributes.viewTimeout" as seconds, but it was built as milliseconds; ' +
        'use DurationValue.secondsFromJsonPath and store the value in seconds',
    );
  });

  test('exposes the duration or the reference it was built from', () => {
    expect(DurationValue.of(Duration.minutes(1)).duration?.toSeconds()).toEqual(60);
    expect(DurationValue.of(Duration.minutes(1)).jsonPath).toBeUndefined();
    expect(DurationValue.secondsFromJsonPath('$.Attributes.t').jsonPath).toEqual('$.Attributes.t');
    expect(DurationValue.secondsFromJsonPath('$.Attributes.t').duration).toBeUndefined();
  });

  test.each(['secondsFromJsonPath', 'millisecondsFromJsonPath', 'minutesFromJsonPath'])('%s fails for a reference without $.', (factory) => {
    expect(() => (DurationValue as any)[factory]('Attributes.t')).toThrow(/must begin with '\$\.'/);
  });

  test('names a reference when an interruption is set twice', () => {
    const holdMusic = new MessageParticipantIteratively(stack, 'HoldMusic', {
      identifier: 'HoldMusic',
      messages: [IterativeMessage.text(ParameterValue.fromString('Thanks for waiting.'))],
    });
    holdMusic.whenInterrupted(DurationValue.secondsFromJsonPath('$.Attributes.every'), end);

    expect(() => holdMusic.whenInterrupted(DurationValue.of(Duration.seconds(30)), end))
      .toThrow(/already interrupted every \$\.Attributes\.every; call whenInterrupted\(\) only once/);
  });
});
