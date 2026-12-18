import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  ActionErrorType,
  ChatMessageProcessor,
  CustomerAudioStreaming,
  DisconnectParticipant,
  FlowContent,
  LambdaFunctionValue,
  ParameterValue,
  RecordingAndAnalyticsBehavior,
  RedactionEntity,
  RedactionMaskMode,
  RedactionResults,
  SummaryMode,
  UpdateContactMediaProcessing,
  UpdateContactMediaStreamingBehavior,
  UpdateContactRecordingAndAnalyticsBehavior,
  UpdateContactRecordingBehavior,
  VoiceAnalyticsMode,
} from '../../connect-flow-builder';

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

describe('UpdateContactRecordingBehavior', () => {
  test('renders every parameter', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      identifier: 'Record',
      recordAgent: true,
      recordCustomer: true,
      recordAgentScreen: true,
      recordIvr: true,
      analytics: {
        language: ParameterValue.fromString('en-GB'),
        voiceMode: VoiceAnalyticsMode.POST_CONTACT,
        analyzeChat: true,
        sentiment: true,
        summaryModes: [SummaryMode.POST_CONTACT],
        redaction: {
          results: RedactionResults.REDACTED_ONLY,
          maskMode: RedactionMaskMode.ENTITY_TYPE,
          entities: [RedactionEntity.CREDIT_DEBIT_NUMBER, RedactionEntity.SSN],
        },
      },
    });
    record.next(end);

    expect(renderAction(record)).toEqual({
      Identifier: 'Record',
      Type: 'UpdateContactRecordingBehavior',
      Parameters: {
        RecordingBehavior: {
          RecordedParticipants: ['Agent', 'Customer'],
          ScreenRecordedParticipants: ['Agent'],
          IVRRecordingBehavior: 'Enabled',
        },
        AnalyticsBehavior: {
          Enabled: 'True',
          AnalyticsLanguage: 'en-GB',
          AnalyticsRedactionBehavior: 'Enabled',
          AnalyticsRedactionResults: 'RedactedOnly',
          AnalyticsRedactionMaskMode: 'EntityType',
          AnalyticsRedactionEntities: ['CREDIT_DEBIT_NUMBER', 'SSN'],
          ChannelConfiguration: {
            Chat: { AnalyticsModes: ['ContactLens'] },
            Voice: { AnalyticsModes: ['PostContact'] },
          },
          SummaryConfiguration: { SummaryModes: ['PostContact'] },
          SentimentConfiguration: { Enabled: 'True' },
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [],
      },
    });
  });

  test('stops recording when no participant is named', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record');
    record.next(end);

    // An empty participant list is how the flow language spells "stop
    // recording", so it has to be emitted rather than omitted.
    expect(renderAction(record).Parameters).toEqual({
      RecordingBehavior: { RecordedParticipants: [] },
    });
  });

  test.each([
    [true, ['Agent']],
    [false, []],
  ])('recordAgentScreen %s renders %j', (recordAgentScreen, expected) => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', { recordAgentScreen });
    record.next(end);

    expect(renderAction(record).Parameters.RecordingBehavior.ScreenRecordedParticipants).toEqual(expected);
  });

  test('recordIvr false disables IVR recording rather than leaving it alone', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', { recordIvr: false });
    record.next(end);

    expect(renderAction(record).Parameters.RecordingBehavior.IVRRecordingBehavior).toEqual('Disabled');
  });

  test('analysing chat alone leaves the voice modes empty', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      recordAgent: true,
      recordCustomer: true,
      analytics: { language: ParameterValue.fromString('en-US'), analyzeChat: true },
    });
    record.next(end);

    expect(renderAction(record).Parameters.AnalyticsBehavior.ChannelConfiguration).toEqual({
      Chat: { AnalyticsModes: ['ContactLens'] },
      Voice: { AnalyticsModes: [] },
    });
  });

  test('the analytics language can be chosen at contact time', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      recordAgent: true,
      recordCustomer: true,
      analytics: {
        language: ParameterValue.fromJsonPath('$.Attributes.language'),
        voiceMode: VoiceAnalyticsMode.POST_CONTACT,
      },
    });
    record.next(end);

    expect(renderAction(record).Parameters.AnalyticsBehavior.AnalyticsLanguage).toEqual('$.Attributes.language');
  });

  test('sentiment and summaries are left to the instance when they are not set', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      recordAgent: true,
      recordCustomer: true,
      analytics: {
        language: ParameterValue.fromString('en-US'),
        voiceMode: VoiceAnalyticsMode.POST_CONTACT,
      },
    });
    record.next(end);

    const analytics = renderAction(record).Parameters.AnalyticsBehavior;
    expect(analytics.SentimentConfiguration).toBeUndefined();
    expect(analytics.SummaryConfiguration).toBeUndefined();
    expect(analytics.AnalyticsRedactionBehavior).toBeUndefined();
  });

  test('summarises the automated interaction when chat is analysed', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      recordAgent: true,
      recordCustomer: true,
      analytics: {
        language: ParameterValue.fromString('en-US'),
        analyzeChat: true,
        summaryModes: [SummaryMode.AUTOMATED_INTERACTION],
      },
    });
    record.next(end);

    expect(renderAction(record).Parameters.AnalyticsBehavior.SummaryConfiguration).toEqual({
      SummaryModes: ['AutomatedInteraction'],
    });
  });

  test('a redaction result can be chosen at contact time', () => {
    const record = new UpdateContactRecordingBehavior(stack, 'Record', {
      recordAgent: true,
      recordCustomer: true,
      analytics: {
        language: ParameterValue.fromString('en-US'),
        voiceMode: VoiceAnalyticsMode.POST_CONTACT,
        redaction: { results: RedactionResults.of(ParameterValue.fromJsonPath('$.External.redaction')) },
      },
    });
    record.next(end);

    expect(renderAction(record).Parameters.AnalyticsBehavior.AnalyticsRedactionResults)
      .toEqual('$.External.redaction');
  });
});

describe('UpdateContactRecordingAndAnalyticsBehavior', () => {
  test('renders a chat channel and requires the in-flight redaction error', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      identifier: 'Analyse',
      behavior: RecordingAndAnalyticsBehavior.chat({
        language: ParameterValue.fromString('en-US'),
        sentiment: false,
        summaryModes: [SummaryMode.POST_CONTACT, SummaryMode.AUTOMATED_INTERACTION],
        redaction: {
          results: RedactionResults.REDACTED_AND_ORIGINAL,
          entities: [RedactionEntity.EMAIL],
        },
        inFlightRedaction: {
          maskMode: RedactionMaskMode.ENTITY_TYPE,
          entities: [RedactionEntity.CREDIT_DEBIT_NUMBER],
          deliverUnprocessedMessages: true,
        },
      }),
    });
    analyse.next(end);

    expect(renderAction(analyse)).toEqual({
      Identifier: 'Analyse',
      Type: 'UpdateContactRecordingAndAnalyticsBehavior',
      Parameters: {
        ChatBehavior: {
          ChatAnalyticsBehavior: {
            Enabled: 'True',
            AnalyticsLanguage: 'en-US',
            AnalyticsModes: ['ContactLens'],
            ConversationalAnalyticsRedactionConfiguration: {
              Enabled: 'True',
              RedactionResults: 'RedactedAndOriginal',
              RedactionEntities: ['EMAIL'],
            },
            InFlightChatRedactionConfiguration: {
              Enabled: 'True',
              RedactionMaskMode: 'EntityType',
              RedactionEntities: ['CREDIT_DEBIT_NUMBER'],
              DeliverUnprocessedMessages: 'True',
            },
            SentimentConfiguration: { Enabled: 'False' },
            SummaryConfiguration: { SummaryModes: ['PostContact', 'AutomatedInteraction'] },
          },
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'ChannelMismatch' },
          { NextAction: 'Disconnect', ErrorType: 'InFlightRedactionConfigurationFailed' },
        ],
      },
    });
  });

  test('renders a voice channel without the in-flight redaction error', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.voice({
        recordAgent: true,
        recordCustomer: true,
        recordIvr: false,
        analytics: {
          language: ParameterValue.fromString('en-US'),
          mode: VoiceAnalyticsMode.POST_CONTACT,
        },
      }),
    });
    analyse.next(end);

    const rendered = renderAction(analyse);
    expect(rendered.Parameters).toEqual({
      VoiceBehavior: {
        VoiceRecordingBehavior: {
          RecordedParticipants: ['Agent', 'Customer'],
          IVRRecordingBehavior: 'Disabled',
        },
        VoiceAnalyticsBehavior: {
          Enabled: 'True',
          AnalyticsLanguage: 'en-US',
          AnalyticsModes: ['PostContact'],
        },
      },
    });
    expect(rendered.Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'ChannelMismatch' },
    ]);
  });

  test('a voice channel can stop recording without touching analytics', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.voice(),
    });
    analyse.next(end);

    expect(renderAction(analyse).Parameters).toEqual({
      VoiceBehavior: { VoiceRecordingBehavior: { RecordedParticipants: [] } },
    });
  });

  test('chat analytics can be turned back off', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.chatWithoutAnalytics(),
    });
    analyse.next(end);

    expect(renderAction(analyse).Parameters).toEqual({
      ChatBehavior: { ChatAnalyticsBehavior: { Enabled: 'False' } },
    });
  });

  test('screen recording is an action of its own, without the in-flight redaction error', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.agentScreenRecording(),
    });
    analyse.next(end);

    const rendered = renderAction(analyse);
    expect(rendered.Parameters).toEqual({
      ScreenRecordingBehavior: { ScreenRecordedParticipants: ['Agent'] },
    });
    expect(rendered.Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'ChannelMismatch' },
    ]);
  });

  test('screen recording can be turned back off', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.noAgentScreenRecording(),
    });
    analyse.next(end);

    expect(renderAction(analyse).Parameters).toEqual({
      ScreenRecordingBehavior: { ScreenRecordedParticipants: [] },
    });
  });

  test('an explicit error transition wins over the required one', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.chatWithoutAnalytics(),
    });
    analyse.next(end);
    analyse.addErrorTransition(ActionErrorType.CHANNEL_MISMATCH, end);

    expect(renderAction(analyse).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'ChannelMismatch' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'InFlightRedactionConfigurationFailed' },
    ]);
  });

  test('the same entity can be redacted from the stored transcript', () => {
    const analyse = new UpdateContactRecordingAndAnalyticsBehavior(stack, 'Analyse', {
      behavior: RecordingAndAnalyticsBehavior.chat({
        language: ParameterValue.fromString('en-US'),
        redaction: {
          results: RedactionResults.REDACTED_ONLY,
          entities: [RedactionEntity.DATE_TIME],
        },
      }),
    });
    analyse.next(end);

    expect(renderAction(analyse).Parameters.ChatBehavior.ChatAnalyticsBehavior
      .ConversationalAnalyticsRedactionConfiguration.RedactionEntities).toEqual(['DATE_TIME']);
  });
});

describe('UpdateContactMediaStreamingBehavior', () => {
  test.each([
    [CustomerAudioStreaming.toCustomer(), 'Enabled', [{ ParticipantType: 'Customer', MediaDirections: ['To'] }]],
    [CustomerAudioStreaming.fromCustomer(), 'Enabled', [{ ParticipantType: 'Customer', MediaDirections: ['From'] }]],
    [CustomerAudioStreaming.bothDirections(), 'Enabled', [{ ParticipantType: 'Customer', MediaDirections: ['To', 'From'] }]],
    [CustomerAudioStreaming.stopped(), 'Disabled', [{ ParticipantType: 'Customer', MediaDirections: ['To', 'From'] }]],
  ])('renders %#', (streaming, state, participants) => {
    const stream = new UpdateContactMediaStreamingBehavior(stack, 'Stream', { streaming });
    stream.next(end);

    expect(renderAction(stream).Parameters).toEqual({
      MediaStreamingState: state,
      Participants: participants,
      MediaStreamType: 'Audio',
    });
  });

  test('routes NoMatchingError to the default transition', () => {
    const stream = new UpdateContactMediaStreamingBehavior(stack, 'Stream', {
      identifier: 'Stream',
      streaming: CustomerAudioStreaming.fromCustomer(),
    });
    stream.next(end);

    expect(renderAction(stream).Transitions).toEqual({
      NextAction: 'Disconnect',
      Conditions: [],
      Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
    });
  });
});

describe('UpdateContactMediaProcessing', () => {
  test('renders the Lambda processor it was given', () => {
    const process = new UpdateContactMediaProcessing(stack, 'Process', {
      identifier: 'Process',
      chatProcessor: ChatMessageProcessor.lambda({
        lambdaFunction: LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:123456789012:function:Translate'),
        deliverUnprocessedMessages: true,
      }),
    });
    process.next(end);

    expect(renderAction(process).Parameters).toEqual({
      ChatProcessor: {
        ProcessingEnabled: 'True',
        LambdaProcessorARN: 'arn:aws:lambda:us-east-1:123456789012:function:Translate',
        ChatProcessorSettings: { DeliverUnprocessedMessages: 'True' },
      },
    });
  });

  test('leaves the unprocessed message setting to the service when it is not set', () => {
    const process = new UpdateContactMediaProcessing(stack, 'Process', {
      chatProcessor: ChatMessageProcessor.lambda({
        lambdaFunction: LambdaFunctionValue.fromJsonPath('$.Attributes.processor'),
      }),
    });
    process.next(end);

    expect(renderAction(process).Parameters.ChatProcessor).toEqual({
      ProcessingEnabled: 'True',
      LambdaProcessorARN: '$.Attributes.processor',
    });
  });

  test('processing can be turned back off', () => {
    const process = new UpdateContactMediaProcessing(stack, 'Process', {
      chatProcessor: ChatMessageProcessor.none(),
    });
    process.next(end);

    expect(renderAction(process).Parameters).toEqual({
      ChatProcessor: { ProcessingEnabled: 'False' },
    });
  });

  test('routes ChannelMismatch as well as NoMatchingError', () => {
    const process = new UpdateContactMediaProcessing(stack, 'Process', {
      chatProcessor: ChatMessageProcessor.none(),
    });
    process.next(end);

    expect(renderAction(process).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'ChannelMismatch' },
    ]);
  });
});
