import { App, Duration, Stack } from 'aws-cdk-lib';
import {
  AgenticCxSpeechRecognitionEngine,
  BotAliasValue,
  CheckHoursOfOperation,
  ConnectParticipantWithAgenticCx,
  ConnectParticipantWithLexBot,
  DisconnectParticipant,
  DurationValue,
  GetParticipantInput,
  LexBot,
  LexBotMessage,
  Message,
  ParameterValue,
} from '../../lib';

/*
 * Routing the same branch twice is rejected by Amazon Connect Customer, so it fails
 * at synthesis with the method named instead.
 */

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End');
});

test.each(['whenWithinHours', 'whenOutsideHours'])('CheckHoursOfOperation fails when %s is called twice', (method) => {
  const hours = new CheckHoursOfOperation(stack, 'Hours', { identifier: 'Hours' }) as any;
  hours[method](end);
  expect(() => hours[method](end)).toThrow(new RegExp(`action "Hours" already has .*; call ${method}\\(\\) only once for it`));
});

test('ConnectParticipantWithAgenticCx fails when whenEscalated is called twice', () => {
  const agent = new ConnectParticipantWithAgenticCx(stack, 'Agent', {
    identifier: 'Agent',
    application: {
      workspaceId: ParameterValue.fromString('workspace-1234'),
      applicationId: ParameterValue.fromString('application-5678'),
      alias: ParameterValue.fromString('live'),
    },
    speechRecognitionEngine: AgenticCxSpeechRecognitionEngine.AMAZON_AGENTIC_VOICE,
  });
  agent.whenEscalated(end);
  expect(() => agent.whenEscalated(end)).toThrow(/action "Agent" already has an escalation branch; call whenEscalated\(\) only once/);
});

test('GetParticipantInput fails when the same key is routed twice, and allows different keys', () => {
  const menu = new GetParticipantInput(stack, 'Menu', {
    identifier: 'Menu',
    message: Message.text(ParameterValue.fromString('Press a key.')),
    inputTimeLimit: DurationValue.of(Duration.seconds(5)),
  });
  menu.whenDtmf('1', end);
  expect(() => menu.whenDtmf('2', end)).not.toThrow();
  expect(() => menu.whenDtmf('1', end)).toThrow(/action "Menu" already has a branch for the key "1"; call whenDtmf\(\) only once for it/);
});

test('ConnectParticipantWithLexBot fails when the same intent is routed twice, and allows different intents', () => {
  const bot = new ConnectParticipantWithLexBot(stack, 'Bot', {
    identifier: 'Bot',
    bot: LexBot.v2(BotAliasValue.fromString('arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID')),
    message: LexBotMessage.text(ParameterValue.fromString('How can I help?')),
  });
  bot.whenIntent('CheckBalance', end);
  expect(() => bot.whenIntent('Transfer', end)).not.toThrow();
  expect(() => bot.whenIntent('CheckBalance', end))
    .toThrow(/action "Bot" already has a branch for the intent "CheckBalance"; call whenIntent\(\) only once for it/);
});
