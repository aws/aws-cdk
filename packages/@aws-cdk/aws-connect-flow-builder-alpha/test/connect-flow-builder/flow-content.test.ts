import { App, Lazy, Stack, Tokenization } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as connect from 'aws-cdk-lib/aws-connect';
import { Box } from 'aws-cdk-lib/core/lib/helpers-internal';
import {
  DisconnectParticipant,
  FlowContent,
  MessageParticipant,
  ParameterValue,
} from '../../lib';

const INSTANCE_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111';

let stack: Stack;
let end: DisconnectParticipant;
let message: MessageParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'End' });
  message = new MessageParticipant(stack, 'Message', {
    identifier: 'Message',
    text: ParameterValue.fromString('Hello.'),
  });
});

/**
 * The parsed flow language document of the only resource of `type`.
 */
function contentOf(type: string): any {
  return JSON.parse(Object.values(Template.fromStack(stack).findResources(type))[0].Properties.Content);
}

describe('FlowContent', () => {
  test('forFlow renders a contact flow document for CfnContactFlow', () => {
    message.next(end);

    new connect.CfnContactFlow(stack, 'Flow', {
      instanceArn: INSTANCE_ARN,
      name: 'inbound',
      type: 'CONTACT_FLOW',
      content: FlowContent.forFlow(message).render(stack),
    });

    const content = contentOf('AWS::Connect::ContactFlow');
    expect(content.Version).toEqual('2019-10-30');
    expect(content.StartAction).toEqual('Message');
    expect(content.Actions.map((a: any) => a.Identifier)).toEqual(['Message', 'End']);
    // Rejected by Amazon Connect on a contact flow.
    expect(content).not.toHaveProperty('Settings');
  });

  test('forModule renders a module document, with the interface it exposes, for CfnContactFlowModule', () => {
    message.next(end);

    new connect.CfnContactFlowModule(stack, 'Module', {
      instanceArn: INSTANCE_ARN,
      name: 'authenticate-caller',
      content: FlowContent.forModule(message).render(stack),
    });

    expect(contentOf('AWS::Connect::ContactFlowModule').Settings).toEqual({
      InputParameters: [],
      OutputParameters: [],
      Transitions: [
        { DisplayName: 'Success', ReferenceName: 'Success', Description: '' },
        { DisplayName: 'Error', ReferenceName: 'Error', Description: '' },
      ],
    });
  });

  test('includes transitions added after the content was rendered', () => {
    const content = FlowContent.forFlow(message).render(stack);
    message.next(end);

    expect(JSON.parse(stack.resolve(content)).Actions.map((a: any) => a.Identifier)).toEqual(['Message', 'End']);
  });

  test('attributes the content to the code that added each transition', () => {
    const previous = process.env.CDK_DEBUG;
    process.env.CDK_DEBUG = '1';
    try {
      const content = FlowContent.forFlow(message).render(stack);
      message.next(end);

      const box = Tokenization.reverseString(content).firstToken;
      expect(Box.isBox(box)).toBe(true);
      // One trace, for the next() call above.
      expect((box as any).getStackTraces()).toHaveLength(1);
    } finally {
      process.env.CDK_DEBUG = previous;
    }
  });
});

describe('Amazon Connect flow limits', () => {
  /** A straight line of `count` messages ending in `end`. */
  function chainOf(count: number, text: (i: number) => string = () => 'Hi'): MessageParticipant {
    let next: DisconnectParticipant | MessageParticipant = end;
    for (let i = count - 1; i >= 0; i--) {
      const m = new MessageParticipant(stack, `M${i}`, { text: ParameterValue.fromString(text(i)) });
      m.next(next);
      next = m;
    }
    return next as MessageParticipant;
  }

  test('accepts a flow of exactly 250 actions', () => {
    const start = chainOf(249);
    expect(JSON.parse(stack.resolve(FlowContent.forFlow(start).render(stack))).Actions).toHaveLength(250);
  });

  test('fails for a flow of more than 250 actions', () => {
    const start = chainOf(250);
    expect(() => stack.resolve(FlowContent.forFlow(start).render(stack)))
      .toThrow(/has 251 actions, more than the 250 Amazon Connect accepts; move some of them into a flow module/);
  });

  test('fails for content longer than 524,288 characters', () => {
    const start = chainOf(2, () => 'x'.repeat(270_000));
    expect(() => stack.resolve(FlowContent.forFlow(start).render(stack)))
      .toThrow(/renders to \d+ characters, more than the 524288 Amazon Connect accepts/);
  });

  test('does not check the length of content that resolves later', () => {
    const start = chainOf(2, (i) => (i === 0 ? Lazy.string({ produce: () => 'x' }) : 'x'.repeat(530_000)));
    expect(() => stack.resolve(FlowContent.forFlow(start).render(stack))).not.toThrow();
  });
});
