import { ValidationError } from 'aws-cdk-lib';
import type { IArrayBox, IBox, IReadableBox } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Box, lit, noBoxStackTraces } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Action } from './action';
import type { ActionErrorType } from './action-type';
import type { Condition } from './condition';
import type { ConditionJson, ConditionTransitionJson, ErrorTransitionJson, TransitionsJson } from '../../private/flow-language';

/**
 * An action that continues the flow by transitioning to another action.
 *
 * Every non-terminal action needs a default transition, set with `next`. It may
 * additionally route to other actions when a specific error occurs, set with
 * `addErrorTransition`; branching actions such as `Compare` add conditional
 * transitions on top of that.
 */
@noBoxStackTraces
export abstract class NonTerminalAction extends Action {
  // Held in boxes so the rendered content records, under CDK_DEBUG, the user
  // code that added each transition.
  private readonly defaultNextAction: IBox<Action | undefined> = Box.fromValue<Action | undefined>(undefined);
  private readonly conditionTransitions: IArrayBox<ConditionTransition> = Box.fromArray<ConditionTransition>([]);
  private readonly errorTransitions: IArrayBox<ErrorTransition> = Box.fromArray<ErrorTransition>([]);
  private readonly routedBranches = new Set<string>();

  public get outboundActions(): Action[] {
    const actions = new Array<Action>();
    const next = this.defaultNextAction.get();
    if (next !== undefined) {
      actions.push(next);
    }
    actions.push(...this.conditionTransitions.get().map((t) => t.action));
    actions.push(...this.errorTransitions.get().map((t) => t.action));
    return actions;
  }

  /** @internal */
  public _transitionBoxes(): IReadableBox<unknown>[] {
    return [this.defaultNextAction, this.conditionTransitions, this.errorTransitions];
  }

  /**
   * Continue the flow with `action` once this action completes.
   *
   * For a branching action this is the fall-through taken when no condition
   * matched.
   *
   * @param action the action to run next
   */
  public next(action: Action): void {
    const existing = this.defaultNextAction.get();
    if (existing !== undefined) {
      throw new ValidationError(
        lit`ActionAlreadyHasNext`,
        `action ${JSON.stringify(this.identifier)} already transitions to ${JSON.stringify(existing.identifier)}; ` +
          'call next() only once per action',
        this,
      );
    }
    this.defaultNextAction.set(action);
  }

  /**
   * Continue the flow with `action` when this action raises `errorType`.
   *
   * Use `ActionErrorType.NO_MATCHING_ERROR` to catch every error that has no
   * more specific transition. Each action documents the error types it can
   * raise.
   *
   * @param errorType the error to handle
   * @param action the action to run when the error occurs
   */
  public addErrorTransition(errorType: ActionErrorType, action: Action): void {
    if (this.errorTransitions.some((t) => t.errorType === errorType)) {
      throw new ValidationError(
        lit`DuplicateErrorTransition`,
        `action ${JSON.stringify(this.identifier)} already handles the error ${JSON.stringify(errorType)}`,
        this,
      );
    }
    this.errorTransitions.push({ errorType, action });
  }

  /**
   * Continue the flow with `action` when `condition` matches.
   *
   * Conditions are evaluated in the order they were added, and the first match
   * wins. Exposed by the subclasses that support branching.
   *
   * @param condition the condition to evaluate
   * @param action the action to run when the condition matches
   */
  protected addConditionTransition(condition: Condition, action: Action): void {
    this.conditionTransitions.push({ condition, action });
  }

  /**
   * Record that the branch `branch` has been routed, and fail if it already was.
   *
   * A branching action calls this from each branch method, so that routing the
   * same branch twice, which Amazon Connect Customer rejects, fails at synthesis
   * with a message naming the method instead.
   *
   * @param branch a key identifying the branch within this action
   * @param description how the message names the branch, for example `"a within-hours branch"`
   * @param method the method that routes it, for example `"whenWithinHours()"`
   */
  protected routeBranchOnce(branch: string, description: string, method: string): void {
    if (this.routedBranches.has(branch)) {
      throw new ValidationError(
        lit`DuplicateBranch`,
        `action ${JSON.stringify(this.identifier)} already has ${description}; call ${method} only once for it`,
        this,
      );
    }
    this.routedBranches.add(branch);
  }

  /**
   * Whether any conditional transition has been added to this action.
   *
   * Branching actions use this to reject a configuration the service would,
   * such as a `Compare` with nothing to compare against.
   */
  protected get hasConditionTransitions(): boolean {
    return this.conditionTransitions.get().length > 0;
  }

  /**
   * The error types Amazon Connect Customer requires this action to route somewhere.
   *
   * The service rejects a flow whose action omits one of these, so any that the
   * user has not handled with `addErrorTransition` are rendered pointing at the
   * default transition. Which errors are required depends on the action type and
   * on how it is configured, so subclasses compute this from their own props.
   *
   * @default - none are required
   */
  protected get requiredErrorTypes(): ActionErrorType[] {
    return [];
  }

  public renderTransitions(): object {
    const next = this.defaultNextAction.get();
    if (next === undefined) {
      throw new ValidationError(
        lit`ActionMissingNext`,
        `action ${JSON.stringify(this.identifier)} of type ${JSON.stringify(this.actionType.name)} has no action to transition to; ` +
          'call next() on it',
        this,
      );
    }
    const defaultNextAction = next.identifier;

    const errors = this.errorTransitions.get().map((t): ErrorTransitionJson => ({
      NextAction: t.action.identifier,
      ErrorType: t.errorType,
    }));

    // Amazon Connect rejects the flow outright when a required error is
    // missing, so fall the unhandled ones through to the default transition
    // rather than making every user restate them. An explicit
    // addErrorTransition still wins.
    for (const errorType of this.requiredErrorTypes) {
      if (!this.errorTransitions.some((t) => t.errorType === errorType)) {
        errors.push({ NextAction: defaultNextAction, ErrorType: errorType });
      }
    }

    return {
      NextAction: defaultNextAction,
      Conditions: this.conditionTransitions.get().map((t): ConditionTransitionJson => ({
        NextAction: t.action.identifier,
        Condition: t.condition.renderCondition() as ConditionJson,
      })),
      Errors: errors,
    } satisfies TransitionsJson;
  }
}

/**
 * A conditional transition awaiting rendering.
 */
interface ConditionTransition {
  readonly condition: Condition;
  readonly action: Action;
}

/**
 * An error transition awaiting rendering.
 */
interface ErrorTransition {
  readonly errorType: ActionErrorType;
  readonly action: Action;
}
