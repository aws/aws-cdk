import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { ContactRoutingBehavior } from './parameters/contact-routing-behavior';

/**
 * Properties for an `UpdateContactRoutingBehavior` action.
 */
export interface UpdateContactRoutingBehaviorProps extends ActionProps {
  /**
   * How to change the contact's place in the queue it is waiting in.
   */
  readonly routingBehavior: ContactRoutingBehavior;
}

/**
 * Moves a queued contact up or down the queue it is waiting in.
 *
 * The contact has to be in a queue already for this to have an effect, so the
 * action belongs after the contact has been queued — in a customer queue flow,
 * or before a `TransferContactToQueue` that is about to place it.
 *
 * A priority or a queue time adjustment cannot fail, so unlike most actions this
 * one then needs no error transition at all. An agent hierarchy proficiency can
 * fail, and one is rendered with a fall-through error transition to `next`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const jumpQueue = new connectflows.UpdateContactRoutingBehavior(this, 'JumpQueue', {
 *   routingBehavior: connectflows.ContactRoutingBehavior.queuePriority(1),
 * });
 * jumpQueue.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactroutingbehavior.html
 */
export class UpdateContactRoutingBehavior extends NonTerminalAction {
  private readonly props: UpdateContactRoutingBehaviorProps;

  constructor(scope: Construct, id: string, props: UpdateContactRoutingBehaviorProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_ROUTING_BEHAVIOR;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return this.props.routingBehavior.requiresErrorTransition ? [ActionErrorType.NO_MATCHING_ERROR] : [];
  }

  public renderParameters(): object {
    return this.props.routingBehavior.renderRoutingBehavior();
  }
}
