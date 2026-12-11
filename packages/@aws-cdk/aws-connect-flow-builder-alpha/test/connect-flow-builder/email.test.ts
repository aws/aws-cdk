import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  CreateContact,
  DisconnectParticipant,
  FlowContent,
  ParameterValue,
  OutboundEmailMessage,
  RenderMessageTemplate,
  StartOutboundEmailContact,
} from '../../connect-flow-builder';

const TEMPLATE_ARN = 'arn:aws:wisdom:us-east-1:111122223333:message-template/kb/template';
const KB_ARN = 'arn:aws:wisdom:us-east-1:111122223333:knowledge-base/kb';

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
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render(stack)));
  return content.Actions[0];
}

describe('CreateContact', () => {
  test('renders the only channel when none is given', () => {
    const create = new CreateContact(stack, 'Create', { identifier: 'Create' });
    create.next(end);

    expect(renderAction(create)).toEqual({
      Identifier: 'Create',
      Type: 'CreateContact',
      Parameters: { Channel: 'EMAIL' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('links the new contact to the current one', () => {
    const create = new CreateContact(stack, 'Create', { linkToCurrentContact: true });
    create.next(end);

    expect(renderAction(create).Parameters).toEqual({ Channel: 'EMAIL', RelatedContact: 'CURRENT' });
  });
});

describe('RenderMessageTemplate', () => {
  test('renders the template, the knowledge base and both required errors', () => {
    const render = new RenderMessageTemplate(stack, 'Render', {
      template: ParameterValue.fromString(TEMPLATE_ARN),
      knowledgeBase: ParameterValue.fromString(KB_ARN),
    });
    render.next(end);

    expect(renderAction(render).Parameters).toEqual({
      WisdomKnowledgeBaseArn: KB_ARN,
      WisdomMessageTemplateArn: TEMPLATE_ARN,
    });
    expect(renderAction(render).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'TemplateRenderingError' },
    ]);
  });
});

describe('StartOutboundEmailContact', () => {
  test('renders a plain-text message with sender, recipient and cc', () => {
    const send = new StartOutboundEmailContact(stack, 'Send', {
      from: { address: ParameterValue.fromString('support@example.com'), displayName: ParameterValue.fromString('Support') },
      to: { address: ParameterValue.fromJsonPath('$.Attributes.email') },
      cc: { address: ParameterValue.fromString('audit@example.com') },
      message: OutboundEmailMessage.text(ParameterValue.fromString('Hello'), ParameterValue.fromString('Body')),
    });
    send.next(end);

    expect(renderAction(send).Parameters).toEqual({
      FromEmailAddress: { EmailAddress: 'support@example.com', DisplayName: 'Support' },
      DestinationEmailAddress: { EmailAddress: '$.Attributes.email' },
      AdditionalEmailRecipients: { CcEmailAddresses: [{ EmailAddress: 'audit@example.com' }] },
      EmailMessage: {
        MessageSourceType: 'RAW',
        RawMessage: { Subject: 'Hello', Body: 'Body', ContentType: 'text/plain' },
      },
    });
  });

  test('renders a rendered template as an empty RAW message', () => {
    const send = new StartOutboundEmailContact(stack, 'Send', {
      from: { address: ParameterValue.fromString('support@example.com') },
      to: { address: ParameterValue.fromString('a@example.com') },
      message: OutboundEmailMessage.fromRenderedTemplate(),
    });
    send.next(end);

    expect(renderAction(send).Parameters.EmailMessage).toEqual({ MessageSourceType: 'RAW' });
  });

  test('renders a template message', () => {
    const send = new StartOutboundEmailContact(stack, 'Send', {
      from: { address: ParameterValue.fromString('support@example.com') },
      to: { address: ParameterValue.fromString('a@example.com') },
      message: OutboundEmailMessage.template(ParameterValue.fromString(TEMPLATE_ARN)),
    });
    send.next(end);

    expect(renderAction(send).Parameters.EmailMessage).toEqual({
      MessageSourceType: 'TEMPLATE',
      TemplatedMessage: { WisdomMessageTemplateArn: TEMPLATE_ARN },
    });
  });
});
