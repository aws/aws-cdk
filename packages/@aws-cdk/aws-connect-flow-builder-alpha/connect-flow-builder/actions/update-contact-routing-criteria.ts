import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { RoutingCriteria } from './parameters/routing-criteria';

/**
 * Properties for an `UpdateContactRoutingCriteria` action.
 */
export interface UpdateContactRoutingCriteriaProps extends ActionProps {
  /**
   * Which agents the contact may be offered to, and for how long.
   */
  readonly routingCriteria: RoutingCriteria;
}

/**
 * Narrows down which agents in the queue a contact may be offered to.
 *
 * The criteria are a list of steps tried in order, each holding the contact
 * back for the agents it names until the step runs out of time. When every step
 * has expired the contact is offered to any agent in its queue, so this makes
 * routing more selective for a while without risking a contact that is never
 * answered.
 *
 * Set the criteria before the contact is queued, or from the customer queue flow
 * while it waits. Amazon Connect Customer supports the action in inbound, customer queue,
 * transfer to agent and transfer to queue flows only.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const preferFluent = new connectflows.UpdateContactRoutingCriteria(this, 'PreferFluent', {
 *   routingCriteria: connectflows.RoutingCriteria.fromSteps([
 *     {
 *       expression: connectflows.RoutingExpression.proficiencyAtLeast({
 *         name: 'Language',
 *         value: 'French',
 *         level: 4,
 *       }),
 *       expiry: connectflows.DurationValue.of(Duration.minutes(1)),
 *     },
 *   ]),
 * });
 * preferFluent.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-updateroutingcriteria.html
 */
export class UpdateContactRoutingCriteria extends NonTerminalAction {
  private readonly props: UpdateContactRoutingCriteriaProps;

  constructor(scope: Construct, id: string, props: UpdateContactRoutingCriteriaProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_ROUTING_CRITERIA;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      RoutingCriteria: this.props.routingCriteria.renderRoutingCriteria(),
    };
  }
}
