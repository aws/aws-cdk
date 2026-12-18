import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import type { LexBot } from './parameters/lex-bot';
import type { Media } from './parameters/media';
import { renderDurationString } from '../private/duration';
import { omitUndefined, renderParameterValueMap, renderMedia } from '../private/render';
import type { PromptValue } from '../resource-values';

/**
 * Properties for a `ConnectParticipantWithLexBot` action.
 *
 * Exactly one of `promptId`, `text`, `ssml`, `media` or `initializationMessage`
 * must be set — it is the message the bot opens with.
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
   * Open with a prompt from the instance's prompt library.
   *
   * @default - no prompt is played; set one of the other message properties
   */
  readonly promptId?: PromptValue;

  /**
   * Open with plain text, spoken by Amazon Polly on a voice contact.
   *
   * @default - no text is delivered; set one of the other message properties
   */
  readonly text?: ParameterValue;

  /**
   * Open with text marked up with Speech Synthesis Markup Language, giving
   * control over pronunciation, pauses and emphasis.
   *
   * @default - no SSML is delivered; set one of the other message properties
   */
  readonly ssml?: ParameterValue;

  /**
   * Open with a media file from an external location.
   *
   * @default - no media is played; set one of the other message properties
   */
  readonly media?: Media;

  /**
   * Open by sending a message straight to the bot rather than to the
   * participant, priming it so the conversation starts partway through.
   *
   * Nothing is played to the participant; the bot receives this message as if
   * the participant had said it, and whatever the bot replies is what they hear
   * first. Usually pointed at something the flow already collected, such as
   * `ParameterValue.fromJsonPath('$.Media.InitialMessage')`.
   *
   * Rendered as `LexInitializationData`. Amazon Connect Customer treats it as one of the
   * message properties, so it cannot be combined with `promptId`, `text`, `ssml`
   * or `media`.
   *
   * @default - the bot opens the conversation itself; set one of the other message properties
   */
  readonly initializationMessage?: ParameterValue;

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
 *   text: connectflows.ParameterValue.fromString('In a few words, what can I help you with?'),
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
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CONNECT_PARTICIPANT_WITH_LEX_BOT;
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
    this.addConditionTransition(Condition.isEqualTo(intent), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.bot.renderLexBot(),
      PromptId: this.props.promptId?.jsonValue,
      Text: this.props.text?.jsonValue,
      SSML: this.props.ssml?.jsonValue,
      Media: this.props.media !== undefined ? renderMedia(this.props.media) : undefined,
      LexInitializationData: this.props.initializationMessage !== undefined
        ? { InitialMessage: this.props.initializationMessage.jsonValue }
        : undefined,
      LexSessionAttributes: this.props.sessionAttributes !== undefined
        ? renderParameterValueMap(this.props.sessionAttributes)
        : undefined,
      LexTimeoutSeconds: this.props.chatTimeout !== undefined
        ? { Text: renderDurationString(this.props.chatTimeout, 'seconds', 'chatTimeout') }
        : undefined,
    });
  }
}
