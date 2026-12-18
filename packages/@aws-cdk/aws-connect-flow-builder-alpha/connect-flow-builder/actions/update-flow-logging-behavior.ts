import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Whether Amazon Connect Customer writes flow logs for the contact.
 */
export enum FlowLoggingBehavior {
  /**
   * Log every action the flow runs to CloudWatch Logs.
   */
  ENABLED = 'Enabled',

  /**
   * Stop logging.
   */
  DISABLED = 'Disabled',
}

/**
 * Properties for an `UpdateFlowLoggingBehavior` action.
 */
export interface UpdateFlowLoggingBehaviorProps extends ActionProps {
  /**
   * Whether to log the actions the flow runs.
   *
   * Amazon Connect Customer requires this to be a literal, so it cannot be chosen at
   * contact time.
   */
  readonly loggingBehavior: FlowLoggingBehavior;
}

/**
 * Turns flow logging on or off for the rest of the contact.
 *
 * Flow logs record every action a flow runs, along with the contact data it
 * saw, which makes them both the first place to look when a flow misbehaves and
 * somewhere sensitive data must not end up. Bracket the part of a flow that
 * handles something private — a card number, a date of birth — with a
 * `DISABLED` and an `ENABLED` action.
 *
 * The setting outlives the flow that set it: it carries into the rest of the
 * contact and into new segments, until another action changes it.
 *
 * @example
 * declare const collectCardNumber: connectflows.GetParticipantInput;
 *
 * const stopLogging = new connectflows.UpdateFlowLoggingBehavior(this, 'StopLogging', {
 *   loggingBehavior: connectflows.FlowLoggingBehavior.DISABLED,
 * });
 * stopLogging.next(collectCardNumber);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-updateflowloggingbehavior.html
 */
export class UpdateFlowLoggingBehavior extends NonTerminalAction {
  private readonly loggingBehavior: FlowLoggingBehavior;

  constructor(scope: Construct, id: string, props: UpdateFlowLoggingBehaviorProps) {
    super(scope, id, props);

    this.loggingBehavior = props.loggingBehavior;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_FLOW_LOGGING_BEHAVIOR;
  }

  public renderParameters(): object {
    return { FlowLoggingBehavior: this.loggingBehavior };
  }
}
