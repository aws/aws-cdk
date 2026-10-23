import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { QueueReference } from './parameters/queue-reference';
import { omitUndefined } from '../private/render';

/**
 * A channel a queue serves.
 *
 * The named constants cover the channels Amazon Connect Customer documents for a metric
 * lookup. The channel may also be chosen per contact, so `of` takes any value.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-getmetricdata.html
 */
export class QueueChannel {
  /**
   * Voice contacts only.
   */
  public static readonly VOICE = new QueueChannel('Voice');

  /**
   * Chat contacts only.
   */
  public static readonly CHAT = new QueueChannel('Chat');

  /**
   * Any other channel, or a channel chosen at contact time.
   *
   * @param channel the channel name, as Amazon Connect Customer spells it
   */
  public static of(channel: ParameterValue): QueueChannel {
    return new QueueChannel(channel.jsonValue);
  }

  /**
   * The channel exactly as it appears in the flow language JSON.
   */
  public readonly jsonValue: string;

  private constructor(jsonValue: string) {
    this.jsonValue = jsonValue;
  }
}

/**
 * Properties for a `GetMetricData` action.
 */
export interface GetMetricDataProps extends ActionProps {
  /**
   * The queue to fetch metrics for.
   *
   * @default - the queue the contact is currently targeting
   */
  readonly queue?: QueueReference;

  /**
   * The channel to restrict the metrics to.
   *
   * @default - metrics cover every channel the queue serves
   */
  readonly channel?: QueueChannel;
}

/**
 * Fetches every real time metric about a queue and makes them available to the
 * rest of the flow.
 *
 * This action does not branch. It loads the metrics, and later actions read them
 * back with `ParameterValue.fromJsonPath` — so pair it with `Compare`, or with a
 * `MessageParticipant` that tells the customer how long the wait is. To branch
 * on a single metric without reading it back, use `CheckMetricData` instead.
 *
 * The metrics it loads, by JSONPath:
 *
 * | JSONPath | Metric |
 * |---|---|
 * | `$.Metrics.Queue.Name` | The name of the queue |
 * | `$.Metrics.Queue.ARN` | The ARN of the queue |
 * | `$.Metrics.Queue.Size` | Contacts currently in the queue |
 * | `$.Metrics.Queue.OldestContactAge` | Seconds the longest-waiting contact has waited |
 * | `$.Metrics.Queue.EstimatedWaitTime` | Estimated seconds before a contact reaches an agent |
 * | `$.Metrics.Agents.Online.Count` | Agents logged in, in any state but offline |
 * | `$.Metrics.Agents.Available.Count` | Agents in the Available state |
 * | `$.Metrics.Agents.Staffed.Count` | Agents in the Available, ACW or Busy state |
 * | `$.Metrics.Agents.AfterContactWork.Count` | Agents in after contact work |
 * | `$.Metrics.Agents.Busy.Count` | Agents active on a contact |
 * | `$.Metrics.Agents.Missed.Count` | Agents in the Missed state |
 * | `$.Metrics.Agents.NonProductive.Count` | Agents in a non-productive state |
 *
 * Every metric is null when the contact centre has no activity to report, and a
 * null metric matches no numeric condition.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const metrics = new connectflows.GetMetricData(this, 'Metrics');
 *
 * const announce = new connectflows.MessageParticipant(this, 'Announce', {
 *   text: connectflows.ParameterValue.fromString(
 *     'There are $.Metrics.Queue.Size callers ahead of you.',
 *   ),
 * });
 * announce.next(end);
 *
 * metrics.next(announce);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-getmetricdata.html
 */
export class GetMetricData extends NonTerminalAction {
  private readonly props: GetMetricDataProps;

  constructor(scope: Construct, id: string, props: GetMetricDataProps = {}) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_METRIC_DATA;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.queue?.renderQueueReference(),
      QueueChannel: this.props.channel?.jsonValue,
    });
  }
}
