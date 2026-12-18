import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { InFlightChatRedaction, Redaction, SummaryMode, VoiceAnalyticsMode } from './parameters/contact-lens';
import {
  renderBoolean,
  renderInFlightChatRedaction,
  renderRedaction,
  renderSentimentConfiguration,
  renderSummaryConfiguration,
} from '../private/contact-lens';
import { omitUndefined } from '../private/render';

/**
 * How Contact Lens analyses a chat conversation.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingandanalyticsbehavior.html
 */
export interface ChatAnalytics {
  /**
   * The language the conversation is in, as a locale such as `en-US`.
   */
  readonly language: ParameterValue;

  /**
   * How to redact sensitive data from the stored transcript.
   *
   * This runs once the contact has ended, so the agent still saw the original
   * messages. Set `inFlightRedaction` as well to keep sensitive data from
   * reaching them in the first place.
   *
   * @default - the stored transcript is not redacted
   */
  readonly redaction?: Redaction;

  /**
   * How to redact sensitive data from each message before it is delivered.
   *
   * @default - messages are delivered as they were written
   */
  readonly inFlightRedaction?: InFlightChatRedaction;

  /**
   * Whether Contact Lens scores how the customer felt during the conversation.
   *
   * @default - the instance's setting
   */
  readonly sentiment?: boolean;

  /**
   * The conversations Contact Lens writes a generative summary for.
   *
   * @default - no summary is written
   */
  readonly summaryModes?: SummaryMode[];
}

/**
 * How Contact Lens analyses a voice conversation.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingandanalyticsbehavior.html
 */
export interface VoiceAnalytics {
  /**
   * The language the conversation is in, as a locale such as `en-US`.
   */
  readonly language: ParameterValue;

  /**
   * When to analyse the conversation.
   *
   * `VoiceAnalyticsMode.REAL_TIME` makes the analysis available while the
   * contact is live, so rules can act on it; `POST_CONTACT` analyses it once
   * the contact has ended.
   */
  readonly mode: VoiceAnalyticsMode;

  /**
   * How to redact sensitive data from the stored transcript and recording.
   *
   * @default - nothing is redacted
   */
  readonly redaction?: Redaction;

  /**
   * Whether Contact Lens scores how the customer felt during the conversation.
   *
   * @default - the instance's setting
   */
  readonly sentiment?: boolean;

  /**
   * The conversations Contact Lens writes a generative summary for.
   *
   * @default - no summary is written
   */
  readonly summaryModes?: SummaryMode[];
}

/**
 * Options for recording and analysing a voice contact.
 */
export interface VoiceRecordingOptions {
  /**
   * Whether to record what the agent says.
   *
   * @default false
   */
  readonly recordAgent?: boolean;

  /**
   * Whether to record what the customer says.
   *
   * @default false
   */
  readonly recordCustomer?: boolean;

  /**
   * Whether to record the part of the contact the customer spends in the flow,
   * before an agent joins.
   *
   * @default - the contact's existing IVR recording setting is left alone
   */
  readonly recordIvr?: boolean;

  /**
   * How Contact Lens analyses the recorded conversation.
   *
   * @default - the conversation is recorded but not analysed
   */
  readonly analytics?: VoiceAnalytics;
}

/**
 * What an `UpdateContactRecordingAndAnalyticsBehavior` action configures.
 *
 * Amazon Connect Customer accepts exactly one of chat behaviour, voice behaviour or
 * screen recording per action, so a flow that changes more than one of them
 * needs one action for each — chat and voice reached through a `Compare` on
 * `$.Channel`, screen recording chained before or after. Use the static factory
 * methods to choose.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingandanalyticsbehavior.html
 */
export class RecordingAndAnalyticsBehavior {
  /**
   * Analyse a chat contact.
   *
   * Chat has no recording to turn on — the transcript is always kept — so this
   * configures analytics only.
   *
   * @param analytics how Contact Lens should analyse the conversation
   */
  public static chat(analytics: ChatAnalytics): RecordingAndAnalyticsBehavior {
    return new RecordingAndAnalyticsBehavior({
      ChatBehavior: {
        ChatAnalyticsBehavior: omitUndefined({
          Enabled: renderBoolean(true),
          AnalyticsLanguage: analytics.language.jsonValue,
          AnalyticsModes: ['ContactLens'],
          ConversationalAnalyticsRedactionConfiguration: analytics.redaction === undefined
            ? undefined
            : renderRedaction(analytics.redaction),
          InFlightChatRedactionConfiguration: analytics.inFlightRedaction === undefined
            ? undefined
            : renderInFlightChatRedaction(analytics.inFlightRedaction),
          SentimentConfiguration: renderSentimentConfiguration(analytics.sentiment),
          SummaryConfiguration: renderSummaryConfiguration(analytics.summaryModes),
        }),
      },
    }, true);
  }

  /**
   * Stop analysing a chat contact, undoing what an earlier action in the flow
   * turned on.
   */
  public static chatWithoutAnalytics(): RecordingAndAnalyticsBehavior {
    return new RecordingAndAnalyticsBehavior({
      ChatBehavior: { ChatAnalyticsBehavior: { Enabled: renderBoolean(false) } },
    }, true);
  }

  /**
   * Record and optionally analyse a voice contact.
   *
   * Leaving both `recordAgent` and `recordCustomer` unset stops recording, which
   * is how a flow keeps a payment out of the recording.
   *
   * @param options which participants to record, and how to analyse them
   */
  public static voice(options: VoiceRecordingOptions = {}): RecordingAndAnalyticsBehavior {
    const recordedParticipants = new Array<string>();
    if (options.recordAgent === true) {
      recordedParticipants.push('Agent');
    }
    if (options.recordCustomer === true) {
      recordedParticipants.push('Customer');
    }

    const analytics = options.analytics;

    return new RecordingAndAnalyticsBehavior({
      VoiceBehavior: omitUndefined({
        VoiceRecordingBehavior: omitUndefined({
          // Always emitted: an empty list is how the flow language spells "stop
          // recording", so leaving it out would mean something else.
          RecordedParticipants: recordedParticipants,
          IVRRecordingBehavior: options.recordIvr === undefined
            ? undefined
            : (options.recordIvr ? 'Enabled' : 'Disabled'),
        }),
        VoiceAnalyticsBehavior: analytics === undefined ? undefined : omitUndefined({
          Enabled: renderBoolean(true),
          AnalyticsLanguage: analytics.language.jsonValue,
          // Amazon Connect rejects a list holding more than one mode, which is
          // why `mode` is singular.
          AnalyticsModes: [analytics.mode],
          ConversationalAnalyticsRedactionConfiguration: analytics.redaction === undefined
            ? undefined
            : renderRedaction(analytics.redaction),
          SentimentConfiguration: renderSentimentConfiguration(analytics.sentiment),
          SummaryConfiguration: renderSummaryConfiguration(analytics.summaryModes),
        }),
      }),
    }, false);
  }

  /**
   * Record the agent's screen.
   *
   * Amazon Connect Customer rejects screen recording combined with a chat or voice
   * behaviour in the same action, so this is a separate action that a flow
   * chains before or after one of those. Requires the Contact Lens screen
   * recording feature to be set up on the instance.
   */
  public static agentScreenRecording(): RecordingAndAnalyticsBehavior {
    return new RecordingAndAnalyticsBehavior({
      ScreenRecordingBehavior: { ScreenRecordedParticipants: ['Agent'] },
    }, false);
  }

  /**
   * Stop recording the agent's screen, undoing what an earlier action in the
   * flow turned on.
   */
  public static noAgentScreenRecording(): RecordingAndAnalyticsBehavior {
    return new RecordingAndAnalyticsBehavior({
      ScreenRecordingBehavior: { ScreenRecordedParticipants: [] },
    }, false);
  }

  /**
   * Whether this behaviour configures the chat channel.
   *
   * Amazon Connect Customer requires an action that touches chat to route
   * `ActionErrorType.IN_FLIGHT_REDACTION_CONFIGURATION_FAILED`, so the action
   * asks before deciding which errors are required.
   *
   * @internal
   */
  public readonly _isChat: boolean;

  private readonly json: object;

  private constructor(json: object, isChat: boolean) {
    this.json = json;
    this._isChat = isChat;
  }

  /**
   * Render this channel behaviour to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderRecordingAndAnalyticsBehavior(): object {
    return this.json;
  }
}

/**
 * Properties for an `UpdateContactRecordingAndAnalyticsBehavior` action.
 */
export interface UpdateContactRecordingAndAnalyticsBehaviorProps extends ActionProps {
  /**
   * What to configure, and how.
   *
   * Amazon Connect Customer accepts one of chat behaviour, voice behaviour or screen
   * recording per action, so this names exactly one of them.
   */
  readonly behavior: RecordingAndAnalyticsBehavior;
}

/**
 * Sets recording and Contact Lens analytics for one channel at a time.
 *
 * This is the newer of the two recording actions, and the only one that reaches
 * in-flight chat redaction — redacting sensitive data from each message before
 * the agent sees it — and per-channel summaries. Because it configures a single
 * thing, a flow that changes chat, voice and screen recording needs one action
 * for each; the older `UpdateContactRecordingBehavior` sets voice recording,
 * screen recording and analytics in one go and is the simpler choice when that
 * is all you need.
 *
 * Amazon Connect Customer requires `ActionErrorType.CHANNEL_MISMATCH` to be routed, since
 * a contact on the other channel has to go somewhere, and requires
 * `ActionErrorType.IN_FLIGHT_REDACTION_CONFIGURATION_FAILED` as well whenever the
 * action configures chat. Both fall through to the `next` action when you do not
 * handle them, which for in-flight redaction means the contact carries on with
 * messages that may not have been redacted — route it somewhere deliberate if
 * that matters.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const analyse = new connectflows.UpdateContactRecordingAndAnalyticsBehavior(this, 'Analyse', {
 *   behavior: connectflows.RecordingAndAnalyticsBehavior.chat({
 *     language: connectflows.ParameterValue.fromString('en-US'),
 *     inFlightRedaction: {
 *       entities: [connectflows.RedactionEntity.CREDIT_DEBIT_NUMBER],
 *       maskMode: connectflows.RedactionMaskMode.ENTITY_TYPE,
 *     },
 *   }),
 * });
 * analyse.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingandanalyticsbehavior.html
 */
export class UpdateContactRecordingAndAnalyticsBehavior extends NonTerminalAction {
  private readonly props: UpdateContactRecordingAndAnalyticsBehaviorProps;

  constructor(scope: Construct, id: string, props: UpdateContactRecordingAndAnalyticsBehaviorProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_RECORDING_AND_ANALYTICS_BEHAVIOR;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    const required = [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.CHANNEL_MISMATCH];
    if (this.props.behavior._isChat) {
      required.push(ActionErrorType.IN_FLIGHT_REDACTION_CONFIGURATION_FAILED);
    }
    return required;
  }

  public renderParameters(): object {
    return this.props.behavior.renderRecordingAndAnalyticsBehavior();
  }
}
