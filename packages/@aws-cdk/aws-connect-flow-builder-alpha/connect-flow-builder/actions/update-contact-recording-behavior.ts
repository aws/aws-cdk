import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { SummaryMode, Redaction, VoiceAnalyticsMode } from './parameters/contact-lens';
import {
  renderAnalyticsRedaction,
  renderBoolean,
  renderSentimentConfiguration,
  renderSummaryConfiguration,
} from '../private/contact-lens';
import { omitUndefined } from '../private/render';

/**
 * How Contact Lens analyses the conversation it is recording.
 *
 * Analytics needs the whole conversation, so it can only be turned on when both
 * the agent and the customer are being recorded.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingbehavior.html
 */
export interface ContactLensAnalytics {
  /**
   * The language the conversation is in, as a locale such as `en-US`.
   *
   * Contact Lens supports a fixed set of locales and rejects the flow on a live
   * contact if the one it is given is not among them.
   */
  readonly language: ParameterValue;

  /**
   * When to analyse a voice contact.
   *
   * `VoiceAnalyticsMode.REAL_TIME` makes the analysis available while the
   * contact is live, so rules can act on it; `POST_CONTACT` analyses it once
   * the contact has ended.
   *
   * @default - voice contacts are not analysed
   */
  readonly voiceMode?: VoiceAnalyticsMode;

  /**
   * Whether to analyse a chat contact.
   *
   * Chat has a single analysis mode, so this is a plain switch. To reach chat
   * analytics settings this action does not expose — in-flight redaction, or
   * summaries of a bot conversation — use
   * `UpdateContactRecordingAndAnalyticsBehavior` instead.
   *
   * @default false
   */
  readonly analyzeChat?: boolean;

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
   * `SummaryMode.AUTOMATED_INTERACTION` can only be named when `analyzeChat` is
   * true — the automated part of a contact this action can summarise is a chat
   * with a bot.
   *
   * @default - no summary is written
   */
  readonly summaryModes?: SummaryMode[];
}

/**
 * Properties for an `UpdateContactRecordingBehavior` action.
 */
export interface UpdateContactRecordingBehaviorProps extends ActionProps {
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
   * Whether to record the agent's screen.
   *
   * Screen recording is independent of call recording: it can be on while
   * neither participant's audio is recorded, and requires the Contact Lens
   * screen recording feature to be set up on the instance.
   *
   * @default - the contact's existing screen recording setting is left alone
   */
  readonly recordAgentScreen?: boolean;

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
   * Can only be set when both `recordAgent` and `recordCustomer` are true —
   * Contact Lens analyses the conversation, not one side of it.
   *
   * @default - the conversation is recorded but not analysed
   */
  readonly analytics?: ContactLensAnalytics;
}

/**
 * Sets which participants are recorded, and how Contact Lens analyses the
 * recording.
 *
 * Recording is off until an action turns it on, and stays on for the rest of the
 * contact — so a flow that must not record a payment can turn recording off
 * before collecting the card number and back on afterwards. Turn it off by
 * leaving both `recordAgent` and `recordCustomer` unset.
 *
 * This is the older of the two recording actions. It covers voice recording and
 * voice analytics well, but reaches chat analytics only as an on/off switch; for
 * in-flight chat redaction or per-channel settings use
 * `UpdateContactRecordingAndAnalyticsBehavior`.
 *
 * Amazon Connect Customer does not support this action in agent whisper, customer whisper
 * or customer hold flows, and rejects a flow of one of those types that contains
 * it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const record = new connectflows.UpdateContactRecordingBehavior(this, 'Record', {
 *   recordAgent: true,
 *   recordCustomer: true,
 *   analytics: {
 *     language: connectflows.ParameterValue.fromString('en-US'),
 *     voiceMode: connectflows.VoiceAnalyticsMode.POST_CONTACT,
 *     redaction: {
 *       results: connectflows.RedactionResults.REDACTED_ONLY,
 *       entities: [connectflows.RedactionEntity.CREDIT_DEBIT_NUMBER],
 *     },
 *   },
 * });
 * record.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactrecordingbehavior.html
 */
export class UpdateContactRecordingBehavior extends NonTerminalAction {
  private readonly props: UpdateContactRecordingBehaviorProps;

  constructor(scope: Construct, id: string, props: UpdateContactRecordingBehaviorProps = {}) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_RECORDING_BEHAVIOR;
  }

  public renderParameters(): object {
    return omitUndefined({
      RecordingBehavior: this.renderRecordingBehavior(),
      AnalyticsBehavior: this.renderAnalyticsBehavior(),
    });
  }

  private renderRecordingBehavior(): object {
    const recordedParticipants = new Array<string>();
    if (this.props.recordAgent === true) {
      recordedParticipants.push('Agent');
    }
    if (this.props.recordCustomer === true) {
      recordedParticipants.push('Customer');
    }

    return omitUndefined({
      // Always emitted: an empty list is how the flow language spells "stop
      // recording", so leaving it out would mean something else.
      RecordedParticipants: recordedParticipants,
      ScreenRecordedParticipants: this.props.recordAgentScreen === undefined
        ? undefined
        : (this.props.recordAgentScreen ? ['Agent'] : []),
      IVRRecordingBehavior: this.props.recordIvr === undefined
        ? undefined
        : (this.props.recordIvr ? 'Enabled' : 'Disabled'),
    });
  }

  private renderAnalyticsBehavior(): object | undefined {
    const analytics = this.props.analytics;
    if (analytics === undefined) {
      return undefined;
    }

    return omitUndefined({
      Enabled: renderBoolean(true),
      AnalyticsLanguage: analytics.language.jsonValue,
      ...renderAnalyticsRedaction(analytics.redaction),
      // Both channels are always named, each with the mode asked for and an
      // empty list where none was. Amazon Connect rejects a Voice list holding
      // more than one mode, which is why voiceMode is singular.
      ChannelConfiguration: {
        Chat: { AnalyticsModes: analytics.analyzeChat === true ? ['ContactLens'] : [] },
        Voice: { AnalyticsModes: analytics.voiceMode === undefined ? [] : [analytics.voiceMode] },
      },
      SummaryConfiguration: renderSummaryConfiguration(analytics.summaryModes),
      SentimentConfiguration: renderSentimentConfiguration(analytics.sentiment),
    });
  }
}
