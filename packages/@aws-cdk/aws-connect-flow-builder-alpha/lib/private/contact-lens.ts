import { omitUndefined } from './render';
import type { InFlightChatRedaction, Redaction, SummaryMode } from '../actions/parameters/contact-lens';

/**
 * Render a stored-transcript redaction configuration in the nested form the
 * `UpdateContactRecordingAndAnalyticsBehavior` action uses.
 */
export function renderRedaction(redaction: Redaction): object {
  return omitUndefined({
    Enabled: 'True',
    RedactionResults: redaction.results.jsonValue,
    RedactionMaskMode: redaction.maskMode,
    RedactionEntities: redaction.entities,
  });
}

/**
 * Render a stored-transcript redaction configuration in the flat, prefixed form
 * the older `UpdateContactRecordingBehavior` action uses.
 */
export function renderAnalyticsRedaction(redaction?: Redaction): object {
  if (redaction === undefined) {
    return {};
  }

  return omitUndefined({
    AnalyticsRedactionBehavior: 'Enabled',
    AnalyticsRedactionResults: redaction.results.jsonValue,
    AnalyticsRedactionMaskMode: redaction.maskMode,
    AnalyticsRedactionEntities: redaction.entities,
  });
}

/**
 * Render an in-flight chat redaction configuration.
 */
export function renderInFlightChatRedaction(redaction: InFlightChatRedaction): object {
  return omitUndefined({
    Enabled: 'True',
    RedactionMaskMode: redaction.maskMode,
    RedactionEntities: redaction.entities,
    DeliverUnprocessedMessages: renderBoolean(redaction.deliverUnprocessedMessages),
  });
}

/**
 * Render a `SummaryConfiguration`, or nothing at all when no summary was asked
 * for.
 */
export function renderSummaryConfiguration(summaryModes?: SummaryMode[]): object | undefined {
  return summaryModes === undefined ? undefined : { SummaryModes: summaryModes };
}

/**
 * Render a `SentimentConfiguration`, or nothing at all when the instance
 * default should stand.
 */
export function renderSentimentConfiguration(sentiment?: boolean): object | undefined {
  return sentiment === undefined ? undefined : { Enabled: renderBoolean(sentiment) };
}

/**
 * Render a boolean the way the flow language spells one: as the string `True`
 * or `False`, not as a JSON boolean.
 */
export function renderBoolean(value?: boolean): string | undefined {
  return value === undefined ? undefined : (value ? 'True' : 'False');
}
