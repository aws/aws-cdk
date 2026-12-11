import type { ParameterValue } from '../../parameter-value';

/**
 * The queue an `UpdateContactTargetQueue` action points a contact at.
 *
 * A contact can be targeted at a standard queue or at a single agent's personal
 * queue, and Amazon Connect Customer requires exactly one of the two — use the static
 * factory methods to choose.
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-updatecontacttargetqueue.html
 */
export class ContactTargetQueue {
  /**
   * Target a standard queue, which any agent assigned to it can take contacts
   * from.
   *
   * @param queue the queue, as a `.../queue/<id>` ARN or a bare queue id. The queue must exist on the instance the flow belongs to; the service rejects the flow otherwise.
   */
  public static fromQueue(queue: ParameterValue): ContactTargetQueue {
    return new ContactTargetQueue({ QueueId: queue.jsonValue });
  }

  /**
   * Target one agent's personal queue, so that only that agent can take the
   * contact.
   *
   * Use this to send a contact back to the agent who handled it before, such as
   * after a callback.
   *
   * @param agent the agent, as a `.../agent/<id>` ARN or a bare agent id. An `.../queue/<id>` ARN is rejected here even though the parameter is a queue on the wire.
   */
  public static fromAgent(agent: ParameterValue): ContactTargetQueue {
    return new ContactTargetQueue({ AgentId: agent.jsonValue });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this target queue to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderTargetQueue(): object {
    return this.json;
  }
}
