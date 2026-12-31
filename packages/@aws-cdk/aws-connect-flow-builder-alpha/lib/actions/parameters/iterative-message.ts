import type { Media } from './media';
import type { ParameterValue } from '../../parameter-value';
import { renderMedia } from '../../private/render';
import type { PromptValue } from '../../resource-values';

/**
 * One message in the series a `MessageParticipantIteratively` action plays.
 *
 * Each message carries exactly one of a prompt, plain text, SSML or a media
 * file, and Amazon Connect Customer rejects a message that carries more than one, so the
 * choice is made through factory methods.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-messageparticipantiteratively.html
 */
export class IterativeMessage {
  /**
   * Play a prompt from the instance's prompt library.
   *
   * @param promptId the prompt to play
   */
  public static prompt(promptId: PromptValue): IterativeMessage {
    return new IterativeMessage({ PromptId: promptId.jsonValue });
  }

  /**
   * Deliver plain text, spoken by Amazon Polly on a voice contact.
   *
   * @param text the text to deliver
   */
  public static text(text: ParameterValue): IterativeMessage {
    return new IterativeMessage({ Text: text.jsonValue });
  }

  /**
   * Deliver text marked up with Speech Synthesis Markup Language, giving control
   * over pronunciation, pauses and emphasis.
   *
   * @param ssml the SSML to deliver
   */
  public static ssml(ssml: ParameterValue): IterativeMessage {
    return new IterativeMessage({ SSML: ssml.jsonValue });
  }

  /**
   * Play a media file from an external location.
   *
   * @param media the media file to play
   */
  public static media(media: Media): IterativeMessage {
    return new IterativeMessage({ Media: renderMedia(media) });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this message as one element of the flow language `Messages` list.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderIterativeMessage(): object {
    return this.json;
  }
}
