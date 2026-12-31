import type { Media } from './media';
import type { ParameterValue } from '../../parameter-value';
import { renderMedia } from '../../private/render';
import type { PromptValue } from '../../resource-values';

/**
 * What a `MessageParticipant` or `GetParticipantInput` action says to the
 * participant: exactly one of plain text, SSML, a prompt or a media file.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-language-actions.html
 */
export class Message {
  /**
   * Deliver plain text, spoken by Amazon Polly on a voice contact.
   *
   * @param text the text to deliver
   */
  public static text(text: ParameterValue): Message {
    return new Message({ Text: text.jsonValue });
  }

  /**
   * Deliver text marked up with Speech Synthesis Markup Language, giving control
   * over pronunciation, pauses and emphasis.
   *
   * @param ssml the SSML to deliver
   */
  public static ssml(ssml: ParameterValue): Message {
    return new Message({ SSML: ssml.jsonValue });
  }

  /**
   * Play a prompt from the instance's prompt library.
   *
   * @param prompt the prompt to play
   */
  public static prompt(prompt: PromptValue): Message {
    return new Message({ PromptId: prompt.jsonValue });
  }

  /**
   * Play a media file from an external location.
   *
   * @param media the media file to play
   */
  public static media(media: Media): Message {
    return new Message({ Media: renderMedia(media) });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this message as the action's message parameters.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderMessage(): object {
    return this.json;
  }
}

/**
 * How a `ConnectParticipantWithLexBot` action opens the conversation: exactly
 * one of a message to the participant, or a message sent straight to the bot.
 */
export class LexBotMessage {
  /**
   * Open with plain text, spoken by Amazon Polly on a voice contact.
   *
   * @param text the text to deliver
   */
  public static text(text: ParameterValue): LexBotMessage {
    return new LexBotMessage({ Text: text.jsonValue });
  }

  /**
   * Open with text marked up with Speech Synthesis Markup Language.
   *
   * @param ssml the SSML to deliver
   */
  public static ssml(ssml: ParameterValue): LexBotMessage {
    return new LexBotMessage({ SSML: ssml.jsonValue });
  }

  /**
   * Open with a prompt from the instance's prompt library.
   *
   * @param prompt the prompt to play
   */
  public static prompt(prompt: PromptValue): LexBotMessage {
    return new LexBotMessage({ PromptId: prompt.jsonValue });
  }

  /**
   * Open with a media file from an external location.
   *
   * @param media the media file to play
   */
  public static media(media: Media): LexBotMessage {
    return new LexBotMessage({ Media: renderMedia(media) });
  }

  /**
   * Open by sending a message straight to the bot rather than to the
   * participant, priming it so the conversation starts partway through.
   *
   * Nothing is played to the participant; the bot receives this message as if
   * the participant had said it, and whatever the bot replies is what they hear
   * first. Usually pointed at something the flow already collected, such as
   * `ParameterValue.fromJsonPath('$.Media.InitialMessage')`.
   *
   * @param message the message to send to the bot
   */
  public static initializationMessage(message: ParameterValue): LexBotMessage {
    return new LexBotMessage({ LexInitializationData: { InitialMessage: message.jsonValue } });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this message as the action's message parameters.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderLexBotMessage(): object {
    return this.json;
  }
}
