import { Tokenization } from 'aws-cdk-lib';
import type { DurationValue } from '../../duration-value';
import type { ParameterValue } from '../../parameter-value';
import { renderDurationString } from '../../private/duration';

/**
 * A preference for the agents in one hierarchy group, applied to a queued
 * contact for a while.
 *
 * While the preference lasts, Amazon Connect Customer tries to route the contact to an
 * agent in the group before offering it to the rest of the queue. Both
 * properties are required together, because the service rejects a proficiency
 * that never expires as readily as one with no group to prefer.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/proficiency-routing.html
 */
export interface AgentHierarchyProficiency {
  /**
   * The agent hierarchy group whose agents to prefer.
   *
   * A `.../agent-group/<id>` ARN or a bare hierarchy group id. The group must
   * exist on the instance the flow belongs to; the service only finds out while
   * the contact is running.
   */
  readonly agentHierarchy: ParameterValue;

  /**
   * How long to keep preferring that hierarchy group.
   *
   * Once it runs out the contact is offered to the whole queue as usual. Must be
   * a whole number of seconds, at most 10 minutes. `Duration.seconds(0)` applies
   * the preference without expiring it. A reference must resolve to a number of
   * seconds.
   */
  readonly expiration: DurationValue;
}

/**
 * How an `UpdateContactRoutingBehavior` action changes a queued contact's place
 * in its queue.
 *
 * Amazon Connect Customer accepts exactly one of a priority, a queue time adjustment or
 * an agent hierarchy preference per action — use the static factory methods to
 * choose. To do two of them to the same contact, chain two actions.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactroutingbehavior.html
 */
export class ContactRoutingBehavior {
  /**
   * Route the contact ahead of every contact in the queue with a higher
   * priority number.
   *
   * Priority beats waiting time: a contact at priority 1 is offered before one
   * at priority 5 that has waited longer. Contacts at the same priority are
   * still ordered by how long they have waited.
   *
   * @param priority the priority to give the contact, from 1 upwards. Cannot be resolved per contact — the service rejects a reference here.
   */
  public static queuePriority(priority: number): ContactRoutingBehavior {
    return new ContactRoutingBehavior({ QueuePriority: Tokenization.stringifyNumber(priority) }, false);
  }

  /**
   * Route the contact as though it had waited `seconds` longer than it has.
   *
   * Amazon Connect Customer offers the contact that has waited longest first, so a
   * positive adjustment moves the contact forward in its queue and a negative
   * one moves it back. The contact's real waiting time, and the metrics derived
   * from it, are untouched.
   *
   * @param seconds how much to add to the contact's waiting time, or subtract from it when negative. Cannot be resolved per contact — the service rejects a reference here.
   */
  public static adjustQueueTimeSeconds(seconds: number): ContactRoutingBehavior {
    return new ContactRoutingBehavior({ QueueTimeAdjustmentSeconds: Tokenization.stringifyNumber(seconds) }, false);
  }

  /**
   * Offer the contact to the agents in one hierarchy group first, for a while.
   *
   * This is not part of the published flow language reference; it is the flow
   * language behind the *Set routing criteria* block's hierarchy option, and is
   * verified against the service. `UpdateContactRoutingCriteria` expresses the
   * same idea in terms of predefined attributes, which is the documented route.
   *
   * @param proficiency the hierarchy group to prefer, and for how long
   */
  public static agentHierarchyProficiency(proficiency: AgentHierarchyProficiency): ContactRoutingBehavior {
    return new ContactRoutingBehavior({
      RoutingProficiencies: {
        AgentHierarchyProficiency: {
          AgentHierarchy: proficiency.agentHierarchy.jsonValue,
          ExpirationSeconds: renderDurationString(proficiency.expiration, 'seconds', 'expiration'),
        },
      },
    }, true);
  }

  /**
   * Whether Amazon Connect Customer requires the action that carries this behavior to
   * route an error somewhere.
   *
   * Only a routing proficiency can fail — the hierarchy group it names may not
   * exist — and the service rejects a flow whose action leaves that failure
   * nowhere to go. A priority or a queue time adjustment cannot fail, and the
   * action carrying one needs no error transition at all.
   */
  public readonly requiresErrorTransition: boolean;

  private readonly json: object;

  private constructor(json: object, requiresErrorTransition: boolean) {
    this.json = json;
    this.requiresErrorTransition = requiresErrorTransition;
  }

  /**
   * Render this routing behavior to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderRoutingBehavior(): object {
    return this.json;
  }
}
