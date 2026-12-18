import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  EndFlowExecution,
  FlowContent,
  LambdaFunctionValue,
  GetOutboundCommunicationStatus,
  ParameterValue,
  PutDialRequest,
  PutLambdaInvokeRequest,
  SendOutboundEmail,
  SendSMS,
  SendWhatsAppMessage,
} from '../../connect-flow-builder';

const TEMPLATE_ARN = 'arn:aws:wisdom:us-east-1:111122223333:message-template/kb/template';
const KB_ARN = 'arn:aws:wisdom:us-east-1:111122223333:knowledge-base/kb';
const PHONE_ARN = 'arn:aws:connect:us-east-1:111122223333:phone-number/number';

let stack: Stack;
let end: EndFlowExecution;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new EndFlowExecution(stack, 'End', { identifier: 'End' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
  return content.Actions[0];
}

describe('SendSMS', () => {
  test('renders the template, the knowledge base and the one required error', () => {
    const send = new SendSMS(stack, 'Send', {
      identifier: 'Send',
      template: ParameterValue.fromString(TEMPLATE_ARN),
      knowledgeBase: ParameterValue.fromString(KB_ARN),
    });
    send.next(end);

    expect(renderAction(send)).toEqual({
      Identifier: 'Send',
      Type: 'SendSMS',
      Parameters: {
        Message: {
          MessageSourceType: 'TEMPLATE',
          TemplatedMessage: { WisdomKnowledgeBaseArn: KB_ARN, WisdomMessageTemplateArn: TEMPLATE_ARN },
        },
      },
      Transitions: {
        NextAction: 'End',
        Conditions: [],
        Errors: [{ NextAction: 'End', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('renders the source number and message storage', () => {
    const send = new SendSMS(stack, 'Send', {
      template: ParameterValue.fromString(TEMPLATE_ARN),
      knowledgeBase: ParameterValue.fromString(KB_ARN),
      sourcePhoneNumber: ParameterValue.fromString(PHONE_ARN),
      storeMessage: true,
    });
    send.next(end);

    expect(renderAction(send).Parameters).toMatchObject({
      SourceEndpoint: { Address: PHONE_ARN, Type: 'CONNECT_PHONENUMBER_ARN' },
      MessageStorageConfig: { Enabled: 'true' },
    });
  });
});

describe('SendWhatsAppMessage', () => {
  test('renders under its own action type', () => {
    const send = new SendWhatsAppMessage(stack, 'Send', {
      template: ParameterValue.fromString(TEMPLATE_ARN),
      knowledgeBase: ParameterValue.fromString(KB_ARN),
      storeMessage: false,
    });
    send.next(end);

    expect(renderAction(send).Type).toEqual('SendWhatsAppMessage');
    expect(renderAction(send).Parameters.MessageStorageConfig).toEqual({ Enabled: 'false' });
  });
});

describe('SendOutboundEmail', () => {
  test('renders a template without a knowledge base or sender', () => {
    const send = new SendOutboundEmail(stack, 'Send', { template: ParameterValue.fromString(TEMPLATE_ARN) });
    send.next(end);

    expect(renderAction(send).Parameters).toEqual({
      EmailMessage: {
        MessageSourceType: 'TEMPLATE',
        TemplatedMessage: { WisdomMessageTemplateArn: TEMPLATE_ARN },
      },
    });
  });

  test('renders the sender', () => {
    const send = new SendOutboundEmail(stack, 'Send', {
      template: ParameterValue.fromString(TEMPLATE_ARN),
      from: { address: ParameterValue.fromString('support@example.com') },
    });
    send.next(end);

    expect(renderAction(send).Parameters.FromEmailAddress).toEqual({ EmailAddress: 'support@example.com' });
  });
});

describe('PutDialRequest', () => {
  test('renders no parameters and no required errors by default', () => {
    const dial = new PutDialRequest(stack, 'Dial');
    dial.next(end);

    expect(renderAction(dial).Parameters).toEqual({});
    expect(renderAction(dial).Transitions.Errors).toEqual([]);
  });

  test('renders every option', () => {
    const segment = 'arn:aws:profile:us-east-1:111122223333:domains/d/segment-definitions/s';
    const dial = new PutDialRequest(stack, 'Dial', {
      engagementPreferenceIndex: 2,
      sourcePhoneNumber: ParameterValue.fromString('+15555550100'),
      onlyIfInSegment: ParameterValue.fromString(segment),
      attributes: { reason: ParameterValue.fromString('renewal') },
    });
    dial.next(end);

    expect(renderAction(dial).Parameters).toEqual({
      ProfileEngagementPreferenceConfig: { EngagementPreferenceIndex: '2' },
      SourceEndpoint: { Address: '+15555550100', Type: 'TELEPHONE_NUMBER' },
      DialCriteria: [{ CheckSegmentMembershipForCustomerProfile: { SegmentArn: segment } }],
      Attributes: { reason: 'renewal' },
    });
  });
});

describe('PutLambdaInvokeRequest', () => {
  test('renders the function and the one required error', () => {
    const invoke = new PutLambdaInvokeRequest(stack, 'Invoke', {
      lambdaFunction: LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:111122223333:function:fn'),
    });
    invoke.next(end);

    expect(renderAction(invoke).Parameters).toEqual({
      LambdaFunctionArn: 'arn:aws:lambda:us-east-1:111122223333:function:fn',
    });
    expect(renderAction(invoke).Transitions.Errors).toEqual([{ NextAction: 'End', ErrorType: 'NoMatchingError' }]);
  });
});

describe('GetOutboundCommunicationStatus', () => {
  test('renders the communication ids and no required errors', () => {
    const status = new GetOutboundCommunicationStatus(stack, 'Status', {
      communicationIds: [ParameterValue.fromJsonPath('$.OutboundCommunication.Latest.Id')],
    });
    status.next(end);

    expect(renderAction(status).Parameters).toEqual({
      OutboundCommunicationIds: ['$.OutboundCommunication.Latest.Id'],
    });
    expect(renderAction(status).Transitions.Errors).toEqual([]);
  });
});
