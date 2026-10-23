import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import type { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `Compare` action.
 */
export interface CompareProps extends ActionProps {
  /**
   * The value every condition on this action is evaluated against.
   *
   * Usually a reference such as `ParameterValue.fromJsonPath('$.Attributes.language')`.
   * Required for simple conditions such as `Condition.isEqualTo('gold')`. Omit
   * it when the conditions are combined with `Condition.and` or `Condition.or`,
   * because each of those names the value it tests.
   *
   * @default - no comparison value; every condition must be combined
   */
  readonly comparisonValue?: ParameterValue;
}

/** The most combined conditions Amazon Connect Customer accepts on one `Compare`. */
const MAX_COMBINED_CONDITIONS = 10;

/**
 * Branches the flow by comparing a value against a series of conditions.
 *
 * Conditions are evaluated in the order they were added with `when`, and the
 * first match wins. When nothing matches, the flow follows the transition set
 * with `next`.
 *
 * A `Compare` uses either simple conditions, all tested against
 * `comparisonValue`, or conditions combined with `Condition.and` and
 * `Condition.or`, each naming the values it tests. Amazon Connect Customer does not
 * accept both on one action, and supports combined conditions only on instances
 * where enhanced compare conditions are enabled.
 *
 * @example
 * const end = new connectflows.DisconnectParticipant(this, 'End');
 * const vip = new connectflows.MessageParticipant(this, 'Vip', {
 *   text: connectflows.ParameterValue.fromString('Welcome back.'),
 * });
 * vip.next(end);
 *
 * const branch = new connectflows.Compare(this, 'CheckTier', {
 *   comparisonValue: connectflows.ParameterValue.fromJsonPath('$.Attributes.tier'),
 * });
 * branch.when(connectflows.Condition.isEqualTo('gold'), vip);
 * branch.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export class Compare extends NonTerminalAction {
  private readonly comparisonValue?: ParameterValue;
  private simpleConditionCount = 0;
  private combinedConditionCount = 0;

  constructor(scope: Construct, id: string, props: CompareProps = {}) {
    super(scope, id, props);
    this.comparisonValue = props.comparisonValue;
  }

  public get actionType(): ActionType {
    return ActionType.COMPARE;
  }

  /**
   * Continue the flow with `action` when `condition` matches the comparison
   * value.
   *
   * @param condition the condition to evaluate
   * @param action the action to run when the condition matches
   */
  public when(condition: Condition, action: Action): void {
    if (condition._isCombined) {
      if (this.simpleConditionCount > 0) {
        throw this.mixedConditions();
      }
      if (this.combinedConditionCount === MAX_COMBINED_CONDITIONS) {
        throw new ValidationError(
          lit`TooManyCombinedConditions`,
          `action ${JSON.stringify(this.identifier)} already has ${MAX_COMBINED_CONDITIONS} combined conditions, ` +
            'the most Amazon Connect accepts',
          this,
        );
      }
      this.combinedConditionCount++;
    } else {
      if (this.combinedConditionCount > 0) {
        throw this.mixedConditions();
      }
      if (condition._hasSubject) {
        throw new ValidationError(
          lit`CompareConditionWithSubject`,
          `a condition passed directly to when() on action ${JSON.stringify(this.identifier)} is tested against ` +
            'comparisonValue and cannot name its own subject; remove the subject, ' +
            'or combine it with Condition.and or Condition.or',
          this,
        );
      }
      this.simpleConditionCount++;
    }
    this.addConditionTransition(condition, action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderTransitions(): object {
    if (!this.hasConditionTransitions) {
      throw new ValidationError(
        lit`CompareWithoutConditions`,
        `action ${JSON.stringify(this.identifier)} has nothing to compare against; ` +
          'call when() on it at least once',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    if (this.combinedConditionCount > 0) {
      if (this.comparisonValue !== undefined) {
        throw new ValidationError(
          lit`CompareCombinedWithComparisonValue`,
          `action ${JSON.stringify(this.identifier)} has combined conditions, which name the values they test; ` +
            'remove comparisonValue, which Amazon Connect rejects alongside them',
          this,
        );
      }
      return {};
    }
    if (this.comparisonValue === undefined) {
      throw new ValidationError(
        lit`CompareWithoutComparisonValue`,
        `action ${JSON.stringify(this.identifier)} has simple conditions but no comparisonValue to test them against; ` +
          'set comparisonValue, or give each condition a subject and combine them with Condition.and or Condition.or',
        this,
      );
    }
    return {
      ComparisonValue: this.comparisonValue.jsonValue,
    };
  }

  private mixedConditions(): ValidationError {
    return new ValidationError(
      lit`CompareMixedConditions`,
      `action ${JSON.stringify(this.identifier)} cannot mix simple and combined conditions; ` +
        'Amazon Connect accepts only one kind on a Compare',
      this,
    );
  }
}
