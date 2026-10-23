import { Names } from 'aws-cdk-lib';
import type { IReadableBox } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Construct } from 'constructs';
import type { ActionType } from './action-type';
import { MAX_ACTION_IDENTIFIER_LENGTH } from '../../private/constants';
import type { ActionJson } from '../../private/flow-language';

/**
 * Properties common to every flow action.
 */
export interface ActionProps {
  /**
   * The identifier this action is given in the flow language, and the name by
   * which other actions transition to it.
   *
   * Must be unique within the flow and at most 50 characters long.
   *
   * @default - a unique identifier derived from the construct path
   */
  readonly identifier?: string;
}

/**
 * A single action within an Amazon Connect Customer flow.
 *
 * An action is a node in the flow graph: it does one thing, and — unless it is
 * terminal — names the action to run next. A flow is described by handing its
 * first action to `FlowContent.forFlow` or `FlowContent.forModule`, which walks
 * the transitions to collect every reachable action.
 *
 * Subclass this only to model an action type this library does not yet cover.
 * For a one-off, writing the flow language by hand and passing it straight to
 * the `content` of `CfnContactFlow` is usually less work.
 */
export abstract class Action extends Construct {
  /**
   * The identifier this action is given in the flow language.
   */
  public readonly identifier: string;

  constructor(scope: Construct, id: string, props: ActionProps = {}) {
    super(scope, id);

    this.identifier = props.identifier ?? Names.uniqueResourceName(this, {
      maxLength: MAX_ACTION_IDENTIFIER_LENGTH,
    });
  }

  /**
   * The flow language type of this action, for example `MessageParticipant`.
   */
  public abstract get actionType(): ActionType;

  /**
   * Every action this action can transition to.
   *
   * Used to walk the flow graph; a terminal action returns an empty list.
   */
  public abstract get outboundActions(): Action[];

  /**
   * Render this action's `Parameters` object.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public abstract renderParameters(): object;

  /**
   * Render this action's `Transitions` object.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public abstract renderTransitions(): object;

  /**
   * The boxes holding this action's transitions, so that the rendered content
   * can attribute each transition to the user code that added it.
   *
   * @internal
   */
  public _transitionBoxes(): IReadableBox<unknown>[] {
    return [];
  }

  /**
   * Render this action to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderAction(): object {
    return {
      Identifier: this.identifier,
      Type: this.actionType,
      Transitions: this.renderTransitions(),
      Parameters: this.renderParameters(),
    } satisfies ActionJson;
  }
}
