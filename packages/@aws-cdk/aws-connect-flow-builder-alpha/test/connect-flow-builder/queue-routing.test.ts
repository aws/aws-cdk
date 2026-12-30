import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  AgentValue,
  ContactAttributesTarget,
  ContactDataTarget,
  ContactReferenceType,
  ContactTargetQueue,
  DisconnectParticipant,
  DurationValue,
  EndFlowExecution,
  EndFlowModuleExecution,
  FlowContent,
  Message,
  MessageParticipant,
  ParameterValue,
  QueueValue,
  TransferContactToQueue,
  UpdateContactAttributes,
  UpdateContactData,
  UpdateContactTargetQueue,
} from '../../lib';

const WISDOM_SESSION_ARN = 'arn:aws:wisdom:us-east-1:123456789012:session/33333333-3333-3333-3333-333333333333/44444444-4444-4444-4444-444444444444';
const QUEUE_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/queue/22222222-2222-2222-2222-222222222222';

let stack: Stack;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
});

/**
 * Render the flow that starts at `startAction` and parse it back, so tests can
 * assert against the flow language rather than against a JSON string.
 */
function render(startAction: Action): any {
  return JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
}

/**
 * The rendered action whose identifier is `identifier`.
 */
function actionOf(startAction: Action, identifier: string): any {
  return render(startAction).Actions.find((a: any) => a.Identifier === identifier);
}

describe('EndFlowExecution', () => {
  test('renders a terminal action with empty transitions and parameters', () => {
    const stop = new EndFlowExecution(stack, 'Stop', { identifier: 'Stop' });

    expect(render(stop)).toEqual({
      Version: '2019-10-30',
      StartAction: 'Stop',
      Actions: [{
        Identifier: 'Stop',
        Type: 'EndFlowExecution',
        // The service rejects this action outright when it carries transitions,
        // even the empty `Conditions` and `Errors` arrays other actions emit.
        Transitions: {},
        Parameters: {},
      }],
    });
  });
});

describe('EndFlowModuleExecution', () => {
  test('renders a terminal action with empty transitions and parameters', () => {
    const back = new EndFlowModuleExecution(stack, 'Return', { identifier: 'Return' });

    expect(render(back)).toEqual({
      Version: '2019-10-30',
      StartAction: 'Return',
      Actions: [{
        Identifier: 'Return',
        Type: 'EndFlowModuleExecution',
        Transitions: {},
        Parameters: {},
      }],
    });
  });

  test('can end a flow module built from actions', () => {
    const back = new EndFlowModuleExecution(stack, 'Return', { identifier: 'Return' });
    const message = new MessageParticipant(stack, 'Message', {
      identifier: 'Message',
      message: Message.text(ParameterValue.fromString('In the module.')),
    });
    message.next(back);

    const content = JSON.parse(stack.resolve(
      FlowContent.forModule(message).render(),
    ));
    expect(content.Actions.map((a: any) => a.Type)).toEqual(['MessageParticipant', 'EndFlowModuleExecution']);
    expect(content.Settings).toBeDefined();
  });
});

describe('UpdateContactAttributes', () => {
  test('renders the attributes and the required error transition', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const remember = new UpdateContactAttributes(stack, 'Remember', {
      identifier: 'Remember',
      attributes: {
        tier: ParameterValue.fromString('gold'),
        callerId: ParameterValue.fromJsonPath('$.ContactId'),
      },
    });
    remember.next(end);

    expect(actionOf(remember, 'Remember')).toEqual({
      Identifier: 'Remember',
      Type: 'UpdateContactAttributes',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
      Parameters: {
        Attributes: { tier: 'gold', callerId: '$.ContactId' },
      },
    });
  });

  test('omits TargetContact when it is not set, rather than assuming the service default', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const remember = new UpdateContactAttributes(stack, 'Remember', {
      identifier: 'Remember',
      attributes: { tier: ParameterValue.fromString('gold') },
    });
    remember.next(end);

    expect(actionOf(remember, 'Remember').Parameters).not.toHaveProperty('TargetContact');
  });

  test('renders TargetContact when set', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const remember = new UpdateContactAttributes(stack, 'Remember', {
      identifier: 'Remember',
      attributes: { tier: ParameterValue.fromString('gold') },
      targetContact: ContactAttributesTarget.RELATED,
    });
    remember.next(end);

    expect(actionOf(remember, 'Remember').Parameters.TargetContact).toEqual('Related');
  });
});

describe('UpdateContactData', () => {
  test('renders every documented parameter', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      name: ParameterValue.fromString('Billing question'),
      description: ParameterValue.fromString('The customer disputes an invoice.'),
      languageCode: ParameterValue.fromString('en-US'),
      customerId: ParameterValue.fromJsonPath('$.Attributes.crmCustomerId'),
      references: {
        'Order page': {
          type: ContactReferenceType.URL,
          value: ParameterValue.fromJsonPath('$.Attributes.orderUrl'),
        },
      },
      voiceId: {
        streamAudio: true,
        authentication: {
          threshold: ParameterValue.fromNumber(90),
          minimumSpeechTime: DurationValue.of(Duration.seconds(10)),
        },
        fraudDetection: {
          threshold: ParameterValue.fromNumber(80),
          watchlistId: ParameterValue.fromString('aBcDeFgHiJkLmNoPqRsTuV'),
        },
      },
      wisdomSession: ParameterValue.fromString(WISDOM_SESSION_ARN),
      targetContact: ContactDataTarget.RELATED,
    });
    label.next(end);

    expect(actionOf(label, 'Label')).toEqual({
      Identifier: 'Label',
      Type: 'UpdateContactData',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
      Parameters: {
        Name: 'Billing question',
        Description: 'The customer disputes an invoice.',
        LanguageCode: 'en-US',
        CustomerId: '$.Attributes.crmCustomerId',
        References: {
          'Order page': { Type: 'URL', Value: '$.Attributes.orderUrl' },
        },
        IsVoiceIdStreamingEnabled: 'TRUE',
        IsVoiceAuthenticationEnabled: 'TRUE',
        IsFraudDetectionEnabled: 'TRUE',
        VoiceAuthenticationThreshold: '90',
        VoiceAuthenticationResponseTime: '10',
        FraudDetectionThreshold: '80',
        WatchlistId: 'aBcDeFgHiJkLmNoPqRsTuV',
        WisdomSessionArn: WISDOM_SESSION_ARN,
        TargetContact: 'Related',
      },
    });
  });

  test('renders only the parameters that were set', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      name: ParameterValue.fromString('Billing question'),
    });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).toEqual({ Name: 'Billing question' });
  });

  test('renders an empty reference collection, which clears the contact references', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', { identifier: 'Label', references: {} });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).toEqual({ References: {} });
  });

  test('turns all three Voice ID features off for an empty configuration', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', { identifier: 'Label', voiceId: {} });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).toEqual({
      IsVoiceIdStreamingEnabled: 'FALSE',
      IsVoiceAuthenticationEnabled: 'FALSE',
      IsFraudDetectionEnabled: 'FALSE',
    });
  });

  test('renders all three switches when only one feature is configured', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      voiceId: {
        authentication: {
          threshold: ParameterValue.fromJsonPath('$.Attributes.threshold'),
          minimumSpeechTime: DurationValue.of(Duration.seconds(5)),
        },
      },
    });
    label.next(end);

    // The service rejects an action carrying one of the switches without the
    // others, so all three are always rendered together, and the fraud
    // threshold is left out because its switch is off.
    expect(actionOf(label, 'Label').Parameters).toEqual({
      IsVoiceIdStreamingEnabled: 'FALSE',
      IsVoiceAuthenticationEnabled: 'TRUE',
      IsFraudDetectionEnabled: 'FALSE',
      VoiceAuthenticationThreshold: '$.Attributes.threshold',
      VoiceAuthenticationResponseTime: '5',
    });
  });

  test('renders fraud detection without a watchlist', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      voiceId: { fraudDetection: { threshold: ParameterValue.fromNumber(80) } },
    });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).toEqual({
      IsVoiceIdStreamingEnabled: 'FALSE',
      IsVoiceAuthenticationEnabled: 'FALSE',
      IsFraudDetectionEnabled: 'TRUE',
      FraudDetectionThreshold: '80',
    });
  });

  test('omits the Voice ID parameters when no configuration is given', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      name: ParameterValue.fromString('Billing question'),
    });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).not.toHaveProperty('IsVoiceIdStreamingEnabled');
  });

  test('omits TargetContact when it is not set, rather than assuming the service default', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      name: ParameterValue.fromString('Billing question'),
    });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters).not.toHaveProperty('TargetContact');
  });

  test('renders each reference type', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const label = new UpdateContactData(stack, 'Label', {
      identifier: 'Label',
      references: {
        a: { type: ContactReferenceType.ATTACHMENT, value: ParameterValue.fromString('x') },
        b: { type: ContactReferenceType.EMAIL_MESSAGE_PLAIN_TEXT_REDACTED, value: ParameterValue.fromString('y') },
      },
    });
    label.next(end);

    expect(actionOf(label, 'Label').Parameters.References).toEqual({
      a: { Type: 'ATTACHMENT', Value: 'x' },
      b: { Type: 'EMAIL_MESSAGE_PLAIN_TEXT_REDACTED', Value: 'y' },
    });
  });
});

describe('UpdateContactTargetQueue', () => {
  test('renders QueueId for a standard queue', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const setQueue = new UpdateContactTargetQueue(stack, 'SetQueue', {
      identifier: 'SetQueue',
      targetQueue: ContactTargetQueue.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    setQueue.next(end);

    expect(actionOf(setQueue, 'SetQueue')).toEqual({
      Identifier: 'SetQueue',
      Type: 'UpdateContactTargetQueue',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
      Parameters: { QueueId: QUEUE_ARN },
    });
  });

  test('renders AgentId for an agent queue, and never both keys', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const setQueue = new UpdateContactTargetQueue(stack, 'SetQueue', {
      identifier: 'SetQueue',
      targetQueue: ContactTargetQueue.fromAgent(AgentValue.fromString('agent-1')),
    });
    setQueue.next(end);

    // The service rejects a document carrying both, so the factory choice has to
    // be exclusive on the wire too.
    expect(actionOf(setQueue, 'SetQueue').Parameters).toEqual({ AgentId: 'agent-1' });
  });

  test('accepts a queue resolved at contact time', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const setQueue = new UpdateContactTargetQueue(stack, 'SetQueue', {
      identifier: 'SetQueue',
      targetQueue: ContactTargetQueue.fromQueue(QueueValue.fromJsonPath('$.Attributes.queue')),
    });
    setQueue.next(end);

    expect(actionOf(setQueue, 'SetQueue').Parameters).toEqual({ QueueId: '$.Attributes.queue' });
  });
});

describe('TransferContactToQueue', () => {
  test('renders both required error transitions to the default transition', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const toQueue = new TransferContactToQueue(stack, 'ToQueue', { identifier: 'ToQueue' });
    toQueue.next(end);

    expect(actionOf(toQueue, 'ToQueue')).toEqual({
      Identifier: 'ToQueue',
      Type: 'TransferContactToQueue',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'QueueAtCapacity' },
        ],
      },
      Parameters: {},
    });
  });

  test('an explicit QueueAtCapacity transition wins over the automatic one', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const full = new MessageParticipant(stack, 'Full', {
      identifier: 'Full',
      message: Message.text(ParameterValue.fromString('All agents are busy.')),
    });
    full.next(end);

    const toQueue = new TransferContactToQueue(stack, 'ToQueue', { identifier: 'ToQueue' });
    toQueue.next(end);
    toQueue.addErrorTransition(ActionErrorType.QUEUE_AT_CAPACITY, full);

    expect(actionOf(toQueue, 'ToQueue').Transitions.Errors).toEqual([
      { NextAction: 'Full', ErrorType: 'QueueAtCapacity' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('the queue routing path end to end', () => {
  test('set a queue, announce it, transfer, then stop the flow without hanging up', () => {
    const stop = new EndFlowExecution(stack, 'Stop', { identifier: 'Stop' });

    const toQueue = new TransferContactToQueue(stack, 'ToQueue', { identifier: 'ToQueue' });
    toQueue.next(stop);

    const announce = new MessageParticipant(stack, 'Announce', {
      identifier: 'Announce',
      message: Message.text(ParameterValue.fromString('Please hold for an agent.')),
    });
    announce.next(toQueue);

    const setQueue = new UpdateContactTargetQueue(stack, 'SetQueue', {
      identifier: 'SetQueue',
      targetQueue: ContactTargetQueue.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    setQueue.next(announce);

    const remember = new UpdateContactAttributes(stack, 'Remember', {
      identifier: 'Remember',
      attributes: { tier: ParameterValue.fromString('gold') },
    });
    remember.next(setQueue);

    expect(render(remember).Actions.map((a: any) => a.Type)).toEqual([
      'UpdateContactAttributes',
      'UpdateContactTargetQueue',
      'MessageParticipant',
      'TransferContactToQueue',
      'EndFlowExecution',
    ]);
  });
});
