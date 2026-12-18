import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `TransferContactToQueue` action.
 */
export interface TransferContactToQueueProps extends ActionProps {}

/**
 * Places the contact in the queue it is currently targeting, to wait for an
 * agent.
 *
 * Set the queue first with `UpdateContactTargetQueue`. The action fails if the
 * contact is already in a queue, or being routed to, joined to, or connected to
 * an agent.
 *
 * A full queue does not fail the contact silently — route
 * `ActionErrorType.QUEUE_AT_CAPACITY` somewhere that tells the participant, or
 * they will simply be dropped down the default transition.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const queueFull: connectflows.MessageParticipant;
 *
 * const toQueue = new connectflows.TransferContactToQueue(this, 'ToQueue');
 * toQueue.next(end);
 * toQueue.addErrorTransition(connectflows.ActionErrorType.QUEUE_AT_CAPACITY, queueFull);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-transfercontacttoqueue.html
 */
export class TransferContactToQueue extends NonTerminalAction {
  constructor(scope: Construct, id: string, props: TransferContactToQueueProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.TRANSFER_CONTACT_TO_QUEUE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.QUEUE_AT_CAPACITY];
  }

  public renderParameters(): object {
    return {};
  }
}
