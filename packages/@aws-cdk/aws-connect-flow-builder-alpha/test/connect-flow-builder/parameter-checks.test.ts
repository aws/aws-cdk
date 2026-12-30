import { App, Duration, Lazy, Stack } from 'aws-cdk-lib';
import {
  CreateCallbackContact,
  DisconnectParticipant,
  DistributeByPercentage,
  DurationValue,
  GetParticipantInput,
  Loop,
  Message,
  MessageParticipantIteratively,
  ParameterValue,
  ParticipantInputValidation,
  RoutingCriteria,
  TagContact,
  UntagContact,
  UpdateContactAttributes,
  UpdateFlowAttributes,
} from '../../lib';

/*
 * Checks for rules that follow from what a parameter means, and so can't drift
 * from the service. Each one skips values that resolve later.
 */

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End');
});

describe('DistributeByPercentage', () => {
  test('accepts branches that add up to 99', () => {
    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    split.addBranch(60, end);
    expect(() => split.addBranch(39, end)).not.toThrow();
  });

  test('fails for a negative percentage', () => {
    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    expect(() => split.addBranch(-1, end)).toThrow(/a branch of action "Split" gets -1%; a percentage can't be negative/);
  });

  test('fails when the branches add up to more than 99', () => {
    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    split.addBranch(60, end);
    expect(() => split.addBranch(40, end))
      .toThrow(/the branches of action "Split" add up to 100%, more than the 99% that can be assigned; at least 1% has to be left for next\(\)/);
  });

  test('fails for a percentage that resolves later', () => {
    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    expect(() => split.addBranch(Lazy.number({ produce: () => 50 }), end))
      .toThrow(/a branch of action "Split" was given a percentage that resolves later/);
  });
});

describe('whole numbers', () => {
  test.each([0, 3])('Loop accepts a loop count of %d', (loopCount) => {
    expect(() => new Loop(stack, 'Loop', { loopCount })).not.toThrow();
  });

  test.each([-1, 1.5])('Loop fails for a loop count of %d', (loopCount) => {
    expect(() => new Loop(stack, 'Loop', { loopCount }))
      .toThrow(`loopCount must be a whole number of at least 0, got ${loopCount}`);
  });

  test.each([0, 2.5])('CreateCallbackContact fails for %d connection attempts', (attempts) => {
    expect(() => new CreateCallbackContact(stack, 'Callback', {
      initialCallDelay: DurationValue.of(Duration.seconds(30)),
      retryDelay: DurationValue.of(Duration.minutes(5)),
      maximumConnectionAttempts: attempts,
    })).toThrow(`maximumConnectionAttempts must be a whole number of at least 1, got ${attempts}`);
  });

  test.each([0, -3])('ParticipantInputValidation.maximumLength fails for %d', (length) => {
    expect(() => ParticipantInputValidation.maximumLength(length))
      .toThrow(`maximumLength must be a whole number of at least 1, got ${length}`);
  });

  test('skips a number that resolves later', () => {
    expect(() => new Loop(stack, 'Loop', { loopCount: Lazy.number({ produce: () => -1 }) })).not.toThrow();
  });
});

describe('DTMF keys', () => {
  function menu(props: { inputTerminationSequence?: string } = {}): GetParticipantInput {
    return new GetParticipantInput(stack, 'Menu', {
      message: Message.text(ParameterValue.fromString('Press a key.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(5)),
      ...props.inputTerminationSequence !== undefined ? {
        storeInput: true,
        validation: ParticipantInputValidation.maximumLength(4),
        inputTerminationSequence: props.inputTerminationSequence,
      } : {},
    });
  }

  test.each(['0', '9', '*', '#'])('whenDtmf accepts %s', (key) => {
    expect(() => menu().whenDtmf(key, end)).not.toThrow();
  });

  test.each(['A', '10', ''])('whenDtmf fails for %j', (key) => {
    expect(() => menu().whenDtmf(key, end)).toThrow(/DTMF branch key/);
  });

  test('accepts a termination sequence of keypad keys', () => {
    expect(() => menu({ inputTerminationSequence: '*#' })).not.toThrow();
  });

  test('fails for a termination sequence with a key that is not on the keypad', () => {
    expect(() => menu({ inputTerminationSequence: '#A' }))
      .toThrow('inputTerminationSequence can only use the keys 0-9, * and #, got "#A"');
  });
});

describe('required collections passed empty', () => {
  test.each([
    ['TagContact', () => new TagContact(stack, 'Tag', { tags: {} }), 'tags'],
    ['UntagContact', () => new UntagContact(stack, 'Untag', { tagKeys: [] }), 'tagKeys'],
    ['UpdateContactAttributes', () => new UpdateContactAttributes(stack, 'Set', { attributes: {} }), 'attributes'],
    ['UpdateFlowAttributes', () => new UpdateFlowAttributes(stack, 'SetFlow', { attributes: {} }), 'attributes'],
    ['MessageParticipantIteratively', () => new MessageParticipantIteratively(stack, 'Hold', { messages: [] }), 'messages'],
    ['RoutingCriteria.fromSteps', () => RoutingCriteria.fromSteps([]), 'steps'],
  ] as Array<[string, () => unknown, string]>)('%s fails', (_name, create, what) => {
    expect(create).toThrow(`${what} is empty, so the action has nothing to act on; pass at least one`);
  });
});
