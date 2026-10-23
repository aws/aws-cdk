import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import type { QueueReference } from './parameters/queue-reference';
import { omitUndefined } from '../private/render';

/**
 * The single real time metric a `CheckMetricData` action branches on.
 *
 * The member values are verbatim the strings emitted in the flow language JSON.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-checkmetricdata.html
 */
export enum MetricType {
  /**
   * The number of agents whose state is set to Available.
   */
  NUMBER_OF_AGENTS_AVAILABLE = 'NumberOfAgentsAvailable',

  /**
   * The number of agents logged in and in the Available, ACW or Busy state.
   */
  NUMBER_OF_AGENTS_STAFFED = 'NumberOfAgentsStaffed',

  /**
   * The number of agents logged in and in any state other than offline.
   */
  NUMBER_OF_AGENTS_ONLINE = 'NumberOfAgentsOnline',

  /**
   * How long, in seconds, the contact that has been in the queue longest has
   * been waiting.
   */
  OLDEST_CONTACT_IN_QUEUE_AGE_SECONDS = 'OldestContactInQueueAgeSeconds',

  /**
   * The number of contacts currently in the queue.
   */
  NUMBER_OF_CONTACTS_IN_QUEUE = 'NumberOfContactsInQueue',
}

/**
 * Properties for a `CheckMetricData` action.
 */
export interface CheckMetricDataProps extends ActionProps {
  /**
   * The metric to branch on.
   *
   * Amazon Connect Customer requires this to be chosen at deployment time, so it cannot
   * be a reference resolved per contact.
   */
  readonly metricType: MetricType;

  /**
   * The queue to read the metric from.
   *
   * @default - the queue the contact is currently targeting
   */
  readonly queue?: QueueReference;
}

/**
 * Branches the flow on one real time metric about a queue.
 *
 * Conditions are evaluated in the order they were added, and the first match
 * wins; when nothing matches the flow follows the transition set with `next`.
 * Amazon Connect Customer only supports `whenGreaterThan` on the three agent count
 * metrics and rejects a flow that compares one any other way, so use
 * `MetricType.NUMBER_OF_CONTACTS_IN_QUEUE` or
 * `MetricType.OLDEST_CONTACT_IN_QUEUE_AGE_SECONDS` for anything else.
 *
 * Use `GetMetricData` instead to fetch every metric at once and read the values
 * back rather than branch on one of them.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const toQueue: connectflows.TransferContactToQueue;
 * declare const offerCallback: connectflows.MessageParticipant;
 *
 * const busy = new connectflows.CheckMetricData(this, 'CheckQueue', {
 *   metricType: connectflows.MetricType.NUMBER_OF_CONTACTS_IN_QUEUE,
 * });
 * busy.whenGreaterThan(10, offerCallback);
 * busy.next(toQueue);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-checkmetricdata.html
 */
export class CheckMetricData extends NonTerminalAction {
  private readonly props: CheckMetricDataProps;

  constructor(scope: Construct, id: string, props: CheckMetricDataProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CHECK_METRIC_DATA;
  }

  /**
   * Continue the flow with `action` when the metric equals `value`.
   *
   * @param value the value to compare the metric against
   * @param action the action to run when the metric matches
   */
  public whenEqualTo(value: number, action: Action): void {
    this.addConditionTransition(Condition.isEqualTo(`${value}`), action);
  }

  /**
   * Continue the flow with `action` when the metric is greater than `value`.
   *
   * @param value the value to compare the metric against
   * @param action the action to run when the metric matches
   */
  public whenGreaterThan(value: number, action: Action): void {
    this.addConditionTransition(Condition.numberGreaterThan(value), action);
  }

  /**
   * Continue the flow with `action` when the metric is greater than or equal to
   * `value`.
   *
   * @param value the value to compare the metric against
   * @param action the action to run when the metric matches
   */
  public whenGreaterOrEqualTo(value: number, action: Action): void {
    this.addConditionTransition(Condition.numberGreaterOrEqualTo(value), action);
  }

  /**
   * Continue the flow with `action` when the metric is less than `value`.
   *
   * @param value the value to compare the metric against
   * @param action the action to run when the metric matches
   */
  public whenLessThan(value: number, action: Action): void {
    this.addConditionTransition(Condition.numberLessThan(value), action);
  }

  /**
   * Continue the flow with `action` when the metric is less than or equal to
   * `value`.
   *
   * @param value the value to compare the metric against
   * @param action the action to run when the metric matches
   */
  public whenLessOrEqualTo(value: number, action: Action): void {
    this.addConditionTransition(Condition.numberLessOrEqualTo(value), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderTransitions(): object {
    if (!this.hasConditionTransitions) {
      throw new ValidationError(
        lit`CheckMetricDataWithoutConditions`,
        `action ${JSON.stringify(this.identifier)} has no condition to check the metric against; ` +
          'call one of its when methods at least once',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return omitUndefined({
      ...this.props.queue?.renderQueueReference(),
      MetricType: this.props.metricType,
    });
  }
}
