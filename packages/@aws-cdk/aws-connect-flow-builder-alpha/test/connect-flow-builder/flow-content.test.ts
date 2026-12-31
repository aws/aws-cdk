import { Annotations as cdkAnnotations, App, Lazy, Stack, Tokenization } from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import * as connect from 'aws-cdk-lib/aws-connect';
import { Box } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Construct } from 'constructs';
import {
  ActionType,
  ContactFlowValue,
  DisconnectParticipant,
  FlowContent,
  Message,
  MessageParticipant,
  NonTerminalAction,
  ParameterValue,
  TransferToFlow,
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
    message: Message.text(ParameterValue.fromString('Hello.')),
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
      content: FlowContent.forFlow(message).render(),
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
      content: FlowContent.forModule(message).render(),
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
    const content = FlowContent.forFlow(message).render();
    message.next(end);

    expect(JSON.parse(stack.resolve(content)).Actions.map((a: any) => a.Identifier)).toEqual(['Message', 'End']);
  });

  test('attributes the content to the code that added each transition', () => {
    const previous = process.env.CDK_DEBUG;
    process.env.CDK_DEBUG = '1';
    try {
      const content = FlowContent.forFlow(message).render();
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
  function chainOf(count: number): MessageParticipant {
    let next: DisconnectParticipant | MessageParticipant = end;
    for (let i = count - 1; i >= 0; i--) {
      const m = new MessageParticipant(stack, `M${i}`, { message: Message.text(ParameterValue.fromString('Hi')) });
      m.next(next);
      next = m;
    }
    return next as MessageParticipant;
  }

  /** A contact flow whose content starts at `start`, so that synthesis renders and checks it. */
  function flowOf(start: MessageParticipant): void {
    new connect.CfnContactFlow(stack, 'Flow', {
      instanceArn: INSTANCE_ARN,
      name: 'big',
      type: 'CONTACT_FLOW',
      content: FlowContent.forFlow(start).render(),
    });
  }

  test('accepts a flow of exactly 250 actions without a warning', () => {
    const start = chainOf(249);
    flowOf(start);
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('more than the 250'));
    expect(JSON.parse(stack.resolve(FlowContent.forFlow(start).render())).Actions).toHaveLength(250);
  });

  test('warns, on the start action, about a flow of more than 250 actions', () => {
    const start = chainOf(250);
    flowOf(start);
    Annotations.fromStack(stack).hasWarning(`/${start.node.path}`, Match.stringLikeRegexp(
      'has 251 actions, more than the 250 Amazon Connect Customer accepts; move some of them into a flow module',
    ));
  });

  test('reports a duplicate identifier against the start action', () => {
    const start = new MessageParticipant(stack, 'Start', { identifier: 'Same', message: Message.text(ParameterValue.fromString('Hi')) });
    const other = new MessageParticipant(stack, 'Other', { identifier: 'Same', message: Message.text(ParameterValue.fromString('Hi')) });
    start.next(other);
    other.next(end);
    let error: unknown;
    try {
      stack.resolve(FlowContent.forFlow(start).render());
    } catch (e) {
      error = e;
    }
    expect((error as { constructPath?: string }).constructPath).toEqual(start.node.path);
  });
});

describe('default identifiers', () => {
  test('use the construct id, which survives moving the construct', () => {
    const inner = new Construct(stack, 'Inner');
    const greeting = new MessageParticipant(inner, 'Greeting', { message: Message.text(ParameterValue.fromString('Hi')) });
    greeting.next(end);

    expect(greeting.identifier).toEqual('Greeting');
  });

  test('drop characters Amazon Connect Customer does not accept', () => {
    expect(new MessageParticipant(stack, 'Menu (1)', { message: Message.text(ParameterValue.fromString('Hi')) }).identifier).toEqual('Menu 1');
    expect(new MessageParticipant(stack, 'Grüße.v2_x-y', { message: Message.text(ParameterValue.fromString('Hi')) }).identifier).toEqual('Grüße.v2_x-y');
  });

  test('are shortened with a hash past 50 characters', () => {
    const long = 'A'.repeat(60);
    const identifier = new MessageParticipant(stack, long, { message: Message.text(ParameterValue.fromString('Hi')) }).identifier;
    expect(identifier).toHaveLength(50);
    expect(identifier.startsWith('A'.repeat(42))).toBe(true);
  });

  test('fall back to a hash when no character is usable', () => {
    expect(new MessageParticipant(stack, '()', { message: Message.text(ParameterValue.fromString('Hi')) }).identifier).toMatch(/^[0-9a-f]{8}$/);
  });

  test('an explicit identifier wins', () => {
    expect(new MessageParticipant(stack, 'Greeting', { identifier: 'Greeting-Main', message: Message.text(ParameterValue.fromString('Hi')) }).identifier)
      .toEqual('Greeting-Main');
  });

  test('fails when two actions in one flow share a construct id', () => {
    const sales = new Construct(stack, 'Sales');
    const support = new Construct(stack, 'Support');
    const first = new MessageParticipant(sales, 'Step', { message: Message.text(ParameterValue.fromString('Hi')) });
    const second = new MessageParticipant(support, 'Step', { message: Message.text(ParameterValue.fromString('Hi')) });
    first.next(second);
    second.next(end);

    expect(() => stack.resolve(FlowContent.forFlow(first).render()))
      .toThrow(/two actions in the same flow share the identifier "Step": Stack\/Sales\/Step and Stack\/Support\/Step/);
  });
});

describe('unreachable actions', () => {
  /** A contact flow whose content starts at `start`. */
  function flowOf(id: string, start: MessageParticipant): void {
    new connect.CfnContactFlow(stack, id, {
      instanceArn: INSTANCE_ARN,
      name: id,
      type: 'CONTACT_FLOW',
      content: FlowContent.forFlow(start).render(),
    });
  }

  test('warns on an action that no flow reaches', () => {
    message.next(end);
    const stranded = new MessageParticipant(stack, 'Stranded', { message: Message.text(ParameterValue.fromString('Hi')) });
    stranded.next(end);
    flowOf('Flow', message);

    Annotations.fromStack(stack).hasWarning('/Stack/Stranded', Match.stringLikeRegexp(
      'action "Stranded" isn\'t reachable from any flow',
    ));
  });

  test('does not warn on actions some flow reaches', () => {
    message.next(end);
    flowOf('Flow', message);

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('reachable from any flow'));
  });

  test('counts an action reached by any of several flows', () => {
    message.next(end);
    const other = new MessageParticipant(stack, 'Other', { message: Message.text(ParameterValue.fromString('Hi')) });
    other.next(end);
    flowOf('First', message);
    flowOf('Second', other);

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('reachable from any flow'));
  });

  test('can be acknowledged', () => {
    message.next(end);
    const stranded = new MessageParticipant(stack, 'Stranded', { message: Message.text(ParameterValue.fromString('Hi')) });
    stranded.next(end);
    flowOf('Flow', message);
    cdkAnnotations.of(stranded).acknowledgeWarning('@aws-cdk/aws-connect-flow-builder-alpha:unreachableAction');

    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('reachable from any flow'));
  });
});

describe('custom action types', () => {
  /** An action this library doesn't model, written the way a user would. */
  class SendFax extends NonTerminalAction {
    constructor(scope: Construct, id: string) {
      super(scope, id, ActionType.of('SendFax'));
    }

    public renderParameters(): object {
      return { FaxNumber: '+15555550100' };
    }
  }

  test('a user-defined action renders into the flow like a built-in one', () => {
    const fax = new SendFax(stack, 'Fax');
    message.next(fax);
    fax.next(end);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(message).render()));
    expect(content.Actions.find((a: any) => a.Identifier === 'Fax')).toEqual({
      Identifier: 'Fax',
      Type: 'SendFax',
      Parameters: { FaxNumber: '+15555550100' },
      Transitions: { NextAction: 'End', Conditions: [], Errors: [] },
    });
  });

  test('built-in actions name their own type', () => {
    expect(message.actionType.name).toEqual('MessageParticipant');
  });

  test.each(['', 'Send Fax', '1Fax', 'Send-Fax'])('fails for the action type name %j', (name) => {
    expect(() => ActionType.of(name)).toThrow(/an action type is letters and digits starting with a letter/);
  });
});

describe('values that resolve later', () => {
  test('are escaped inside the content', () => {
    const quoted = new MessageParticipant(stack, 'Quoted', {
      message: Message.text(ParameterValue.fromString(Lazy.string({ produce: () => 'Say "hello"' }))),
    });
    quoted.next(end);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(quoted).render()));
    expect(content.Actions[0].Parameters.Text).toEqual('Say "hello"');
  });

  test('from a resource in the same app render as a CloudFormation reference', () => {
    const flow = new connect.CfnContactFlow(stack, 'Target', { instanceArn: INSTANCE_ARN, name: 't', type: 'CONTACT_FLOW', content: '{}' });
    const transfer = new TransferToFlow(stack, 'Transfer', { contactFlow: ContactFlowValue.fromContactFlow(flow) });
    transfer.next(end);

    const resolved = stack.resolve(FlowContent.forFlow(transfer).render());
    expect(JSON.stringify(resolved)).toContain('"Ref":"Target"');
  });
});
