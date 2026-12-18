import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `ResumeContact` action.
 */
export interface ResumeContactProps extends ActionProps {}

/**
 * Takes a paused contact out of the paused state.
 *
 * A contact is paused through the API or by an agent, not from a flow — there is
 * no `PauseContact` action. What a flow can do is resume one, which is why this
 * pairs with the `pauseContact` and `resumeContact` event hooks on
 * `UpdateContactEventHooks`: those name the flows that *run* when a contact is
 * paused or resumed, and this is the action that does the resuming.
 *
 * Resuming a contact that is not paused is not an error the flow can branch on.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const resume = new connectflows.ResumeContact(this, 'Resume');
 * resume.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactresumecontact.html
 */
export class ResumeContact extends NonTerminalAction {
  constructor(scope: Construct, id: string, props: ResumeContactProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.RESUME_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {};
  }
}
