import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { ContactEventHook } from './parameters/contact-event-hook';

/**
 * Properties for an `UpdateContactEventHooks` action.
 */
export interface UpdateContactEventHooksProps extends ActionProps {
  /**
   * The events to point at flows, and the flow to run for each.
   *
   * Every event may appear at most once. Events left out keep whatever flow the
   * contact already had for them, so this action adds to and overrides the
   * contact's hooks rather than replacing the whole set.
   */
  readonly hooks: ContactEventHook[];
}

/**
 * Points a contact's event hooks at flows, so that events like queue, hold and
 * whisper run flows of their own.
 *
 * The hooks set here take effect for the rest of the contact and outlive the
 * flow that set them, which is what makes it worth setting a customer queue
 * flow well before the contact is queued.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const queueFlow: connect.CfnContactFlow;
 *
 * const setHooks = new connectflows.UpdateContactEventHooks(this, 'SetHooks', {
 *   hooks: [
 *     connectflows.ContactEventHook.customerQueue(
 *       connectflows.ParameterValue.fromString(queueFlow.attrContactFlowArn),
 *     ),
 *   ],
 * });
 * setHooks.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontacteventhooks.html
 */
export class UpdateContactEventHooks extends NonTerminalAction {
  private readonly eventHooks: { [event: string]: string };

  constructor(scope: Construct, id: string, props: UpdateContactEventHooksProps) {
    super(scope, id, props);

    this.eventHooks = {};
    for (const hook of props.hooks) {
      for (const [event, flow] of Object.entries(hook.renderEventHook())) {
        if (event in this.eventHooks) {
          throw new ValidationError(
            lit`DuplicateContactEventHook`,
            `hooks sets the ${event} event twice, and an event can only run one flow`,
            this,
          );
        }
        this.eventHooks[event] = flow;
      }
    }
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_EVENT_HOOKS;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return { EventHooks: this.eventHooks };
  }
}
