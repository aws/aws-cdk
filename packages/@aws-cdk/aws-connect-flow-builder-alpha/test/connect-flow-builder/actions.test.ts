import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  Compare,
  Condition,
  DisconnectParticipant,
  FlowContent,
  MediaSourceType,
  MediaType,
  Message,
  MessageParticipant,
  ParameterValue,
  PromptValue,
} from '../../lib';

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

describe('DisconnectParticipant', () => {
  test('renders a terminal action with empty transitions and parameters', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });

    expect(render(end)).toEqual({
      Version: '2019-10-30',
      StartAction: 'Disconnect',
      Actions: [{
        Identifier: 'Disconnect',
        Type: 'DisconnectParticipant',
        Transitions: {},
        Parameters: {},
      }],
    });
  });
});

describe('MessageParticipant', () => {
  test('renders every message parameter', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const message = new MessageParticipant(stack, 'Message', {
      identifier: 'Identifier',
      message: Message.media({
        uri: ParameterValue.fromString('s3://foo'),
        sourceType: MediaSourceType.S3,
        mediaType: MediaType.AUDIO,
      }),
      skipWhenDtmfBufferEnabled: true,
    });
    message.next(end);
    message.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, end);

    expect(render(message).Actions[0]).toEqual({
      Identifier: 'Identifier',
      Type: 'MessageParticipant',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ ErrorType: 'NoMatchingError', NextAction: 'Disconnect' }],
      },
      Parameters: {
        Media: { Uri: 's3://foo', SourceType: 'S3', MediaType: 'Audio' },
        SkipWhenDTMFBufferEnabled: 'true',
      },
    });
  });

  test('renders promptId and omits the other message parameters', () => {
    const message = new MessageParticipant(stack, 'Message', { message: Message.prompt(PromptValue.fromString('abc-123')) });
    message.next(new DisconnectParticipant(stack, 'End'));

    expect(render(message).Actions[0].Parameters).toEqual({ PromptId: 'abc-123' });
  });

  test('renders text and omits the other message parameters', () => {
    const message = new MessageParticipant(stack, 'Message', { message: Message.text(ParameterValue.fromString('Hello')) });
    message.next(new DisconnectParticipant(stack, 'End'));

    expect(render(message).Actions[0].Parameters).toEqual({ Text: 'Hello' });
  });

  test('renders ssml and omits the other message parameters', () => {
    const message = new MessageParticipant(stack, 'Message', {
      message: Message.ssml(ParameterValue.fromString('<speak>Hello</speak>')),
    });
    message.next(new DisconnectParticipant(stack, 'End'));

    expect(render(message).Actions[0].Parameters).toEqual({ SSML: '<speak>Hello</speak>' });
  });

  test('omits skipWhenDtmfBufferEnabled when it is not set', () => {
    const message = new MessageParticipant(stack, 'Message', { message: Message.text(ParameterValue.fromString('Hello')) });
    message.next(new DisconnectParticipant(stack, 'End'));

    expect(render(message).Actions[0].Parameters).not.toHaveProperty('SkipWhenDTMFBufferEnabled');
  });
});

describe('Compare', () => {
  test('renders the comparison value and its conditions', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const compare = new Compare(stack, 'Compare', {
      identifier: 'Identifier',
      comparisonValue: ParameterValue.fromJsonPath('$.Attributes.MyAttribute'),
    });
    compare.when(Condition.isEqualTo('MyValue'), end);
    compare.next(end);
    compare.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, end);

    expect(render(compare).Actions[0]).toEqual({
      Identifier: 'Identifier',
      Type: 'Compare',
      Transitions: {
        NextAction: 'Disconnect',
        Errors: [
          { ErrorType: 'NoMatchingError', NextAction: 'Disconnect' },
          { ErrorType: 'NoMatchingCondition', NextAction: 'Disconnect' },
        ],
        Conditions: [{
          NextAction: 'Disconnect',
          Condition: { Operator: 'Equals', Operands: ['MyValue'] },
        }],
      },
      Parameters: { ComparisonValue: '$.Attributes.MyAttribute' },
    });
  });

  test('routes the required NoMatchingCondition error to the default transition', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const fallback = new MessageParticipant(stack, 'Fallback', {
      identifier: 'Fallback',
      message: Message.text(ParameterValue.fromString('No match.')),
    });
    fallback.next(end);
    const compare = new Compare(stack, 'Compare', { comparisonValue: ParameterValue.fromJsonPath('$.Attributes.tier') });
    compare.when(Condition.isEqualTo('gold'), end);
    compare.next(fallback);

    expect(render(compare).Actions[0].Transitions.Errors).toEqual([
      { ErrorType: 'NoMatchingCondition', NextAction: 'Fallback' },
    ]);
  });

  test('an explicit NoMatchingCondition transition wins over the automatic one', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const fallback = new MessageParticipant(stack, 'Fallback', {
      identifier: 'Fallback',
      message: Message.text(ParameterValue.fromString('No match.')),
    });
    fallback.next(end);
    const compare = new Compare(stack, 'Compare', { comparisonValue: ParameterValue.fromJsonPath('$.Attributes.tier') });
    compare.when(Condition.isEqualTo('gold'), end);
    compare.next(end);
    compare.addErrorTransition(ActionErrorType.NO_MATCHING_CONDITION, fallback);

    expect(render(compare).Actions[0].Transitions.Errors).toEqual([
      { ErrorType: 'NoMatchingCondition', NextAction: 'Fallback' },
    ]);
  });

  test('fails when no condition was added', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const compare = new Compare(stack, 'Compare', {
      identifier: 'Identifier',
      comparisonValue: ParameterValue.fromJsonPath('$.Attributes.tier'),
    });
    compare.next(end);

    expect(() => render(compare)).toThrow(/has nothing to compare against.*call when\(\) on it at least once/);
  });

  test('renders conditions in the order they were added', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
    const compare = new Compare(stack, 'Compare', { comparisonValue: ParameterValue.fromJsonPath('$.Attributes.tier') });
    compare.when(Condition.textStartsWith('go'), end);
    compare.when(Condition.numberGreaterThan(5), end);
    compare.next(end);

    expect(render(compare).Actions[0].Transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'TextStartsWith', Operands: ['go'] } },
      { NextAction: 'Disconnect', Condition: { Operator: 'NumberGreaterThan', Operands: ['5'] } },
    ]);
  });

  describe('combined conditions', () => {
    test('render Exists and KeyExists inside a combined condition in the form Amazon Connect Customer accepts', () => {
      // Shape accepted by CreateContactFlow on an instance with enhanced compare enabled.
      const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
      const compare = new Compare(stack, 'Compare');
      compare.when(Condition.and(
        Condition.exists(ParameterValue.fromJsonPath('$.Attributes.b')),
        Condition.keyExists('c', ParameterValue.fromJsonPath('$.Attributes')),
      ), end);
      compare.next(end);

      expect(render(compare).Actions[0].Transitions.Conditions[0].Condition).toEqual({
        Operator: 'And',
        Operands: [
          { Operator: 'Exists', Operands: ['$.Attributes.b'] },
          { Operator: 'KeyExists', Operands: ['$.Attributes', 'c'] },
        ],
      });
    });

    test('render Exists and KeyExists on their own against comparisonValue', () => {
      const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
      const compare = new Compare(stack, 'Compare', { comparisonValue: ParameterValue.fromJsonPath('$.Attributes.cfg') });
      compare.when(Condition.exists(), end);
      compare.when(Condition.keyExists('c'), end);
      compare.next(end);

      const action = render(compare).Actions[0];
      expect(action.Parameters).toEqual({ ComparisonValue: '$.Attributes.cfg' });
      expect(action.Transitions.Conditions.map((c: any) => c.Condition)).toEqual([
        { Operator: 'Exists', Operands: [] },
        { Operator: 'KeyExists', Operands: ['c'] },
      ]);
    });

    test('fails when Exists or KeyExists inside a combined condition has no subject', () => {
      expect(() => Condition.or(Condition.exists(), Condition.isEqualTo('gold', ParameterValue.fromJsonPath('$.Attributes.t'))))
        .toThrow(/every condition combined with Or must name the value it tests/);
      expect(() => Condition.and(Condition.keyExists('c'), Condition.exists(ParameterValue.fromJsonPath('$.Attributes.b'))))
        .toThrow(/every condition combined with And must name the value it tests/);
    });

    test('fails when an Exists subject is not a JSONPath reference', () => {
      expect(() => Condition.exists(ParameterValue.fromString('loyaltyId')))
        .toThrow(/subject must be a JSONPath reference, got "loyaltyId"/);
    });

    const tier = () => ParameterValue.fromJsonPath('$.Attributes.tier');
    const age = () => ParameterValue.fromJsonPath('$.Attributes.age');

    test('render in the form Amazon Connect accepts, with no comparison value', () => {
      // Shape accepted by CreateContactFlow on an instance with enhanced compare enabled.
      const end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
      const compare = new Compare(stack, 'Compare');
      compare.when(Condition.and(Condition.isEqualTo('gold', tier()), Condition.numberGreaterThan(18, age())), end);
      compare.when(Condition.or(Condition.isEqualTo('gold', tier()), Condition.isEqualTo('silver', tier())), end);
      compare.next(end);

      const action = render(compare).Actions[0];
      expect(action.Parameters).toEqual({});
      expect(action.Transitions.Conditions).toEqual([
        {
          NextAction: 'Disconnect',
          Condition: {
            Operator: 'And',
            Operands: [
              { Operator: 'Equals', Operands: ['$.Attributes.tier', 'gold'] },
              { Operator: 'NumberGreaterThan', Operands: ['$.Attributes.age', '18'] },
            ],
          },
        },
        {
          NextAction: 'Disconnect',
          Condition: {
            Operator: 'Or',
            Operands: [
              { Operator: 'Equals', Operands: ['$.Attributes.tier', 'gold'] },
              { Operator: 'Equals', Operands: ['$.Attributes.tier', 'silver'] },
            ],
          },
        },
      ]);
    });

    test('fails when a combined condition has no subject', () => {
      expect(() => Condition.and(Condition.isEqualTo('gold', tier()), Condition.isEqualTo('silver')))
        .toThrow(/every condition combined with And must name the value it tests/);
    });

    test('fails when a subject is not a JSONPath reference', () => {
      expect(() => Condition.isEqualTo('gold', ParameterValue.fromString('tier')))
        .toThrow(/subject must be a JSONPath reference, got "tier"/);
    });

    test.each([1, 11])('fails when combining %d conditions', (count) => {
      const conditions = Array.from({ length: count }, (_, i) => Condition.isEqualTo(`${i}`, tier()));
      expect(() => Condition.or(...conditions)).toThrow(`Or combines between 2 and 10 conditions, got ${count}`);
    });

    test('fails when nesting a combined condition', () => {
      const inner = Condition.or(Condition.isEqualTo('gold', tier()), Condition.isEqualTo('silver', tier()));
      expect(() => Condition.and(inner, Condition.numberGreaterThan(18, age())))
        .toThrow(/And cannot contain another combined condition/);
    });

    test.each([
      ['a simple condition after a combined one', true],
      ['a combined condition after a simple one', false],
    ])('fails when adding %s', (_, combinedFirst) => {
      const end = new DisconnectParticipant(stack, 'End');
      const compare = new Compare(stack, 'Compare', { identifier: 'Check', comparisonValue: tier() });
      const combined = Condition.and(Condition.isEqualTo('gold', tier()), Condition.numberGreaterThan(18, age()));
      const simple = Condition.isEqualTo('gold');
      compare.when(combinedFirst ? combined : simple, end);

      expect(() => compare.when(combinedFirst ? simple : combined, end))
        .toThrow(/action "Check" cannot mix simple and combined conditions/);
    });

    test('fails when a simple condition passed to when() names a subject', () => {
      const compare = new Compare(stack, 'Compare', { identifier: 'Check', comparisonValue: tier() });
      expect(() => compare.when(Condition.isEqualTo('gold', tier()), new DisconnectParticipant(stack, 'End')))
        .toThrow(/tested against comparisonValue and cannot name its own subject/);
    });

    test('fails when adding more than 10 combined conditions', () => {
      const end = new DisconnectParticipant(stack, 'End');
      const compare = new Compare(stack, 'Compare', { identifier: 'Check' });
      const combined = () => Condition.and(Condition.isEqualTo('gold', tier()), Condition.numberGreaterThan(18, age()));
      for (let i = 0; i < 10; i++) {
        compare.when(combined(), end);
      }
      expect(() => compare.when(combined(), end)).toThrow(/already has 10 combined conditions/);
    });

    test('fails when comparisonValue is set alongside combined conditions', () => {
      const end = new DisconnectParticipant(stack, 'End');
      const compare = new Compare(stack, 'Compare', { identifier: 'Check', comparisonValue: tier() });
      compare.when(Condition.and(Condition.isEqualTo('gold', tier()), Condition.numberGreaterThan(18, age())), end);
      compare.next(end);

      expect(() => render(compare)).toThrow(/action "Check" has combined conditions.*remove comparisonValue/);
    });
  });

  test('fails when simple conditions have no comparisonValue', () => {
    const end = new DisconnectParticipant(stack, 'End');
    const compare = new Compare(stack, 'Compare', { identifier: 'Check' });
    compare.when(Condition.isEqualTo('gold'), end);
    compare.next(end);

    expect(() => render(compare)).toThrow(/action "Check" has simple conditions but no comparisonValue/);
  });
});

describe('the flow graph', () => {
  test('collects every reachable action, start action first', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'End' });
    const vip = new MessageParticipant(stack, 'Vip', { identifier: 'Vip', message: Message.text(ParameterValue.fromString('Hi')) });
    vip.next(end);
    const compare = new Compare(stack, 'Compare', {
      identifier: 'Compare',
      comparisonValue: ParameterValue.fromJsonPath('$.Attributes.tier'),
    });
    compare.when(Condition.isEqualTo('gold'), vip);
    compare.next(end);

    const content = render(compare);
    expect(content.StartAction).toEqual('Compare');
    expect(content.Actions.map((a: any) => a.Identifier)).toEqual(['Compare', 'End', 'Vip']);
  });

  test('collects an action only once, even in a loop', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'End' });
    const retry = new MessageParticipant(stack, 'Retry', { identifier: 'Retry', message: Message.text(ParameterValue.fromString('Again')) });
    const compare = new Compare(stack, 'Compare', {
      identifier: 'Compare',
      comparisonValue: ParameterValue.fromJsonPath('$.Attributes.attempts'),
    });
    retry.next(compare);
    compare.when(Condition.numberLessThan(3), retry);
    compare.next(end);

    expect(render(retry).Actions.map((a: any) => a.Identifier)).toEqual(['Retry', 'Compare', 'End']);
  });

  test('a condition can branch backwards to the start action', () => {
    const c = new DisconnectParticipant(stack, 'C', { identifier: 'C' });
    const a = new MessageParticipant(stack, 'A', { identifier: 'A', message: Message.text(ParameterValue.fromString('Hi')) });
    const b = new Compare(stack, 'B', { identifier: 'B', comparisonValue: ParameterValue.fromJsonPath('$.Attributes.again') });
    a.next(b);
    b.when(Condition.isEqualTo('yes'), a);
    b.next(c);

    const content = render(a);
    expect(content.StartAction).toEqual('A');
    // The start action is emitted once, and the backward edge is an ordinary
    // reference to it — nothing about a cycle is special on the wire.
    expect(content.Actions.map((action: any) => action.Identifier)).toEqual(['A', 'B', 'C']);
    expect(content.Actions[1].Transitions.Conditions).toEqual([
      { NextAction: 'A', Condition: { Operator: 'Equals', Operands: ['yes'] } },
    ]);
  });

  test('resolves transitions added after the content was bound', () => {
    const message = new MessageParticipant(stack, 'Message', {
      identifier: 'Message',
      message: Message.text(ParameterValue.fromString('Hi')),
    });
    const content = FlowContent.forFlow(message).render();
    message.next(new DisconnectParticipant(stack, 'End', { identifier: 'End' }));

    expect(JSON.parse(stack.resolve(content)).Actions[1].Identifier).toEqual('End');
  });

  test('fails when a non-terminal action has no next action', () => {
    const message = new MessageParticipant(stack, 'Message', {
      identifier: 'Message',
      message: Message.text(ParameterValue.fromString('Hi')),
    });

    expect(() => render(message)).toThrow(/"Message" of type "MessageParticipant" has no action to transition to/);
  });

  test('fails when two actions share an identifier', () => {
    const end = new DisconnectParticipant(stack, 'End', { identifier: 'Same' });
    const message = new MessageParticipant(stack, 'Message', {
      identifier: 'Same',
      message: Message.text(ParameterValue.fromString('Hi')),
    });
    message.next(end);

    expect(() => render(message)).toThrow(/two actions in the same flow share the identifier "Same"/);
  });
});

describe('Action identifiers', () => {
  test('default to a unique name derived from the construct path', () => {
    const first = new DisconnectParticipant(stack, 'First');
    const second = new DisconnectParticipant(stack, 'Second');

    expect(first.identifier).toContain('First');
    expect(first.identifier.length).toBeLessThanOrEqual(50);
    expect(first.identifier).not.toEqual(second.identifier);
  });
});

describe('ParameterValue', () => {
  test('fails on a JSONPath that does not begin with $.', () => {
    expect(() => ParameterValue.fromJsonPath('Attributes.tier')).toThrow(
      /a JSONPath reference must begin with '\$\.', got "Attributes.tier"/,
    );
  });

  test('a JSONPath is a reference and is not static', () => {
    const value = ParameterValue.fromJsonPath('$.Attributes.tier');

    expect(value.jsonValue).toEqual('$.Attributes.tier');
    expect(value.references).toEqual(['$.Attributes.tier']);
    expect(value.isStatic).toBe(false);
  });

  test('a string embedding references reports each of them', () => {
    const value = ParameterValue.fromString('Hi $.Attributes.name, your id is $.ContactId');

    expect(value.references).toEqual(['$.Attributes.name', '$.ContactId']);
    expect(value.isStatic).toBe(false);
  });

  test('a dollar amount in a literal is not mistaken for a reference', () => {
    const value = ParameterValue.fromString('Your balance is $5.00');

    expect(value.references).toEqual([]);
    expect(value.isStatic).toBe(true);
  });

  test('a number renders as a string', () => {
    expect(ParameterValue.fromNumber(42).jsonValue).toEqual('42');
  });
});

describe('a non-terminal action', () => {
  test('fails when next is called twice', () => {
    const message = new MessageParticipant(stack, 'Message', { message: Message.text(ParameterValue.fromString('Hi')) });
    message.next(new DisconnectParticipant(stack, 'End1'));

    expect(() => message.next(new DisconnectParticipant(stack, 'End2')))
      .toThrow(/already transitions to .* call next\(\) only once per action/);
  });

  test('fails when the same error is handled twice', () => {
    const end = new DisconnectParticipant(stack, 'End');
    const message = new MessageParticipant(stack, 'Message', { message: Message.text(ParameterValue.fromString('Hi')) });
    message.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, end);

    expect(() => message.addErrorTransition(ActionErrorType.NO_MATCHING_ERROR, end))
      .toThrow(/already handles the error "NoMatchingError"/);
  });
});
