import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import type { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined, renderParameterValueMap } from '../private/render';
import type { ViewValue } from '../resource-values';

/**
 * The only place Amazon Connect Customer can be told to keep a view's responses out of.
 */
const TRANSCRIPT = 'TRANSCRIPT';

/**
 * Properties for a `ShowView` action.
 */
export interface ShowViewProps extends ActionProps {
  /**
   * The view to show.
   *
   * Either the id or the name of a view in the instance. A view built in the
   * Amazon Connect Customer console is named by its id; the ones Connect Customer provides,
   * such as `DetailView`, are named by name.
   */
  readonly viewId: ViewValue;

  /**
   * The version of the view to show.
   *
   * Pin this to a published version number to keep a flow on a known revision of
   * a view, or leave it unset to follow the latest one.
   *
   * @default - the latest version of the view
   */
  readonly viewVersion?: ParameterValue;

  /**
   * How long to wait for the view to be submitted before giving up on it.
   *
   * A view nobody submitted in time raises
   * `ActionErrorType.TIME_LIMIT_EXCEEDED`. Must be between one second and six
   * days. Amazon Connect Customer requires a time limit, which is why this property is not
   * optional.
   *
   * A reference must resolve to a number of seconds.
   */
  readonly invocationTimeLimit: DurationValue;

  /**
   * The data to render the view with.
   *
   * The shape is the view's own: each key is whatever the view's schema calls
   * for, so this is free-form and the keys are passed through as given. A step by
   * step guide reads them to fill in headings, lists and defaults.
   *
   * @default - the view is rendered with no data
   */
  readonly viewData?: { [key: string]: ParameterValue };

  /**
   * Keep what the participant entered into the view out of the contact
   * transcript.
   *
   * Set this on a view that collects anything sensitive — a card number, a date
   * of birth — so the responses are not written into the transcript Contact Lens
   * and the agent can read back. The transcript is the only place Amazon Connect Customer
   * can be told to hold them back from.
   *
   * Rendered as `SensitiveDataConfiguration`.
   *
   * @default false
   */
  readonly hideResponseFromTranscript?: boolean;
}

/**
 * Shows a view — a step-by-step guide to an agent, or a form to a customer in
 * chat — and branches on what they did with it.
 *
 * The flow stops here until the view is submitted or the time limit runs out.
 * What the participant entered is readable afterwards with
 * `ParameterValue.fromJsonPath('$.External.<key>')`, and the action's branches are the view's own actions:
 * the name of the button they pressed, whatever the view calls it. Because the
 * operands come from the view rather than from Amazon Connect Customer, they are given as
 * plain conditions with `when`.
 *
 * Connect Customer requires all three of `ActionErrorType.NO_MATCHING_ERROR`,
 * `ActionErrorType.NO_MATCHING_CONDITION` and
 * `ActionErrorType.TIME_LIMIT_EXCEEDED` to be routed, and this library falls
 * them through to `next` when they are not handled explicitly.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const openCase: connectflows.CreateCase;
 *
 * const guide = new connectflows.ShowView(this, 'TakeDetails', {
 *   viewId: connectflows.ViewValue.fromString('DetailView'),
 *   invocationTimeLimit: connectflows.DurationValue.of(Duration.minutes(5)),
 *   viewData: {
 *     Heading: connectflows.ParameterValue.fromString('What can we help with?'),
 *   },
 *   hideResponseFromTranscript: true,
 * });
 * guide.when(connectflows.Condition.isEqualTo('Submit'), openCase);
 * guide.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/show-view-block.html
 */
export class ShowView extends NonTerminalAction {
  private readonly props: ShowViewProps;

  constructor(scope: Construct, id: string, props: ShowViewProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.SHOW_VIEW;
  }

  /**
   * Continue the flow with `action` when `condition` matches what the
   * participant did with the view.
   *
   * The value being matched is the view's own action — the name of the button
   * that was pressed — so the operand comes from the view's schema rather than
   * from Amazon Connect Customer. Anything with no branch of its own follows
   * `ActionErrorType.NO_MATCHING_CONDITION`.
   *
   * @param condition the condition to evaluate against the view's action
   * @param action the action to run when the condition matches
   */
  public when(condition: Condition, action: Action): void {
    this.addConditionTransition(condition, action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [
      ActionErrorType.NO_MATCHING_ERROR,
      ActionErrorType.NO_MATCHING_CONDITION,
      ActionErrorType.TIME_LIMIT_EXCEEDED,
    ];
  }

  public renderParameters(): object {
    return omitUndefined({
      ViewResource: omitUndefined({
        Id: this.props.viewId.jsonValue,
        Version: this.props.viewVersion?.jsonValue,
      }),
      InvocationTimeLimitSeconds: renderDurationString(this.props.invocationTimeLimit, 'seconds', 'invocationTimeLimit'),
      ViewData: this.props.viewData !== undefined ? renderParameterValueMap(this.props.viewData) : undefined,
      SensitiveDataConfiguration: this.props.hideResponseFromTranscript === true
        ? { HideResponseOn: [TRANSCRIPT] }
        : undefined,
    });
  }
}
