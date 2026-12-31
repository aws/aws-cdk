import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  AgentValue,
  CheckMetricData,
  ContactFlowValue,
  CreateCallbackContact,
  DisconnectParticipant,
  DurationValue,
  FlowContent,
  GetMetricData,
  Message,
  MessageParticipant,
  MetricType,
  ParameterValue,
  QueueChannel,
  QueueReference,
  QueueValue,
  TransferContactToAgent,
  UpdateContactCallbackNumber,
} from '../../lib';

const QUEUE_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/queue/22222222-2222-2222-2222-222222222222';
const AGENT_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/agent/33333333-3333-3333-3333-333333333333';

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

describe('GetMetricData', () => {
  test('renders the queue and channel it was given', () => {
    const metrics = new GetMetricData(stack, 'Metrics', {
      identifier: 'Metrics',
      queue: QueueReference.fromQueue(QueueValue.fromString(QUEUE_ARN)),
      channel: QueueChannel.VOICE,
    });
    metrics.next(end);

    expect(renderAction(metrics)).toEqual({
      Identifier: 'Metrics',
      Type: 'GetMetricData',
      Parameters: {
        QueueId: QUEUE_ARN,
        QueueChannel: 'Voice',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders nothing at all when the contact target queue and every channel are wanted', () => {
    const metrics = new GetMetricData(stack, 'Metrics', { identifier: 'Metrics' });
    metrics.next(end);

    expect(renderAction(metrics).Parameters).toEqual({});
  });

  test('an agent queue is named by the agent', () => {
    const metrics = new GetMetricData(stack, 'Metrics', {
      queue: QueueReference.fromAgent(AgentValue.fromString(AGENT_ARN)),
    });
    metrics.next(end);

    expect(renderAction(metrics).Parameters).toEqual({ AgentId: AGENT_ARN });
  });

  test('the channel can be chosen at contact time', () => {
    const metrics = new GetMetricData(stack, 'Metrics', {
      channel: QueueChannel.of(ParameterValue.fromJsonPath('$.Attributes.channel')),
    });
    metrics.next(end);

    expect(renderAction(metrics).Parameters).toEqual({ QueueChannel: '$.Attributes.channel' });
  });
});

describe('CheckMetricData', () => {
  test('renders the metric, the queue and one condition per branch', () => {
    const busy = new MessageParticipant(stack, 'Busy', {
      identifier: 'Busy',
      message: Message.text(ParameterValue.fromString('We are busy.')),
    });
    busy.next(end);

    const check = new CheckMetricData(stack, 'Check', {
      identifier: 'Check',
      metricType: MetricType.NUMBER_OF_CONTACTS_IN_QUEUE,
      queue: QueueReference.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    check.whenGreaterThan(10, busy);
    check.next(end);

    expect(renderAction(check)).toEqual({
      Identifier: 'Check',
      Type: 'CheckMetricData',
      Parameters: {
        QueueId: QUEUE_ARN,
        MetricType: 'NumberOfContactsInQueue',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Busy', Condition: { Operator: 'NumberGreaterThan', Operands: ['10'] } },
        ],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
        ],
      },
    });
  });

  test.each([
    [MetricType.NUMBER_OF_AGENTS_AVAILABLE],
    [MetricType.NUMBER_OF_AGENTS_STAFFED],
    [MetricType.NUMBER_OF_AGENTS_ONLINE],
  ])('%s can be compared with whenGreaterThan', (metricType) => {
    const check = new CheckMetricData(stack, 'Check', { metricType });
    check.whenGreaterThan(0, end);
    check.next(end);

    const transitions = renderAction(check).Transitions;
    expect(transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'NumberGreaterThan', Operands: ['0'] } },
    ]);
    // Amazon Connect requires NoMatchingCondition on every metric type, not
    // only the two the devguide lists.
    expect(transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
    ]);
  });

  test('renders only the metric when the contact target queue is wanted', () => {
    const check = new CheckMetricData(stack, 'Check', {
      metricType: MetricType.OLDEST_CONTACT_IN_QUEUE_AGE_SECONDS,
    });
    check.whenGreaterThan(120, end);
    check.next(end);

    expect(renderAction(check).Parameters).toEqual({ MetricType: 'OldestContactInQueueAgeSeconds' });
  });

  test('every comparison renders its flow language operator', () => {
    const check = new CheckMetricData(stack, 'Check', {
      metricType: MetricType.NUMBER_OF_CONTACTS_IN_QUEUE,
    });
    check.whenEqualTo(0, end);
    check.whenGreaterThan(1, end);
    check.whenGreaterOrEqualTo(2, end);
    check.whenLessThan(3, end);
    check.whenLessOrEqualTo(4, end);
    check.next(end);

    expect(renderAction(check).Transitions.Conditions.map((c: any) => c.Condition)).toEqual([
      { Operator: 'Equals', Operands: ['0'] },
      { Operator: 'NumberGreaterThan', Operands: ['1'] },
      { Operator: 'NumberGreaterOrEqualTo', Operands: ['2'] },
      { Operator: 'NumberLessThan', Operands: ['3'] },
      { Operator: 'NumberLessOrEqualTo', Operands: ['4'] },
    ]);
  });

  test('fails when nothing is compared against the metric', () => {
    const check = new CheckMetricData(stack, 'Check', {
      identifier: 'Check',
      metricType: MetricType.NUMBER_OF_CONTACTS_IN_QUEUE,
    });
    check.next(end);

    expect(() => renderAction(check)).toThrow(/has no condition to check the metric against/);
  });
});

describe('CreateCallbackContact', () => {
  test('renders every parameter', () => {
    const callback = new CreateCallbackContact(stack, 'Callback', {
      identifier: 'Callback',
      queue: QueueReference.fromAgent(AgentValue.fromString(AGENT_ARN)),
      initialCallDelay: DurationValue.of(Duration.seconds(30)),
      maximumConnectionAttempts: 3,
      retryDelay: DurationValue.of(Duration.minutes(5)),
      contactFlow: ContactFlowValue.fromJsonPath('$.Attributes.callbackFlow'),
      callerId: {
        number: ParameterValue.fromString('+15145550100'),
        name: ParameterValue.fromString('Example Support'),
      },
    });
    callback.next(end);

    expect(renderAction(callback)).toEqual({
      Identifier: 'Callback',
      Type: 'CreateCallbackContact',
      Parameters: {
        AgentId: AGENT_ARN,
        InitialCallDelaySeconds: '30',
        MaximumConnectionAttempts: '3',
        RetryDelaySeconds: '300',
        ContactFlowId: '$.Attributes.callbackFlow',
        CallerId: {
          Number: '+15145550100',
          Name: 'Example Support',
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders only the required parameters when nothing else is set', () => {
    const callback = new CreateCallbackContact(stack, 'Callback', {
      initialCallDelay: DurationValue.of(Duration.seconds(30)),
      maximumConnectionAttempts: 1,
      retryDelay: DurationValue.of(Duration.seconds(60)),
    });
    callback.next(end);

    expect(renderAction(callback).Parameters).toEqual({
      InitialCallDelaySeconds: '30',
      MaximumConnectionAttempts: '1',
      RetryDelaySeconds: '60',
    });
  });

  test('a caller ID without a name renders only its number', () => {
    const callback = new CreateCallbackContact(stack, 'Callback', {
      initialCallDelay: DurationValue.of(Duration.seconds(30)),
      maximumConnectionAttempts: 1,
      retryDelay: DurationValue.of(Duration.seconds(60)),
      callerId: { number: ParameterValue.fromJsonPath('$.Attributes.outboundNumber') },
    });
    callback.next(end);

    expect(renderAction(callback).Parameters.CallerId).toEqual({
      Number: '$.Attributes.outboundNumber',
    });
  });
});

describe('UpdateContactCallbackNumber', () => {
  test('renders the number and routes the errors it was given', () => {
    const askAgain = new MessageParticipant(stack, 'AskAgain', {
      identifier: 'AskAgain',
      message: Message.text(ParameterValue.fromString('That number did not work.')),
    });
    askAgain.next(end);

    const setNumber = new UpdateContactCallbackNumber(stack, 'SetNumber', {
      identifier: 'SetNumber',
      callbackNumber: ParameterValue.fromJsonPath('$.Attributes.callbackNumber'),
    });
    setNumber.next(end);
    setNumber.addErrorTransition(ActionErrorType.INVALID_CALLBACK_NUMBER, askAgain);
    setNumber.addErrorTransition(ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE, askAgain);

    expect(renderAction(setNumber)).toEqual({
      Identifier: 'SetNumber',
      Type: 'UpdateContactCallbackNumber',
      Parameters: {
        CallbackNumber: '$.Attributes.callbackNumber',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'AskAgain', ErrorType: 'InvalidCallbackNumber' },
          { NextAction: 'AskAgain', ErrorType: 'CallbackNumberNotDialable' },
        ],
      },
    });
  });

  test('routes both of its required errors to the default transition when they are not handled', () => {
    const setNumber = new UpdateContactCallbackNumber(stack, 'SetNumber', {
      callbackNumber: ParameterValue.fromJsonPath('$.Attributes.callbackNumber'),
    });
    setNumber.next(end);

    expect(renderAction(setNumber).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'InvalidCallbackNumber' },
      { NextAction: 'Disconnect', ErrorType: 'CallbackNumberNotDialable' },
    ]);
  });
});

describe('TransferContactToAgent', () => {
  test('renders as a terminal action with nothing in it', () => {
    const toAgent = new TransferContactToAgent(stack, 'ToAgent', { identifier: 'ToAgent' });

    expect(renderAction(toAgent)).toEqual({
      Identifier: 'ToAgent',
      Type: 'TransferContactToAgent',
      Parameters: {},
      Transitions: {},
    });
  });
});
