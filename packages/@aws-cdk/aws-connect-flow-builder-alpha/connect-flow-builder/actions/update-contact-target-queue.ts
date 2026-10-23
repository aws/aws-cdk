import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { ContactTargetQueue } from './parameters/contact-target-queue';

/**
 * Properties for an `UpdateContactTargetQueue` action.
 */
export interface UpdateContactTargetQueueProps extends ActionProps {
  /**
   * The queue to point the contact at.
   */
  readonly targetQueue: ContactTargetQueue;
}

/**
 * Sets the queue a contact is targeting, without placing it in that queue.
 *
 * This action only records the choice. Pair it with `TransferContactToQueue` to
 * actually place the contact in the queue it now targets — separating the two
 * lets a flow choose a queue, announce it, check its capacity, and only then
 * commit.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const setQueue = new connectflows.UpdateContactTargetQueue(this, 'SetQueue', {
 *   targetQueue: connectflows.ContactTargetQueue.fromQueue(
 *     connectflows.ParameterValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/queue/22222222-2222-2222-2222-222222222222'),
 *   ),
 * });
 * setQueue.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-updatecontacttargetqueue.html
 */
export class UpdateContactTargetQueue extends NonTerminalAction {
  private readonly props: UpdateContactTargetQueueProps;

  constructor(scope: Construct, id: string, props: UpdateContactTargetQueueProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_TARGET_QUEUE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return this.props.targetQueue.renderTargetQueue();
  }
}
