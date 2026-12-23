import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  ActionErrorType,
  AgentValue,
  CaseContactToLink,
  CaseContactToSearch,
  ContactContentType,
  CreatePersistentContactAssociation,
  DisconnectParticipant,
  EndFlowExecution,
  FlowContent,
  GetCaseId,
  LoadContactContent,
  LoadLambdaFunctionResult,
  OfferContactToAgent,
  ParameterValue,
  PersistentChatRehydrationType,
  TaskTemplateValue,
  UpdateContactTaskTemplate,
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

describe('LoadLambdaFunctionResult', () => {
  test('renders the invocation id and both required errors', () => {
    const load = new LoadLambdaFunctionResult(stack, 'Load', {
      identifier: 'Load',
      invocationId: ParameterValue.fromJsonPath('$.LambdaInvocation.InvocationId'),
    });
    load.next(end);

    expect(renderAction(load)).toEqual({
      Identifier: 'Load',
      Type: 'LoadLambdaFunctionResult',
      Parameters: { LambdaInvocationId: '$.LambdaInvocation.InvocationId' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'InProgress' },
        ],
      },
    });
  });

  test('routes InProgress somewhere other than next', () => {
    const poll = new EndFlowExecution(stack, 'Poll', { identifier: 'Poll' });
    const load = new LoadLambdaFunctionResult(stack, 'Load', {
      invocationId: ParameterValue.fromJsonPath('$.LambdaInvocation.InvocationId'),
    });
    load.addErrorTransition(ActionErrorType.IN_PROGRESS, poll);
    load.next(end);

    expect(renderAction(load).Transitions.Errors).toEqual([
      { NextAction: 'Poll', ErrorType: 'InProgress' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('LoadContactContent', () => {
  test('renders the only content type when none is given', () => {
    const load = new LoadContactContent(stack, 'Load');
    load.next(end);

    expect(renderAction(load).Parameters).toEqual({ ContentType: 'EmailMessage' });
    expect(renderAction(load).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('renders an explicit content type', () => {
    const load = new LoadContactContent(stack, 'Load', { contentType: ContactContentType.EMAIL_MESSAGE });
    load.next(end);

    expect(renderAction(load).Parameters).toEqual({ ContentType: 'EmailMessage' });
  });
});

describe('CreatePersistentContactAssociation', () => {
  test('renders the source contact and the rehydration type', () => {
    const persist = new CreatePersistentContactAssociation(stack, 'Persist', {
      sourceContactId: ParameterValue.fromJsonPath('$.Attributes.previousContactId'),
      rehydrationType: PersistentChatRehydrationType.FROM_SEGMENT,
    });
    persist.next(end);

    expect(renderAction(persist).Parameters).toEqual({
      SourceContactId: '$.Attributes.previousContactId',
      RehydrationType: 'From Segment',
    });
    expect(renderAction(persist).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('OfferContactToAgent', () => {
  test('renders the agent id', () => {
    const offer = new OfferContactToAgent(stack, 'Offer', {
      agentId: AgentValue.fromJsonPath('$.Attributes.agentId'),
    });
    offer.next(end);

    expect(renderAction(offer).Parameters).toEqual({ AgentId: '$.Attributes.agentId' });
    expect(renderAction(offer).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('UpdateContactTaskTemplate', () => {
  test('renders the task template id', () => {
    const template = new UpdateContactTaskTemplate(stack, 'Template', {
      taskTemplateId: TaskTemplateValue.fromString('template-1234'),
    });
    template.next(end);

    expect(renderAction(template).Parameters).toEqual({ TaskTemplateId: 'template-1234' });
    expect(renderAction(template).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('GetCaseId', () => {
  test('renders a search without a link and the three required errors', () => {
    const find = new GetCaseId(stack, 'Find', { contactToSearch: CaseContactToSearch.INITIAL });
    find.next(end);

    expect(renderAction(find).Parameters).toEqual({
      LinkContactToCase: 'false',
      ContactToSearch: 'Initial',
    });
    expect(renderAction(find).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'MultipleFound' },
      { NextAction: 'Disconnect', ErrorType: 'NoneFound' },
    ]);
  });

  test('linking a contact renders it and requires ContactNotLinked', () => {
    const find = new GetCaseId(stack, 'Find', {
      contactToSearch: CaseContactToSearch.PREVIOUS,
      contactToLink: CaseContactToLink.CURRENT,
    });
    find.next(end);

    expect(renderAction(find).Parameters).toEqual({
      LinkContactToCase: 'true',
      ContactToLink: 'Current',
      ContactToSearch: 'Previous',
    });
    expect(renderAction(find).Transitions.Errors.map((e: any) => e.ErrorType)).toEqual([
      'NoMatchingError', 'MultipleFound', 'NoneFound', 'ContactNotLinked',
    ]);
  });
});
