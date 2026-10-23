import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { QueueReference } from './parameters/queue-reference';

/**
 * Properties for a `DequeueContactAndTransferToQueue` action.
 */
export interface DequeueContactAndTransferToQueueProps extends ActionProps {
  /**
   * The queue to move the contact into.
   *
   * Required, unlike on the actions that only read a queue: moving a contact to
   * the queue it is already waiting in would mean nothing, so Amazon Connect Customer
   * rejects a flow that leaves the destination out.
   */
  readonly targetQueue: QueueReference;
}

/**
 * Takes a contact out of the queue it is waiting in and puts it in another one.
 *
 * The contact keeps its identity but starts a new segment, with the queued
 * segment recorded as its previous contact — a queue-to-queue transfer. Because
 * the contact has to be queued for that to be possible, Amazon Connect Customer only
 * supports this action in a customer queue flow, and it fails for a contact that
 * is already being joined to an agent.
 *
 * Use this rather than `UpdateContactTargetQueue` plus `TransferContactToQueue`
 * when the contact is already waiting: those two would queue it a second time.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const overflow = new connectflows.DequeueContactAndTransferToQueue(this, 'Overflow', {
 *   targetQueue: connectflows.QueueReference.fromQueue(
 *     connectflows.ParameterValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/queue/22222222-2222-2222-2222-222222222222'),
 *   ),
 * });
 * overflow.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-dequeuecontactandtransfertoqueue.html
 */
export class DequeueContactAndTransferToQueue extends NonTerminalAction {
  private readonly props: DequeueContactAndTransferToQueueProps;

  constructor(scope: Construct, id: string, props: DequeueContactAndTransferToQueueProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.DEQUEUE_CONTACT_AND_TRANSFER_TO_QUEUE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.QUEUE_AT_CAPACITY];
  }

  public renderParameters(): object {
    return this.props.targetQueue.renderQueueReference();
  }
}
