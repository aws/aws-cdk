import type { ParameterValue } from '../../parameter-value';

/**
 * The Amazon Polly engine that speaks a voice contact's prompts.
 *
 * The named constants cover the engines Amazon Connect Customer documents. Polly adds
 * engines faster than this library can follow, so `of` takes any value —
 * including one resolved at contact time.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontacttexttospeechvoice.html
 */
export class TextToSpeechEngine {
  /**
   * The original Polly engine, available for every voice.
   */
  public static readonly STANDARD = new TextToSpeechEngine('Standard');

  /**
   * The neural engine, which sounds more natural but supports fewer voices.
   */
  public static readonly NEURAL = new TextToSpeechEngine('Neural');

  /**
   * Any other engine, named by an Amazon Polly engine value.
   *
   * Use this for an engine Polly supports that this library has no constant
   * for, or to pick the engine per contact.
   *
   * @param engine the engine name, as Amazon Polly spells it
   */
  public static of(engine: ParameterValue): TextToSpeechEngine {
    return new TextToSpeechEngine(engine.jsonValue);
  }

  /**
   * The engine exactly as it appears in the flow language JSON.
   */
  public readonly jsonValue: string;

  private constructor(jsonValue: string) {
    this.jsonValue = jsonValue;
  }
}

/**
 * The speaking style applied to an Amazon Polly voice.
 *
 * Not every voice supports every style; a voice and style that do not go
 * together fail on a live contact rather than at deployment.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontacttexttospeechvoice.html
 */
export class TextToSpeechStyle {
  /**
   * The voice's default delivery.
   */
  public static readonly NONE = new TextToSpeechStyle('None');

  /**
   * A relaxed, conversational delivery.
   */
  public static readonly CONVERSATIONAL = new TextToSpeechStyle('Conversational');

  /**
   * The delivery of a news presenter.
   */
  public static readonly NEWSCASTER = new TextToSpeechStyle('Newscaster');

  /**
   * Any other style, named by an Amazon Polly style value.
   *
   * Use this for a style this library has no constant for, or to pick the
   * style per contact.
   *
   * @param style the style name, as Amazon Polly spells it
   */
  public static of(style: ParameterValue): TextToSpeechStyle {
    return new TextToSpeechStyle(style.jsonValue);
  }

  /**
   * The style exactly as it appears in the flow language JSON.
   */
  public readonly jsonValue: string;

  private constructor(jsonValue: string) {
    this.jsonValue = jsonValue;
  }
}
