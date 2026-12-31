import { Token } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import type { LexBot } from './parameters/lex-bot';
import { renderDurationString } from '../private/duration';
import { omitUndefined, renderParameterValueMap } from '../private/render';
import type { LexBotMessage } from './parameters/message';

/**
 * Properties for a `ConnectParticipantWithLexBot` action.
 */
export interface ConnectParticipantWithLexBotProps extends ActionProps {
  /**
   * The Amazon Lex bot to hand the conversation to.
   *
   * Build this with `LexBot.v2()` or, for a bot that has not been migrated,
   * `LexBot.v1()`. Amazon Connect Customer requires a bot, which is why this property is
   * not optional.
   */
  readonly bot: LexBot;

  /**
   * How the conversation opens: a message to the participant, or a message
   * sent straight to the bot.
   */
  readonly message: LexBotMessage;

  /**
   * Session attributes to pass to the bot.
   *
   * The bot reads these as Amazon Lex session attributes, so this is how a flow
   * tells the bot what it already knows about the contact. The keys are passed
   * through as given.
   *
   * Rendered as `LexSessionAttributes`.
   *
   * @default - no session attributes are passed
   */
  readonly sessionAttributes?: { [key: string]: ParameterValue };

  /**
   * How long a chat participant may go quiet before the bot gives up on them.
   *
   * Only applies to chat: on a voice contact the bot's own turn handling decides
   * when the conversation is over. Must be between one minute and seven days,
   * and cannot be resolved per contact — Amazon Connect Customer rejects a reference here.
   *
   * Rendered as the `Text` member of `LexTimeoutSeconds`, `Text` being the chat
   * channel.
   *
   * Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   *
   * [disable-awslint:duration-prop-type] is needed because the value may be a
   * JSONPath reference resolved at contact time, as in `stepfunctions.Timeout`.
   *
   * @default - the bot's own default applies
   */
  readonly chatTimeout?: DurationValue;
}

/**
 * Hands the conversation to an Amazon Lex bot and branches on the intent the
 * bot recognised.
 *
 * The bot conducts the conversation from here: it plays the opening message,
 * listens, and hands control back once it has matched an intent. Route each
 * intent you care about with `whenIntent`, and the slot values the bot filled
 * are readable afterwards with `ParameterValue.fromJsonPath('$.External.<key>')`.
 *
 * Amazon Connect Customer requires both `ActionErrorType.NO_MATCHING_ERROR` and
 * `ActionErrorType.NO_MATCHING_CONDITION` to be routed, and this library falls
 * them through to `next` when they are not handled explicitly. On a chat
 * contact a participant who goes quiet raises
 * `ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED`, which is worth routing somewhere
 * when `chatTimeout` is set.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const checkBalance: connectflows.InvokeLambdaFunction;
 * declare const transferToAgent: connectflows.TransferContactToQueue;
 *
 * const bot = new connectflows.ConnectParticipantWithLexBot(this, 'AskWhatTheyWant', {
 *   bot: connectflows.LexBot.v2(connectflows.BotAliasValue.fromString(
 *     'arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID',
 *   )),
 *   message: connectflows.LexBotMessage.text(connectflows.ParameterValue.fromString('In a few words, what can I help you with?')),
 *   sessionAttributes: {
 *     customerName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
 *   },
 * });
 * bot.whenIntent('CheckBalance', checkBalance);
 * bot.whenIntent('SpeakToAgent', transferToAgent);
 * bot.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-connectparticipantwithlexbot.html
 */
export class ConnectParticipantWithLexBot extends NonTerminalAction {
  private readonly props: ConnectParticipantWithLexBotProps;

  constructor(scope: Construct, id: string, props: ConnectParticipantWithLexBotProps) {
    super(scope, id, ActionType.of('ConnectParticipantWithLexBot'), props);

    this.props = props;
  }

  /**
   * Continue the flow with `action` when the bot recognised `intent`.
   *
   * Add one branch per intent the bot can match. An intent with no branch of its
   * own follows `ActionErrorType.NO_MATCHING_CONDITION`, which falls through to
   * `next` unless it is routed somewhere else.
   *
   * @param intent the name of the Amazon Lex intent, as it is spelled in the bot
   * @param action the action to run when the bot matched that intent
   */
  public whenIntent(intent: string, action: Action): void {
    if (!Token.isUnresolved(intent)) {
      this.routeBranchOnce(`intent:${intent}`, `a branch for the intent ${JSON.stringify(intent)}`, 'whenIntent()');
    }
    this.addConditionTransition(Condition.isEqualTo(intent), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.bot.renderLexBot(),
      ...this.props.message.renderLexBotMessage(),
      LexSessionAttributes: this.props.sessionAttributes !== undefined
        ? renderParameterValueMap(this.props.sessionAttributes)
        : undefined,
      LexTimeoutSeconds: this.props.chatTimeout !== undefined
        ? { Text: renderDurationString(this.props.chatTimeout, 'seconds', 'chatTimeout') }
        : undefined,
    });
  }
}
