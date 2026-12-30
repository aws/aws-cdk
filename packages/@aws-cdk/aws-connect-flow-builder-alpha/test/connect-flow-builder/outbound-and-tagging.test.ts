import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  CheckOutboundCallStatus,
  CompleteOutboundCall,
  ContactFlowValue,
  DisconnectParticipant,
  DurationValue,
  EndFlowExecution,
  FlowContent,
  Message,
  MessageParticipant,
  ParameterValue,
  PreviousContactParticipantState,
  ResumeContact,
  StartOutboundChatContact,
  TagContact,
  TransferParticipantToThirdParty,
  UntagContact,
  UpdatePreviousContactParticipantState,
} from '../../lib';

const PHONE_NUMBER_ARN = 'arn:aws:connect:us-east-1:123456789012:phone-number/11111111-1111-1111-1111-111111111111';
const FLOW_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/22222222-2222-2222-2222-222222222222/contact-flow/33333333-3333-3333-3333-333333333333';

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

describe('TagContact', () => {
  test('renders the tags as a map, with the fall-through error the service requires', () => {
    const tag = new TagContact(stack, 'Tag', {
      identifier: 'Tag',
      tags: {
        tier: ParameterValue.fromString('gold'),
        campaign: ParameterValue.fromJsonPath('$.Attributes.campaignId'),
      },
    });
    tag.next(end);

    expect(renderAction(tag)).toEqual({
      Identifier: 'Tag',
      Type: 'TagContact',
      Parameters: {
        Tags: {
          tier: 'gold',
          campaign: '$.Attributes.campaignId',
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('a tag key may itself be a json path', () => {
    const tag = new TagContact(stack, 'Tag', {
      tags: { '$.Attributes.tierTagKey': ParameterValue.fromString('gold') },
    });
    tag.next(end);

    expect(renderAction(tag).Parameters).toEqual({
      Tags: { '$.Attributes.tierTagKey': 'gold' },
    });
  });

  test('an explicit error transition wins over the fall-through', () => {
    const tag = new TagContact(stack, 'Tag', {
      tags: { tier: ParameterValue.fromString('gold') },
    });
    const oops = new MessageParticipant(stack, 'Oops', {
      identifier: 'Oops',
      message: Message.text(ParameterValue.fromString('Sorry.')),
    });
    oops.next(end);
    tag.next(end);
    tag.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, oops);

    expect(renderAction(tag).Transitions.Errors).toEqual([
      { NextAction: 'Oops', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('UntagContact', () => {
  test('renders the tag keys as a list', () => {
    const untag = new UntagContact(stack, 'Untag', {
      identifier: 'Untag',
      tagKeys: [ParameterValue.fromString('tier'), ParameterValue.fromJsonPath('$.Attributes.tagToDrop')],
    });
    untag.next(end);

    expect(renderAction(untag)).toEqual({
      Identifier: 'Untag',
      Type: 'UntagContact',
      Parameters: {
        TagKeys: ['tier', '$.Attributes.tagToDrop'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });
});

describe('ResumeContact', () => {
  test('renders with no parameters at all', () => {
    const resume = new ResumeContact(stack, 'Resume', { identifier: 'Resume' });
    resume.next(end);

    expect(renderAction(resume)).toEqual({
      Identifier: 'Resume',
      Type: 'ResumeContact',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('takes no props at all', () => {
    const resume = new ResumeContact(stack, 'Resume');
    resume.next(end);

    expect(renderAction(resume).Type).toEqual('ResumeContact');
  });
});

describe('UpdatePreviousContactParticipantState', () => {
  test('renders the participant state', () => {
    const hold = new UpdatePreviousContactParticipantState(stack, 'Hold', {
      identifier: 'Hold',
      participantState: PreviousContactParticipantState.AGENT_ON_HOLD,
    });
    hold.next(end);

    expect(renderAction(hold)).toEqual({
      Identifier: 'Hold',
      Type: 'UpdatePreviousContactParticipantState',
      Parameters: { PreviousContactParticipantState: 'AgentOnHold' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test.each([
    [PreviousContactParticipantState.AGENT_ON_HOLD, 'AgentOnHold'],
    [PreviousContactParticipantState.CUSTOMER_ON_HOLD, 'CustomerOnHold'],
    [PreviousContactParticipantState.OFF_HOLD, 'OffHold'],
  ])('renders the state %p as %p', (state, rendered) => {
    const hold = new UpdatePreviousContactParticipantState(stack, 'Hold', {
      participantState: state,
    });
    hold.next(end);

    expect(renderAction(hold).Parameters).toEqual({ PreviousContactParticipantState: rendered });
  });
});

describe('CheckOutboundCallStatus', () => {
  test('renders every branch as an Equals condition and needs no parameters', () => {
    const person = new MessageParticipant(stack, 'Person', {
      identifier: 'Person',
      message: Message.text(ParameterValue.fromString('Hello.')),
    });
    person.next(end);
    const machine = new MessageParticipant(stack, 'Machine', {
      identifier: 'Machine',
      message: Message.text(ParameterValue.fromString('Please call us back.')),
    });
    machine.next(end);

    const status = new CheckOutboundCallStatus(stack, 'Status', { identifier: 'Status' });
    status.whenCallAnswered(person);
    status.whenVoicemailBeep(machine);
    status.whenVoicemailNoBeep(machine);
    status.whenNotDetected(person);
    status.next(end);

    expect(renderAction(status)).toEqual({
      Identifier: 'Status',
      Type: 'CheckOutboundCallStatus',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Person', Condition: { Operator: 'Equals', Operands: ['CallAnswered'] } },
          { NextAction: 'Machine', Condition: { Operator: 'Equals', Operands: ['VoicemailBeep'] } },
          { NextAction: 'Machine', Condition: { Operator: 'Equals', Operands: ['VoicemailNoBeep'] } },
          { NextAction: 'Person', Condition: { Operator: 'Equals', Operands: ['NotDetected'] } },
        ],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('fails for a result left unrouted, which the service rejects', () => {
    const status = new CheckOutboundCallStatus(stack, 'Status', { identifier: 'Status' });
    status.whenCallAnswered(end);
    status.whenVoicemailBeep(end);
    status.next(end);

    expect(() => renderAction(status))
      .toThrow(/must route all four of its branches, but whenVoicemailNoBeep\(\), whenNotDetected\(\) was not called/);
  });

  test('fails for no branches at all', () => {
    const status = new CheckOutboundCallStatus(stack, 'Status');
    status.next(end);

    expect(() => renderAction(status)).toThrow(/must route all four of its branches/);
  });

  test.each([
    ['whenCallAnswered', (s: CheckOutboundCallStatus, a: Action) => s.whenCallAnswered(a)],
    ['whenVoicemailBeep', (s: CheckOutboundCallStatus, a: Action) => s.whenVoicemailBeep(a)],
    ['whenVoicemailNoBeep', (s: CheckOutboundCallStatus, a: Action) => s.whenVoicemailNoBeep(a)],
    ['whenNotDetected', (s: CheckOutboundCallStatus, a: Action) => s.whenNotDetected(a)],
  ])('fails for %s called twice', (methodName, route) => {
    const status = new CheckOutboundCallStatus(stack, 'Status', { identifier: 'Status' });
    route(status, end);

    expect(() => route(status, end))
      .toThrow(new RegExp(`already has that branch; call ${methodName}\\(\\) only once`));
  });
});

describe('CompleteOutboundCall', () => {
  test('renders no parameters and no error transitions when nothing is set', () => {
    const dial = new CompleteOutboundCall(stack, 'Dial', { identifier: 'Dial' });
    dial.next(end);

    expect(renderAction(dial)).toEqual({
      Identifier: 'Dial',
      Type: 'CompleteOutboundCall',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [],
      },
    });
  });

  test('renders a caller id number and a connection time limit', () => {
    const dial = new CompleteOutboundCall(stack, 'Dial', {
      callerIdNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
    });
    dial.next(end);

    expect(renderAction(dial).Parameters).toEqual({
      CallerId: { Number: '+15145550100' },
      ConnectionTimeLimitSeconds: '30',
    });
  });

  test('the caller id number can be resolved per contact', () => {
    const dial = new CompleteOutboundCall(stack, 'Dial', {
      callerIdNumber: ParameterValue.fromJsonPath('$.Attributes.outboundNumber'),
    });
    dial.next(end);

    expect(renderAction(dial).Parameters).toEqual({
      CallerId: { Number: '$.Attributes.outboundNumber' },
    });
  });
});

describe('StartOutboundChatContact', () => {
  test('renders the endpoints, the subtype and the related contact', () => {
    const sms = new StartOutboundChatContact(stack, 'Sms', {
      identifier: 'Sms',
      sourcePhoneNumber: ParameterValue.fromString(PHONE_NUMBER_ARN),
      destinationPhoneNumber: ParameterValue.fromJsonPath('$.Attributes.customerNumber'),
      contactFlow: ContactFlowValue.fromString(FLOW_ARN),
      initialSystemMessage: ParameterValue.fromString('Here is the link we discussed.'),
      relateToCurrentContact: true,
    });
    sms.next(end);

    expect(renderAction(sms)).toEqual({
      Identifier: 'Sms',
      Type: 'StartOutboundChatContact',
      Parameters: {
        SourceEndpoint: { Address: PHONE_NUMBER_ARN, Type: 'CONNECT_PHONENUMBER_ARN' },
        DestinationEndpoint: { Address: '$.Attributes.customerNumber', Type: 'TELEPHONE_NUMBER' },
        ContactFlowArn: FLOW_ARN,
        ContactSubtype: 'connect:SMS',
        InitialSystemMessage: { Content: 'Here is the link we discussed.' },
        RelatedContact: 'CURRENT',
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('the initial message and the related contact are both optional', () => {
    const sms = new StartOutboundChatContact(stack, 'Sms', {
      sourcePhoneNumber: ParameterValue.fromString(PHONE_NUMBER_ARN),
      destinationPhoneNumber: ParameterValue.fromString('+15145550199'),
      contactFlow: ContactFlowValue.fromString(FLOW_ARN),
    });
    sms.next(end);

    expect(renderAction(sms).Parameters).toEqual({
      SourceEndpoint: { Address: PHONE_NUMBER_ARN, Type: 'CONNECT_PHONENUMBER_ARN' },
      DestinationEndpoint: { Address: '+15145550199', Type: 'TELEPHONE_NUMBER' },
      ContactFlowArn: FLOW_ARN,
      ContactSubtype: 'connect:SMS',
    });
  });

  test.each([false, undefined])('leaves the related contact out for relateToCurrentContact %p', (relateToCurrentContact) => {
    const sms = new StartOutboundChatContact(stack, 'Sms', {
      sourcePhoneNumber: ParameterValue.fromString(PHONE_NUMBER_ARN),
      destinationPhoneNumber: ParameterValue.fromString('+15145550199'),
      contactFlow: ContactFlowValue.fromString(FLOW_ARN),
      relateToCurrentContact,
    });
    sms.next(end);

    expect(renderAction(sms).Parameters.RelatedContact).toBeUndefined();
  });
});

describe('TransferParticipantToThirdParty', () => {
  test('renders every parameter, with the three errors the service requires while the flow continues', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      identifier: 'Third',
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      dtmfDigits: ParameterValue.fromString('123*#'),
      callerIdNumber: ParameterValue.fromString('+15145550199'),
      callerIdName: ParameterValue.fromString('Example Support'),
    });
    third.next(end);

    expect(renderAction(third)).toEqual({
      Identifier: 'Third',
      Type: 'TransferParticipantToThirdParty',
      Parameters: {
        ThirdPartyPhoneNumber: '+15145550100',
        ThirdPartyConnectionTimeLimitSeconds: '30',
        ContinueFlowExecution: 'True',
        ThirdPartyDTMFDigits: '123*#',
        CallerId: { Number: '+15145550199', Name: 'Example Support' },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'CallFailed' },
          { NextAction: 'Disconnect', ErrorType: 'ConnectionTimeLimitExceeded' },
        ],
      },
    });
  });

  test('the digits and both halves of the caller id are optional, and an empty caller id is left out entirely', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.minutes(10)),
    });
    third.next(end);

    expect(renderAction(third).Parameters).toEqual({
      ThirdPartyPhoneNumber: '+15145550100',
      ThirdPartyConnectionTimeLimitSeconds: '600',
      ContinueFlowExecution: 'True',
    });
  });

  test.each([true, undefined])('continueFlowExecution %p renders the True the service insists on', (continueFlowExecution) => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      continueFlowExecution,
    });
    third.next(end);

    expect(renderAction(third).Parameters.ContinueFlowExecution).toEqual('True');
  });

  test('a blind transfer renders False and drops the two errors the service then rejects', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      continueFlowExecution: false,
    });
    third.next(end);

    expect(renderAction(third).Parameters.ContinueFlowExecution).toEqual('False');
    expect(renderAction(third).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('an explicit error transition wins over the fall-through', () => {
    const apologise = new MessageParticipant(stack, 'Apologise', {
      identifier: 'Apologise',
      message: Message.text(ParameterValue.fromString('We could not reach them.')),
    });
    apologise.next(end);

    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
    });
    third.next(end);
    third.addErrorTransition(ActionErrorType.CALL_FAILED, apologise);

    expect(renderAction(third).Transitions.Errors).toEqual([
      { NextAction: 'Apologise', ErrorType: 'CallFailed' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'ConnectionTimeLimitExceeded' },
    ]);
  });

  test('the number, the digits and the caller id can all be resolved per contact', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromJsonPath('$.Attributes.supplierNumber'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      dtmfDigits: ParameterValue.fromJsonPath('$.Attributes.extension'),
      callerIdNumber: ParameterValue.fromJsonPath('$.Attributes.outboundNumber'),
      callerIdName: ParameterValue.fromJsonPath('$.External.agentName'),
    });
    third.next(end);

    expect(renderAction(third).Parameters).toEqual({
      ThirdPartyPhoneNumber: '$.Attributes.supplierNumber',
      ThirdPartyConnectionTimeLimitSeconds: '30',
      ContinueFlowExecution: 'True',
      ThirdPartyDTMFDigits: '$.Attributes.extension',
      CallerId: { Number: '$.Attributes.outboundNumber', Name: '$.External.agentName' },
    });
  });

  test('a caller id can carry only a number', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      callerIdNumber: ParameterValue.fromString('+15145550199'),
    });
    third.next(end);

    expect(renderAction(third).Parameters.CallerId).toEqual({ Number: '+15145550199' });
  });

  test('a caller id can carry only a name, which CreateCallbackContact would not accept', () => {
    const third = new TransferParticipantToThirdParty(stack, 'Third', {
      phoneNumber: ParameterValue.fromString('+15145550100'),
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
      callerIdName: ParameterValue.fromString('Example Support'),
    });
    third.next(end);

    expect(renderAction(third).Parameters.CallerId).toEqual({ Name: 'Example Support' });
  });
});

describe('the outbound and tagging block end to end', () => {
  test('an outbound flow can dial, branch on what answered and text a voicemail', () => {
    const stop = new EndFlowExecution(stack, 'Stop', { identifier: 'Stop' });

    const sms = new StartOutboundChatContact(stack, 'Sms', {
      identifier: 'Sms',
      sourcePhoneNumber: ParameterValue.fromString(PHONE_NUMBER_ARN),
      destinationPhoneNumber: ParameterValue.fromJsonPath('$.Attributes.customerNumber'),
      contactFlow: ContactFlowValue.fromString(FLOW_ARN),
    });
    sms.next(stop);

    const status = new CheckOutboundCallStatus(stack, 'Status', { identifier: 'Status' });
    status.whenCallAnswered(stop);
    status.whenVoicemailBeep(sms);
    status.whenVoicemailNoBeep(sms);
    status.whenNotDetected(stop);
    status.next(stop);

    const dial = new CompleteOutboundCall(stack, 'Dial', {
      identifier: 'Dial',
      connectionTimeLimit: DurationValue.of(Duration.seconds(30)),
    });
    dial.next(status);

    const tag = new TagContact(stack, 'Tag', {
      identifier: 'Tag',
      tags: { campaign: ParameterValue.fromJsonPath('$.Attributes.campaignId') },
    });
    tag.next(dial);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(tag).render()));
    expect(content.StartAction).toEqual('Tag');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'CheckOutboundCallStatus',
      'CompleteOutboundCall',
      'EndFlowExecution',
      'StartOutboundChatContact',
      'TagContact',
    ]);
  });

  test('a contact flow can hold the previous agent, retag the contact and resume it', () => {
    const resume = new ResumeContact(stack, 'Resume', { identifier: 'Resume' });
    resume.next(end);

    const untag = new UntagContact(stack, 'Untag', {
      identifier: 'Untag',
      tagKeys: [ParameterValue.fromString('tier')],
    });
    untag.next(resume);

    const tag = new TagContact(stack, 'Tag', {
      identifier: 'Tag',
      tags: { tier: ParameterValue.fromString('gold') },
    });
    tag.next(untag);

    const hold = new UpdatePreviousContactParticipantState(stack, 'Hold', {
      identifier: 'Hold',
      participantState: PreviousContactParticipantState.AGENT_ON_HOLD,
    });
    hold.next(tag);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(hold).render()));
    expect(content.StartAction).toEqual('Hold');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'DisconnectParticipant',
      'ResumeContact',
      'TagContact',
      'UntagContact',
      'UpdatePreviousContactParticipantState',
    ]);
  });
});
