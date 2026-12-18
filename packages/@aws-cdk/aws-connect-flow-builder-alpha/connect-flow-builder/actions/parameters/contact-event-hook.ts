import type { ContactFlowValue } from '../../resource-values';

/**
 * A contact event, and the flow Amazon Connect Customer runs when it happens.
 *
 * Each event holds at most one flow, so setting the same event twice is a
 * mistake rather than a way to run two flows. Use the static factory methods to
 * name the event; every one of them takes the flow the same way.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontacteventhooks.html
 */
export class ContactEventHook {
  /**
   * Run a flow while the agent has the customer on hold.
   *
   * The flow plays to the agent, not to the customer.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static agentHold(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('AgentHold', flow);
  }

  /**
   * Run a flow for the agent just before the customer is joined to them.
   *
   * The customer hears nothing of it; use `customerWhisper` for their side.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static agentWhisper(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('AgentWhisper', flow);
  }

  /**
   * Run a flow for the customer while the agent has them on hold.
   *
   * This is what the customer hears instead of silence, and it replaces the
   * queue's hold flow for this contact.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static customerHold(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('CustomerHold', flow);
  }

  /**
   * Run a flow for the customer while they wait in queue.
   *
   * This is the customer queue flow, the one place a `DequeueContactAndTransferToQueue`
   * or an `UpdateContactRoutingBehavior` can run. Setting it here overrides
   * whatever the queue itself is configured with.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static customerQueue(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('CustomerQueue', flow);
  }

  /**
   * Run a flow for whoever is left after the other participant hangs up.
   *
   * This is the disconnect flow: it runs when one side leaves and the other is
   * still connected, which is where a post-call survey belongs.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static customerRemaining(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('CustomerRemaining', flow);
  }

  /**
   * Run a flow for the customer just before they are joined to the agent.
   *
   * A good place to tell the customer the call may be recorded, and the only
   * hook that can still change recording behaviour before the two are joined.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static customerWhisper(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('CustomerWhisper', flow);
  }

  /**
   * Run a flow when the contact reaches the agent's workspace.
   *
   * The flow decides what the agent's application shows for this contact.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static defaultAgentUi(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('DefaultAgentUI', flow);
  }

  /**
   * Run a flow in the agent's workspace after the contact ends.
   *
   * This is the agent's side of a disconnect, and runs while they are still
   * doing after contact work.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static disconnectAgentUi(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('DisconnectAgentUI', flow);
  }

  /**
   * Run a flow when a task is paused.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static pauseContact(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('PauseContact', flow);
  }

  /**
   * Run a flow when a paused task is resumed.
   *
   * @param flow the flow to run, as a `.../contact-flow/<id>` ARN, a bare flow id, or a reference resolved per contact
   */
  public static resumeContact(flow: ContactFlowValue): ContactEventHook {
    return new ContactEventHook('ResumeContact', flow);
  }

  private readonly event: string;
  private readonly flow: ContactFlowValue;

  private constructor(event: string, flow: ContactFlowValue) {
    this.event = event;
    this.flow = flow;
  }

  /**
   * Render this event hook to its flow language form, a single entry map from
   * the event name to the flow.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderEventHook(): { [event: string]: string } {
    return { [this.event]: this.flow.jsonValue };
  }
}
