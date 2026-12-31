import type { ParameterValue } from '../../parameter-value';
import type { BotAliasValue } from '../../resource-values';

/**
 * The Amazon Lex bot a `ConnectParticipantWithLexBot` action hands the
 * conversation to.
 *
 * The flow language carries the two generations of Amazon Lex in different
 * properties and accepts exactly one of them, so the choice is made through
 * factory methods rather than two optional properties that must not both be
 * set.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-connectparticipantwithlexbot.html
 */
export class LexBot {
  /**
   * Hand the conversation to an Amazon Lex V2 bot, named by the ARN of one of
   * its aliases.
   *
   * The alias ARN carries the bot, its locale and its version, so nothing else
   * is needed. Amazon Connect Customer does not check the ARN when the flow is published
   * — a bot that is not associated with the instance fails on the live contact.
   *
   * @param aliasArn the ARN of the bot alias to connect to
   *
   * @example
   * connectflows.LexBot.v2(connectflows.BotAliasValue.fromString(
   *   'arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID',
   * ));
   */
  public static v2(aliasArn: BotAliasValue): LexBot {
    return new LexBot({ LexV2Bot: { AliasArn: aliasArn.jsonValue } });
  }

  /**
   * Hand the conversation to an Amazon Lex V1 bot, named by its bot name, the
   * Region it lives in and the alias to use.
   *
   * Amazon Lex V1 is superseded by V2; prefer `LexBot.v2()` for a new bot. All
   * three parts are required.
   *
   * @param name the name of the bot
   * @param region the AWS Region the bot was built in
   * @param alias the bot alias to connect to
   */
  public static v1(name: ParameterValue, region: ParameterValue, alias: ParameterValue): LexBot {
    return new LexBot({
      LexBot: {
        Name: name.jsonValue,
        Region: region.jsonValue,
        Alias: alias.jsonValue,
      },
    });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this bot as flow language parameters of the action.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderLexBot(): object {
    return this.json;
  }
}
