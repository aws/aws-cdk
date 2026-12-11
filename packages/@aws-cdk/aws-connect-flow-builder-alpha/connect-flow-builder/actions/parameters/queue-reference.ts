import type { ParameterValue } from '../../parameter-value';

/**
 * A queue an action reads metrics for, routes a callback through, or moves a
 * queued contact into.
 *
 * A queue is named either directly or by the agent whose personal queue it is,
 * and Amazon Connect Customer accepts only one of the two at a time — use the static
 * factory methods to choose. Most actions that take a `QueueReference` also
 * accept none at all, in which case they use the queue the contact is currently
 * targeting; `DequeueContactAndTransferToQueue` is the exception, since moving a
 * contact to the queue it is already in would mean nothing.
 *
 * This is not the same type as `ContactTargetQueue`: that one is the queue an
 * `UpdateContactTargetQueue` action points the contact at, and it is never
 * optional.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-getmetricdata.html
 */
export class QueueReference {
  /**
   * A standard queue, which any agent assigned to it can take contacts from.
   *
   * @param queue the queue, as a `.../queue/<id>` ARN or a bare queue id. The queue must exist on the instance the flow belongs to; the service rejects the flow otherwise.
   */
  public static fromQueue(queue: ParameterValue): QueueReference {
    return new QueueReference({ QueueId: queue.jsonValue });
  }

  /**
   * One agent's personal queue.
   *
   * Metrics read this way describe that single agent, so the agent counts are
   * only ever 0 or 1.
   *
   * @param agent the agent, as a `.../agent/<id>` ARN or a bare agent id. An `.../queue/<id>` ARN is rejected here even though the parameter is a queue on the wire.
   */
  public static fromAgent(agent: ParameterValue): QueueReference {
    return new QueueReference({ AgentId: agent.jsonValue });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this queue reference to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderQueueReference(): object {
    return this.json;
  }
}
