import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  DisconnectParticipant,
  DurationValue,
  FlowContent,
  GetParticipantInput,
  MediaSourceType,
  MediaType,
  Message,
  ParameterValue,
  ParticipantInputValidation,
  PromptValue,
} from '../../lib';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

function render(startAction: Action): any {
  return JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
}

describe('branching on a single key press', () => {
  test('renders a branch per key and the error transitions the service requires', () => {
    const menu = new GetParticipantInput(stack, 'Menu', {
      identifier: 'Menu',
      message: Message.text(ParameterValue.fromString('Press 1 for sales, 2 for support.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(5)),
    });
    menu.whenDtmf('1', end);
    menu.whenDtmf('2', end);
    menu.next(end);

    expect(render(menu).Actions[0]).toEqual({
      Identifier: 'Menu',
      Type: 'GetParticipantInput',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['1'] } },
          { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['2'] } },
        ],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
          { NextAction: 'Disconnect', ErrorType: 'InputTimeLimitExceeded' },
        ],
      },
      Parameters: {
        Text: 'Press 1 for sales, 2 for support.',
        InputTimeLimitSeconds: '5',
        StoreInput: 'False',
      },
    });
  });

  test('does not add a second NoMatchingCondition transition when one was added by hand', () => {
    const other = new DisconnectParticipant(stack, 'Other', { identifier: 'Other' });
    const menu = new GetParticipantInput(stack, 'Menu', {
      message: Message.text(ParameterValue.fromString('Press 1.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(5)),
    });
    menu.whenDtmf('1', end);
    menu.next(end);
    menu.addErrorTransition(ActionErrorType.NO_MATCHING_CONDITION, other);

    expect(render(menu).Actions[0].Transitions.Errors).toEqual([
      { NextAction: 'Other', ErrorType: 'NoMatchingCondition' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'InputTimeLimitExceeded' },
    ]);
  });

  test('keeps other error transitions alongside the automatic ones', () => {
    const other = new DisconnectParticipant(stack, 'Other', { identifier: 'Other' });
    const menu = new GetParticipantInput(stack, 'Menu', {
      message: Message.text(ParameterValue.fromString('Press 1.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(5)),
    });
    menu.next(end);
    menu.addErrorTransition(ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED, other);

    expect(render(menu).Actions[0].Transitions.Errors).toEqual([
      { NextAction: 'Other', ErrorType: 'InputTimeLimitExceeded' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' },
    ]);
  });
});

describe('storing the input', () => {
  test('renders custom length validation with the DTMF configuration', () => {
    const card = new GetParticipantInput(stack, 'Card', {
      identifier: 'Card',
      message: Message.ssml(ParameterValue.fromString('<speak>Enter your card number.</speak>')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.maximumLength(16),
      inputTerminationSequence: '##',
      disableCancelKey: true,
      interdigitTimeLimit: DurationValue.of(Duration.seconds(3)),
    });
    card.next(end);

    expect(render(card).Actions[0]).toEqual({
      Identifier: 'Card',
      Type: 'GetParticipantInput',
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
      Parameters: {
        SSML: '<speak>Enter your card number.</speak>',
        InputTimeLimitSeconds: '20',
        StoreInput: 'True',
        InputValidation: { CustomValidation: { MaximumLength: '16' } },
        DTMFConfiguration: {
          InputTerminationSequence: '##',
          DisableCancelKey: 'True',
          InterdigitTimeLimitSeconds: '3',
        },
      },
    });
  });

  test('renders local phone number validation', () => {
    const phone = new GetParticipantInput(stack, 'Phone', {
      message: Message.text(ParameterValue.fromString('Enter your number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.localPhoneNumber('ca'),
    });
    phone.next(end);

    expect(render(phone).Actions[0].Parameters.InputValidation).toEqual({
      PhoneNumberValidation: { NumberFormat: 'Local', CountryCode: 'CA' },
    });
  });

  test('renders international phone number validation', () => {
    const phone = new GetParticipantInput(stack, 'Phone', {
      message: Message.text(ParameterValue.fromString('Enter your number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.internationalPhoneNumber(),
    });
    phone.next(end);

    expect(render(phone).Actions[0].Parameters.InputValidation).toEqual({
      PhoneNumberValidation: { NumberFormat: 'E164' },
    });
  });

  test('renders encryption', () => {
    const card = new GetParticipantInput(stack, 'Card', {
      message: Message.media({
        uri: ParameterValue.fromString('s3://prompts/card.wav'),
        sourceType: MediaSourceType.S3,
        mediaType: MediaType.AUDIO,
      }),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.maximumLength(16),
      encryption: {
        encryptionKeyId: ParameterValue.fromString('key-1'),
        key: ParameterValue.fromJsonPath('$.Attributes.publicKey'),
      },
    });
    card.next(end);

    expect(render(card).Actions[0].Parameters.InputEncryption).toEqual({
      EncryptionKeyId: 'key-1',
      Key: '$.Attributes.publicKey',
    });
  });

  test('omits the DTMF configuration when none of its properties are set', () => {
    const card = new GetParticipantInput(stack, 'Card', {
      message: Message.text(ParameterValue.fromString('Enter a number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.maximumLength(4),
    });
    card.next(end);

    expect(render(card).Actions[0].Parameters).not.toHaveProperty('DTMFConfiguration');
  });

  test('renders disableCancelKey false explicitly', () => {
    const card = new GetParticipantInput(stack, 'Card', {
      message: Message.text(ParameterValue.fromString('Enter a number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.maximumLength(4),
      disableCancelKey: false,
    });
    card.next(end);

    expect(render(card).Actions[0].Parameters.DTMFConfiguration).toEqual({ DisableCancelKey: 'False' });
  });
});

describe('required error transitions', () => {
  test.each([
    ['a local phone number', ParticipantInputValidation.localPhoneNumber('CA')],
    ['an international phone number', ParticipantInputValidation.internationalPhoneNumber()],
  ])('a storing input validating %s also requires InvalidPhoneNumber', (_, validation) => {
    const phone = new GetParticipantInput(stack, 'Phone', {
      message: Message.text(ParameterValue.fromString('Enter your number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation,
    });
    phone.next(end);

    expect(render(phone).Actions[0].Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'InvalidPhoneNumber' },
    ]);
  });

  test('a storing input validating a maximum length requires only NoMatchingError', () => {
    const card = new GetParticipantInput(stack, 'Card', {
      message: Message.text(ParameterValue.fromString('Enter your card number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.maximumLength(16),
    });
    card.next(end);

    expect(render(card).Actions[0].Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('an explicitly routed required error is not duplicated', () => {
    const other = new DisconnectParticipant(stack, 'Other', { identifier: 'Other' });
    const phone = new GetParticipantInput(stack, 'Phone', {
      message: Message.text(ParameterValue.fromString('Enter your number.')),
      inputTimeLimit: DurationValue.of(Duration.seconds(20)),
      storeInput: true,
      validation: ParticipantInputValidation.internationalPhoneNumber(),
    });
    phone.next(end);
    phone.addErrorTransition(ActionErrorType.INVALID_PHONE_NUMBER, other);

    expect(render(phone).Actions[0].Transitions.Errors).toEqual([
      { NextAction: 'Other', ErrorType: 'InvalidPhoneNumber' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('shared properties', () => {
  test('renders promptId and skipWhenDtmfBufferEnabled', () => {
    const menu = new GetParticipantInput(stack, 'Menu', {
      message: Message.prompt(PromptValue.fromString('abc-123')),
      inputTimeLimit: DurationValue.of(Duration.seconds(5)),
      skipWhenDtmfBufferEnabled: true,
    });
    menu.next(end);

    expect(render(menu).Actions[0].Parameters).toEqual({
      PromptId: 'abc-123',
      SkipWhenDTMFBufferEnabled: 'true',
      InputTimeLimitSeconds: '5',
      StoreInput: 'False',
    });
  });
});
