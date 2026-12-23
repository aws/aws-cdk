import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { requireNonEmpty } from '../private/checks';

/**
 * Properties for an `UpdateFlowAttributes` action.
 */
export interface UpdateFlowAttributesProps extends ActionProps {
  /**
   * The attributes to set on the flow, keyed by attribute name.
   *
   * Values may be literals or references resolved at contact time. Later
   * actions in the same flow read an attribute back with
   * `ParameterValue.fromJsonPath('$.FlowAttributes.<name>')`.
   *
   * Either every attribute is set or none is.
   */
  readonly attributes: { [key: string]: ParameterValue };
}

/**
 * Sets attributes on the running flow.
 *
 * Flow attributes are the flow's own scratch space. Unlike the contact
 * attributes written by `UpdateContactAttributes`, they do **not** follow the
 * contact into another flow and are not shown to the agent — which is what
 * makes them the right place for working values the rest of the contact has no
 * business seeing.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const remember = new connectflows.UpdateFlowAttributes(this, 'Remember', {
 *   attributes: {
 *     attemptedMenu: connectflows.ParameterValue.fromString('main'),
 *   },
 * });
 * remember.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-updateflowattributes.html
 */
export class UpdateFlowAttributes extends NonTerminalAction {
  private readonly props: UpdateFlowAttributesProps;

  constructor(scope: Construct, id: string, props: UpdateFlowAttributesProps) {
    super(scope, id, props);

    requireNonEmpty(lit`UpdateFlowAttributesWithoutAttributes`, props.attributes, 'attributes', this);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_FLOW_ATTRIBUTES;
  }

  // The devguide lists no errors for this action, but a live CreateContactFlow
  // rejects a flow that leaves NoMatchingError unrouted:
  // "Action is missing required error. Error: NoMatchingError".
  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      // Each value is wrapped in its own object rather than being a bare
      // string, which is the one thing that makes this action's wire form
      // differ from UpdateContactAttributes.
      FlowAttributes: Object.fromEntries(
        Object.entries(this.props.attributes).map(([name, value]) => [name, { Value: value.jsonValue }]),
      ),
    };
  }
}
