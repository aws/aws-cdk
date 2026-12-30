import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  CheckHoursOfOperation,
  CheckVoiceId,
  CheckVoiceIdOption,
  ContactFlowValue,
  DisconnectParticipant,
  DurationValue,
  FlowContent,
  FlowModuleValue,
  HoursOfOperationValue,
  InvokeFlowModule,
  Loop,
  Message,
  MessageParticipant,
  ParameterValue,
  StartVoiceIdStream,
  TransferToFlow,
  Wait,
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

describe('TransferToFlow', () => {
  test('renders the target flow and falls the required error through to next', () => {
    const transfer = new TransferToFlow(stack, 'Transfer', {
      identifier: 'Transfer',
      contactFlow: ContactFlowValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/i/contact-flow/f'),
    });
    transfer.next(end);

    expect(renderAction(transfer)).toEqual({
      Identifier: 'Transfer',
      Type: 'TransferToFlow',
      Parameters: {
        ContactFlowId: 'arn:aws:connect:us-east-1:123456789012:instance/i/contact-flow/f',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('an explicit error transition replaces the fall-through', () => {
    const apology = new MessageParticipant(stack, 'Apology', {
      identifier: 'Apology',
      message: Message.text(ParameterValue.fromString('Sorry.')),
    });
    apology.next(end);

    const transfer = new TransferToFlow(stack, 'Transfer', {
      identifier: 'Transfer',
      contactFlow: ContactFlowValue.fromString('f'),
    });
    transfer.next(end);
    transfer.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, apology);

    expect(renderAction(transfer).Transitions.Errors).toEqual([
      { NextAction: 'Apology', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('InvokeFlowModule', () => {
  test('renders the module and its default branches as conditions', () => {
    const invoke = new InvokeFlowModule(stack, 'Invoke', {
      identifier: 'Invoke',
      flowModule: FlowModuleValue.fromString('module-id'),
    });
    invoke.whenSuccess(end);
    invoke.whenError(end);
    invoke.next(end);

    expect(renderAction(invoke)).toEqual({
      Identifier: 'Invoke',
      Type: 'InvokeFlowModule',
      Parameters: { FlowModuleId: 'module-id' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Success'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Error'] } },
        ],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('routes a branch declared by a hand written module', () => {
    const invoke = new InvokeFlowModule(stack, 'Invoke', {
      identifier: 'Invoke',
      flowModule: FlowModuleValue.fromString('module-id'),
    });
    invoke.when('Authenticated', end);
    invoke.next(end);

    expect(renderAction(invoke).Transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Authenticated'] } },
    ]);
  });

  test('fails when no branch is routed', () => {
    const invoke = new InvokeFlowModule(stack, 'Invoke', {
      identifier: 'Invoke',
      flowModule: FlowModuleValue.fromString('module-id'),
    });
    invoke.next(end);

    expect(() => renderAction(invoke)).toThrow(/routes none of the flow module's branches/);
  });

  test('fails when the same branch is routed twice', () => {
    const invoke = new InvokeFlowModule(stack, 'Invoke', {
      flowModule: FlowModuleValue.fromString('module-id'),
    });
    invoke.whenSuccess(end);

    expect(() => invoke.when('Success', end)).toThrow(/already routes the flow module transition "Success"/);
  });

  test('fails on an empty branch name', () => {
    const invoke = new InvokeFlowModule(stack, 'Invoke', {
      flowModule: FlowModuleValue.fromString('module-id'),
    });

    expect(() => invoke.when('', end)).toThrow(/reference name cannot be empty/);
  });
});

describe('Wait', () => {
  test('renders a plain timer with no events', () => {
    const wait = new Wait(stack, 'Wait', { identifier: 'Wait', timeLimit: DurationValue.of(Duration.seconds(30)) });
    wait.next(end);

    expect(renderAction(wait)).toEqual({
      Identifier: 'Wait',
      Type: 'Wait',
      Parameters: { TimeLimitSeconds: '30' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('waiting for the customer adds the event and its branch', () => {
    const wait = new Wait(stack, 'Wait', { identifier: 'Wait', timeLimit: DurationValue.of(Duration.minutes(5)) });
    wait.whenCustomerReturned(end);
    wait.whenWaitCompleted(end);
    wait.next(end);

    const rendered = renderAction(wait);
    expect(rendered.Parameters).toEqual({ TimeLimitSeconds: '300', Events: ['CustomerReturned'] });
    expect(rendered.Transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['CustomerReturned'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['WaitCompleted'] } },
    ]);
  });

  test('waiting for a bot adds the bot event', () => {
    const wait = new Wait(stack, 'Wait', { identifier: 'Wait', timeLimit: DurationValue.of(Duration.seconds(10)) });
    wait.whenBotParticipantDisconnected(end);
    wait.next(end);

    expect(renderAction(wait).Parameters.Events).toEqual(['BotParticipantDisconnected']);
  });

  test.each([
    ['whenWaitCompleted', (w: Wait, a: DisconnectParticipant) => w.whenWaitCompleted(a)],
    ['whenCustomerReturned', (w: Wait, a: DisconnectParticipant) => w.whenCustomerReturned(a)],
    ['whenBotParticipantDisconnected', (w: Wait, a: DisconnectParticipant) => w.whenBotParticipantDisconnected(a)],
  ] as Array<[string, (w: Wait, a: DisconnectParticipant) => void]>)('fails when %s is called twice', (method, route) => {
    const wait = new Wait(stack, 'Wait', { identifier: 'Wait', timeLimit: DurationValue.of(Duration.seconds(10)) });
    route(wait, end);

    expect(() => route(wait, end)).toThrow(new RegExp(`action "Wait" already has .*; call ${method}\\(\\) only once for it`));
  });

  test('fails when asked to wait for two different events', () => {
    const wait = new Wait(stack, 'Wait', { timeLimit: DurationValue.of(Duration.seconds(10)) });
    wait.whenCustomerReturned(end);

    expect(() => wait.whenBotParticipantDisconnected(end)).toThrow(
      /already waits for "CustomerReturned", so it cannot also wait for "BotParticipantDisconnected"/,
    );
  });
});

describe('Loop', () => {
  test('renders the count and both branches, and needs no error transition', () => {
    const menu = new MessageParticipant(stack, 'Menu', {
      identifier: 'Menu',
      message: Message.text(ParameterValue.fromString('Again?')),
    });
    menu.next(end);

    const loop = new Loop(stack, 'Loop', { identifier: 'Loop', loopCount: 3 });
    loop.whenLooping(menu);
    loop.whenDoneLooping(end);
    loop.next(end);

    expect(renderAction(loop)).toEqual({
      Identifier: 'Loop',
      Type: 'Loop',
      Parameters: { LoopCount: '3' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Menu', Condition: { Operator: 'Equals', Operands: ['ContinueLooping'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['DoneLooping'] } },
        ],
        Errors: [],
      },
    });
  });

  test('fails when only the looping branch is routed', () => {
    const loop = new Loop(stack, 'Loop', { identifier: 'Loop', loopCount: 1 });
    loop.whenLooping(end);
    loop.next(end);

    expect(() => renderAction(loop)).toThrow(/whenDoneLooping\(\) was not called/);
  });

  test('fails when only the done branch is routed', () => {
    const loop = new Loop(stack, 'Loop', { identifier: 'Loop', loopCount: 1 });
    loop.whenDoneLooping(end);
    loop.next(end);

    expect(() => renderAction(loop)).toThrow(/whenLooping\(\) was not called/);
  });

  test('fails when the looping branch is routed twice', () => {
    const loop = new Loop(stack, 'Loop', { loopCount: 1 });
    loop.whenLooping(end);

    expect(() => loop.whenLooping(end)).toThrow(/already has a looping branch/);
  });

  test('fails when the done branch is routed twice', () => {
    const loop = new Loop(stack, 'Loop', { loopCount: 1 });
    loop.whenDoneLooping(end);

    expect(() => loop.whenDoneLooping(end)).toThrow(/already has a done branch/);
  });
});

describe('CheckHoursOfOperation', () => {
  test('omits the hours of operation, falling back to the target queue', () => {
    const hours = new CheckHoursOfOperation(stack, 'Hours', { identifier: 'Hours' });
    hours.whenWithinHours(end);
    hours.whenOutsideHours(end);
    hours.next(end);

    expect(renderAction(hours)).toEqual({
      Identifier: 'Hours',
      Type: 'CheckHoursOfOperation',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['True'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['False'] } },
        ],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders explicit hours of operation', () => {
    const hours = new CheckHoursOfOperation(stack, 'Hours', {
      identifier: 'Hours',
      hoursOfOperation: HoursOfOperationValue.fromString('hours-id'),
    });
    hours.next(end);

    expect(renderAction(hours).Parameters).toEqual({ HoursOfOperationId: 'hours-id' });
  });
});

describe('CheckVoiceId', () => {
  test('renders the authentication option, its branches and the one required error', () => {
    const check = new CheckVoiceId(stack, 'CheckCaller', {
      identifier: 'CheckCaller',
      option: CheckVoiceIdOption.VOICE_AUTHENTICATION,
    });
    check.whenAuthenticated(end);
    check.whenNotAuthenticated(end);
    check.whenInconclusive(end);
    check.whenNotEnrolled(end);
    check.whenOptedOut(end);
    check.next(end);

    expect(renderAction(check)).toEqual({
      Identifier: 'CheckCaller',
      Type: 'CheckVoiceId',
      Parameters: { CheckVoiceIdOption: 'voiceAuthentication' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Authenticated'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['NotAuthenticated'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Inconclusive'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['NotEnrolled'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['OptedOut'] } },
        ],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders the enrollment status option and its three branches', () => {
    const check = new CheckVoiceId(stack, 'CheckEnrolment', {
      option: CheckVoiceIdOption.ENROLLMENT_STATUS,
    });
    check.whenEnrolled(end);
    check.whenNotEnrolled(end);
    check.whenOptedOut(end);
    check.next(end);

    const rendered = renderAction(check);
    expect(rendered.Parameters).toEqual({ CheckVoiceIdOption: 'enrollmentStatus' });
    expect(rendered.Transitions.Conditions.map((c: any) => c.Condition.Operands[0])).toEqual([
      'Enrolled',
      'NotEnrolled',
      'OptedOut',
    ]);
  });

  test('renders the fraud detection option and its three branches', () => {
    const check = new CheckVoiceId(stack, 'CheckFraud', {
      option: CheckVoiceIdOption.FRAUD_DETECTION,
    });
    check.whenHighRisk(end);
    check.whenLowRisk(end);
    check.whenInconclusive(end);
    check.next(end);

    const rendered = renderAction(check);
    expect(rendered.Parameters).toEqual({ CheckVoiceIdOption: 'fraudDetection' });
    expect(rendered.Transitions.Conditions.map((c: any) => c.Condition.Operands[0])).toEqual([
      'HighRisk',
      'LowRisk',
      'Inconclusive',
    ]);
  });

  test('fails when a branch the option produces is not routed', () => {
    const check = new CheckVoiceId(stack, 'CheckCaller', {
      identifier: 'CheckCaller',
      option: CheckVoiceIdOption.VOICE_AUTHENTICATION,
    });
    check.whenAuthenticated(end);
    check.whenNotEnrolled(end);
    check.next(end);

    expect(() => renderAction(check)).toThrow(
      /must route every branch of "voiceAuthentication", but whenNotAuthenticated\(\), whenInconclusive\(\), whenOptedOut\(\) was not called/,
    );
  });

  test('fails when the same branch is routed twice', () => {
    const check = new CheckVoiceId(stack, 'CheckFraud', {
      option: CheckVoiceIdOption.FRAUD_DETECTION,
    });
    check.whenHighRisk(end);

    expect(() => check.whenHighRisk(end)).toThrow(
      /already routes that result; call whenHighRisk\(\) only once/,
    );
  });

  test('branches are rendered in the order they were added', () => {
    const other = new MessageParticipant(stack, 'Other', {
      identifier: 'Other',
      message: Message.text(ParameterValue.fromString('One moment.')),
    });
    other.next(end);

    const check = new CheckVoiceId(stack, 'CheckCaller', {
      option: CheckVoiceIdOption.VOICE_AUTHENTICATION,
    });
    check.whenNotEnrolled(other);
    check.whenAuthenticated(end);
    check.whenOptedOut(other);
    check.whenInconclusive(end);
    check.whenNotAuthenticated(end);
    check.next(end);

    expect(renderAction(check).Transitions.Conditions).toEqual([
      { NextAction: 'Other', Condition: { Operator: 'Equals', Operands: ['NotEnrolled'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Authenticated'] } },
      { NextAction: 'Other', Condition: { Operator: 'Equals', Operands: ['OptedOut'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['Inconclusive'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['NotAuthenticated'] } },
    ]);
  });
});

describe('StartVoiceIdStream', () => {
  test('renders empty parameters, no conditions and the one required error', () => {
    const stream = new StartVoiceIdStream(stack, 'StartVoiceId', { identifier: 'StartVoiceId' });
    stream.next(end);

    expect(renderAction(stream)).toEqual({
      Identifier: 'StartVoiceId',
      Type: 'StartVoiceIdStream',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('takes no properties at all', () => {
    const stream = new StartVoiceIdStream(stack, 'StartVoiceId');
    stream.next(end);

    expect(renderAction(stream).Parameters).toEqual({});
  });
});

describe('the Voice ID actions end to end', () => {
  test('a stream can be started and checked later in the same flow', () => {
    const check = new CheckVoiceId(stack, 'CheckCaller', {
      identifier: 'CheckCaller',
      option: CheckVoiceIdOption.VOICE_AUTHENTICATION,
    });
    check.whenAuthenticated(end);
    check.whenNotAuthenticated(end);
    check.whenInconclusive(end);
    check.whenNotEnrolled(end);
    check.whenOptedOut(end);
    check.next(end);

    const greet = new MessageParticipant(stack, 'Greet', {
      identifier: 'Greet',
      message: Message.text(ParameterValue.fromString('Thanks for calling.')),
    });
    greet.next(check);

    const stream = new StartVoiceIdStream(stack, 'StartVoiceId', { identifier: 'StartVoiceId' });
    stream.next(greet);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(stream).render()));
    expect(content.StartAction).toEqual('StartVoiceId');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'CheckVoiceId',
      'DisconnectParticipant',
      'MessageParticipant',
      'StartVoiceIdStream',
    ]);
  });
});
