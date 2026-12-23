import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  ActionErrorType,
  ContactFlowValue,
  CreateCase,
  CreateTask,
  CreateWisdomSession,
  DisconnectParticipant,
  DurationValue,
  FlowContent,
  GetCase,
  MessageParticipant,
  ParameterValue,
  TaskReferenceType,
  TaskSchedule,
  UpdateCase,
} from '../../connect-flow-builder';

const TEMPLATE_ID = 'ae26b959-7a0e-40d7-8bb4-71f033761472';
const TASK_FLOW_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/contact-flow/22222222-2222-2222-2222-222222222222';
const ASSISTANT_ARN = 'arn:aws:wisdom:us-east-1:123456789012:assistant/33333333-3333-3333-3333-333333333333';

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

describe('CreateCase', () => {
  test('renders the template, the link choice and the case fields', () => {
    const openCase = new CreateCase(stack, 'OpenCase', {
      identifier: 'OpenCase',
      caseTemplateId: ParameterValue.fromString(TEMPLATE_ID),
      linkContactToCase: true,
      caseFields: {
        title: ParameterValue.fromString('Broken widget'),
        customer_id: ParameterValue.fromJsonPath('$.Attributes.customerId'),
      },
    });
    openCase.next(end);

    expect(renderAction(openCase)).toEqual({
      Identifier: 'OpenCase',
      Type: 'CreateCase',
      Parameters: {
        CaseTemplateId: TEMPLATE_ID,
        LinkContactToCase: 'true',
        CaseRequestFields: {
          title: 'Broken widget',
          customer_id: '$.Attributes.customerId',
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'ContactNotLinked' },
        ],
      },
    });
  });

  test('an unlinked case needs no ContactNotLinked transition, which the service rejects', () => {
    const openCase = new CreateCase(stack, 'OpenCase', {
      caseTemplateId: ParameterValue.fromString(TEMPLATE_ID),
      linkContactToCase: false,
    });
    openCase.next(end);

    const rendered = renderAction(openCase);
    expect(rendered.Parameters).toEqual({
      CaseTemplateId: TEMPLATE_ID,
      LinkContactToCase: 'false',
    });
    expect(rendered.Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('a case field key may itself be a json path', () => {
    const openCase = new CreateCase(stack, 'OpenCase', {
      caseTemplateId: ParameterValue.fromJsonPath('$.Attributes.templateId'),
      linkContactToCase: false,
      caseFields: { '$.Attributes.fieldName': ParameterValue.fromJsonPath('$.Attributes.fieldValue') },
    });
    openCase.next(end);

    expect(renderAction(openCase).Parameters).toEqual({
      CaseTemplateId: '$.Attributes.templateId',
      LinkContactToCase: 'false',
      CaseRequestFields: { '$.Attributes.fieldName': '$.Attributes.fieldValue' },
    });
  });

  test('an explicit ContactNotLinked transition wins over the fall-through', () => {
    const apologise = new MessageParticipant(stack, 'Apologise', {
      identifier: 'Apologise',
      text: ParameterValue.fromString('Sorry.'),
    });
    apologise.next(end);

    const openCase = new CreateCase(stack, 'OpenCase', {
      caseTemplateId: ParameterValue.fromString(TEMPLATE_ID),
      linkContactToCase: true,
    });
    openCase.next(end);
    openCase.addErrorTransition(ActionErrorType.CONTACT_NOT_LINKED, apologise);

    expect(renderAction(openCase).Transitions.Errors).toEqual([
      { NextAction: 'Apologise', ErrorType: 'ContactNotLinked' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('UpdateCase', () => {
  test('renders the case id, the link choice and the fields to write', () => {
    const noteCall = new UpdateCase(stack, 'NoteCall', {
      identifier: 'NoteCall',
      caseId: ParameterValue.fromJsonPath('$.Case.case_id'),
      linkContactToCase: false,
      caseFields: { last_contact_channel: ParameterValue.fromString('VOICE') },
    });
    noteCall.next(end);

    expect(renderAction(noteCall)).toEqual({
      Identifier: 'NoteCall',
      Type: 'UpdateCase',
      Parameters: {
        CaseId: '$.Case.case_id',
        LinkContactToCase: 'false',
        CaseRequestFields: { last_contact_channel: 'VOICE' },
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

  test('a linked case adds the ContactNotLinked transition', () => {
    const noteCall = new UpdateCase(stack, 'NoteCall', {
      caseId: ParameterValue.fromJsonPath('$.Attributes.caseId'),
      linkContactToCase: true,
    });
    noteCall.next(end);

    expect(renderAction(noteCall).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'ContactNotLinked' },
    ]);
  });
});

describe('GetCase', () => {
  test('renders the search, the fields to read back and all three required errors', () => {
    const findCase = new GetCase(stack, 'FindCase', {
      identifier: 'FindCase',
      linkContactToCase: true,
      customerId: ParameterValue.fromJsonPath('$.Attributes.customerId'),
      useLastUpdatedCase: true,
      searchFields: { order_id: ParameterValue.fromJsonPath('$.Attributes.orderId') },
      responseFields: ['title', 'status'],
    });
    findCase.next(end);

    expect(renderAction(findCase)).toEqual({
      Identifier: 'FindCase',
      Type: 'GetCase',
      Parameters: {
        LinkContactToCase: 'true',
        CustomerId: '$.Attributes.customerId',
        GetLastUpdatedCase: 'true',
        CaseRequestFields: { order_id: '$.Attributes.orderId' },
        CaseResponseFields: ['title', 'status'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'MultipleFound' },
          { NextAction: 'Disconnect', ErrorType: 'NoneFound' },
          { NextAction: 'Disconnect', ErrorType: 'ContactNotLinked' },
        ],
      },
    });
  });

  test('everything but the link choice is optional', () => {
    const findCase = new GetCase(stack, 'FindCase', { linkContactToCase: false });
    findCase.next(end);

    const rendered = renderAction(findCase);
    expect(rendered.Parameters).toEqual({ LinkContactToCase: 'false' });
    expect(rendered.Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'MultipleFound' },
      { NextAction: 'Disconnect', ErrorType: 'NoneFound' },
    ]);
  });

  test.each([true, false])('renders useLastUpdatedCase %p', (useLastUpdatedCase) => {
    const findCase = new GetCase(stack, 'FindCase', { linkContactToCase: false, useLastUpdatedCase });
    findCase.next(end);

    expect(renderAction(findCase).Parameters.GetLastUpdatedCase).toEqual(`${useLastUpdatedCase}`);
  });
});

describe('CreateTask', () => {
  test('renders the name, the flow, the attributes and the references', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      identifier: 'FileFollowUp',
      name: ParameterValue.fromString('Call the customer back'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      description: ParameterValue.fromJsonPath('$.Attributes.reason'),
      attributes: { orderId: ParameterValue.fromJsonPath('$.Attributes.orderId') },
      references: {
        'Order page': {
          type: TaskReferenceType.URL,
          value: ParameterValue.fromString('https://example.com/orders/1234'),
        },
      },
      taskTemplateId: TEMPLATE_ID,
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp)).toEqual({
      Identifier: 'FileFollowUp',
      Type: 'CreateTask',
      Parameters: {
        Name: 'Call the customer back',
        ContactFlowId: TASK_FLOW_ARN,
        Description: '$.Attributes.reason',
        Attributes: { orderId: '$.Attributes.orderId' },
        References: {
          'Order page': { Type: 'URL', Value: 'https://example.com/orders/1234' },
        },
        TaskTemplateId: TEMPLATE_ID,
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

  test('only the name and the flow are required', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      name: ParameterValue.fromJsonPath('$.Attributes.taskName'),
      contactFlow: ContactFlowValue.fromJsonPath('$.Attributes.taskFlow'),
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp).Parameters).toEqual({
      Name: '$.Attributes.taskName',
      ContactFlowId: '$.Attributes.taskFlow',
    });
  });

  test('a delayed task renders DelaySeconds and nothing else', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      name: ParameterValue.fromString('Later'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      schedule: TaskSchedule.afterDelay(DurationValue.of(Duration.hours(1))),
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp).Parameters).toEqual({
      Name: 'Later',
      ContactFlowId: TASK_FLOW_ARN,
      DelaySeconds: '3600',
    });
  });

  test('a scheduled task renders ScheduledTime and nothing else', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      name: ParameterValue.fromString('Then'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      schedule: TaskSchedule.at(ParameterValue.fromJsonPath('$.Attributes.dueAt')),
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp).Parameters).toEqual({
      Name: 'Then',
      ContactFlowId: TASK_FLOW_ARN,
      ScheduledTime: '$.Attributes.dueAt',
    });
  });

  test('the maximum delay Amazon Connect documents is accepted', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      name: ParameterValue.fromString('Later'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      schedule: TaskSchedule.afterDelay(DurationValue.of(Duration.days(6))),
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp).Parameters.DelaySeconds).toEqual('518400');
  });

  test.each([
    [TaskReferenceType.ATTACHMENT, 'ATTACHMENT'],
    [TaskReferenceType.DATE, 'DATE'],
    [TaskReferenceType.EMAIL_MESSAGE_PLAIN_TEXT_REDACTED, 'EMAIL_MESSAGE_PLAIN_TEXT_REDACTED'],
  ])('renders the reference type %p as %p', (type, rendered) => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      name: ParameterValue.fromString('Look'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      references: { Thing: { type, value: ParameterValue.fromString('x') } },
    });
    fileFollowUp.next(end);

    expect(renderAction(fileFollowUp).Parameters.References).toEqual({
      Thing: { Type: rendered, Value: 'x' },
    });
  });
});

describe('CreateWisdomSession', () => {
  test('renders the assistant arn', () => {
    const startAssistant = new CreateWisdomSession(stack, 'StartAssistant', {
      identifier: 'StartAssistant',
      assistant: ParameterValue.fromString(ASSISTANT_ARN),
    });
    startAssistant.next(end);

    expect(renderAction(startAssistant)).toEqual({
      Identifier: 'StartAssistant',
      Type: 'CreateWisdomSession',
      Parameters: { WisdomAssistantArn: ASSISTANT_ARN },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('the assistant can be chosen per contact', () => {
    const startAssistant = new CreateWisdomSession(stack, 'StartAssistant', {
      assistant: ParameterValue.fromJsonPath('$.Attributes.assistantArn'),
    });
    startAssistant.next(end);

    expect(renderAction(startAssistant).Parameters).toEqual({
      WisdomAssistantArn: '$.Attributes.assistantArn',
    });
  });
});

describe('the case and task block end to end', () => {
  test('a flow can find a case, update it, open one when there is none and file a task', () => {
    const fileFollowUp = new CreateTask(stack, 'FileFollowUp', {
      identifier: 'FileFollowUp',
      name: ParameterValue.fromString('Call the customer back'),
      contactFlow: ContactFlowValue.fromString(TASK_FLOW_ARN),
      schedule: TaskSchedule.afterDelay(DurationValue.of(Duration.hours(4))),
    });
    fileFollowUp.next(end);

    const noteCall = new UpdateCase(stack, 'NoteCall', {
      identifier: 'NoteCall',
      caseId: ParameterValue.fromJsonPath('$.Case.case_id'),
      linkContactToCase: false,
      caseFields: { last_contact_channel: ParameterValue.fromString('VOICE') },
    });
    noteCall.next(fileFollowUp);

    const openCase = new CreateCase(stack, 'OpenCase', {
      identifier: 'OpenCase',
      caseTemplateId: ParameterValue.fromString(TEMPLATE_ID),
      linkContactToCase: true,
      caseFields: { title: ParameterValue.fromString('Broken widget') },
    });
    openCase.next(noteCall);

    const findCase = new GetCase(stack, 'FindCase', {
      identifier: 'FindCase',
      linkContactToCase: true,
      searchFields: { order_id: ParameterValue.fromJsonPath('$.Attributes.orderId') },
      responseFields: ['title'],
    });
    findCase.next(noteCall);
    findCase.addErrorTransition(ActionErrorType.NONE_FOUND, openCase);

    const startAssistant = new CreateWisdomSession(stack, 'StartAssistant', {
      identifier: 'StartAssistant',
      assistant: ParameterValue.fromString(ASSISTANT_ARN),
    });
    startAssistant.next(findCase);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAssistant).render()));
    expect(content.StartAction).toEqual('StartAssistant');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'CreateCase',
      'CreateTask',
      'CreateWisdomSession',
      'DisconnectParticipant',
      'GetCase',
      'UpdateCase',
    ]);
  });
});
