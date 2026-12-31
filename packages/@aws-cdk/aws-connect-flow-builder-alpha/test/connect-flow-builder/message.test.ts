import { App, Stack } from 'aws-cdk-lib';
import type { Action, Media } from '../../lib';
import {
  BotAliasValue,
  ConnectParticipantWithLexBot,
  DisconnectParticipant,
  FlowContent,
  LexBot,
  LexBotMessage,
  MediaSourceType,
  MediaType,
  Message,
  MessageParticipant,
  ParameterValue,
  PromptValue,
} from '../../lib';

const ALIAS_ARN = 'arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End');
});

/** The rendered parameters of the first action of the flow starting at `start`. */
function parametersOf(start: Action): any {
  return JSON.parse(stack.resolve(FlowContent.forFlow(start).render())).Actions[0].Parameters;
}

const media = (): Media => ({
  uri: ParameterValue.fromString('s3://bucket/hello.wav'),
  sourceType: MediaSourceType.S3,
  mediaType: MediaType.AUDIO,
});

test.each([
  ['text', () => Message.text(ParameterValue.fromString('Hi')), { Text: 'Hi' }],
  ['ssml', () => Message.ssml(ParameterValue.fromString('<speak>Hi</speak>')), { SSML: '<speak>Hi</speak>' }],
  ['prompt', () => Message.prompt(PromptValue.fromString('prompt-id')), { PromptId: 'prompt-id' }],
  ['media', () => Message.media(media()), { Media: { Uri: 's3://bucket/hello.wav', SourceType: 'S3', MediaType: 'Audio' } }],
] as Array<[string, () => Message, object]>)('Message.%s renders its one message parameter', (_name, message, expected) => {
  const action = new MessageParticipant(stack, 'Say', { message: message() });
  action.next(end);
  expect(parametersOf(action)).toEqual(expected);
});

test.each([
  ['text', () => LexBotMessage.text(ParameterValue.fromString('Hi')), { Text: 'Hi' }],
  ['initializationMessage', () => LexBotMessage.initializationMessage(ParameterValue.fromJsonPath('$.Media.InitialMessage')),
    { LexInitializationData: { InitialMessage: '$.Media.InitialMessage' } }],
] as Array<[string, () => LexBotMessage, object]>)('LexBotMessage.%s renders its one message parameter', (_name, message, expected) => {
  const bot = new ConnectParticipantWithLexBot(stack, 'Bot', { bot: LexBot.v2(BotAliasValue.fromString(ALIAS_ARN)), message: message() });
  bot.next(end);
  expect(parametersOf(bot)).toMatchObject(expected);
});
