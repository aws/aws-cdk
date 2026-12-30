import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { ParameterValue } from '../../parameter-value';
import type { ConditionJson, OperandJson } from '../../private/flow-language';

/**
 * The operator of a flow language condition.
 *
 * The enum member values are verbatim the strings emitted in the flow
 * language JSON.
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/rules-language-concepts.html
 */
enum ConditionOperator {
  /** The compared value equals the operand. */
  EQUALS = 'Equals',
  /** The compared value starts with the operand. */
  TEXT_STARTS_WITH = 'TextStartsWith',
  /** The compared value ends with the operand. */
  TEXT_ENDS_WITH = 'TextEndsWith',
  /** The compared value contains the operand. */
  TEXT_CONTAINS = 'TextContains',
  /** The compared value is numerically greater than the operand. */
  NUMBER_GREATER_THAN = 'NumberGreaterThan',
  /** The compared value is numerically greater than or equal to the operand. */
  NUMBER_GREATER_OR_EQUAL_TO = 'NumberGreaterOrEqualTo',
  /** The compared value is numerically less than the operand. */
  NUMBER_LESS_THAN = 'NumberLessThan',
  /** The compared value is numerically less than or equal to the operand. */
  NUMBER_LESS_OR_EQUAL_TO = 'NumberLessOrEqualTo',
  /** At least one of the nested conditions matches. */
  OR = 'Or',
  /** All of the nested conditions match. */
  AND = 'And',
  /** The tested value is set. */
  EXISTS = 'Exists',
  /** The tested value is a map that has the given key. */
  KEY_EXISTS = 'KeyExists',
}

/** The fewest conditions `Condition.and` and `Condition.or` accept. */
const MIN_COMBINED_CONDITIONS = 2;
/** The most conditions `Condition.and` and `Condition.or` accept. */
const MAX_COMBINED_CONDITIONS = 10;

/**
 * A condition evaluated by a branching action, such as `Compare`.
 *
 * Use the static factory methods to build a condition. A simple condition such
 * as `Condition.isEqualTo('gold')` tests the value the action supplies. To test
 * several values at once, give each condition the value it tests and combine
 * them with `Condition.and` or `Condition.or`.
 */
export class Condition {
  /**
   * Matches when the tested value equals `value`.
   *
   * @param value the value to compare against
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static isEqualTo(value: string, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.EQUALS, value, subject);
  }

  /**
   * Matches when the tested value starts with `value`.
   *
   * @param value the prefix to look for
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static textStartsWith(value: string, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.TEXT_STARTS_WITH, value, subject);
  }

  /**
   * Matches when the tested value ends with `value`.
   *
   * @param value the suffix to look for
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static textEndsWith(value: string, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.TEXT_ENDS_WITH, value, subject);
  }

  /**
   * Matches when the tested value contains `value`.
   *
   * @param value the substring to look for
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static textContains(value: string, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.TEXT_CONTAINS, value, subject);
  }

  /**
   * Matches when the tested value is numerically greater than `value`.
   *
   * @param value the value to compare against
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static numberGreaterThan(value: number, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.NUMBER_GREATER_THAN, `${value}`, subject);
  }

  /**
   * Matches when the tested value is numerically greater than or equal to `value`.
   *
   * @param value the value to compare against
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static numberGreaterOrEqualTo(value: number, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.NUMBER_GREATER_OR_EQUAL_TO, `${value}`, subject);
  }

  /**
   * Matches when the tested value is numerically less than `value`.
   *
   * @param value the value to compare against
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static numberLessThan(value: number, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.NUMBER_LESS_THAN, `${value}`, subject);
  }

  /**
   * Matches when the tested value is numerically less than or equal to `value`.
   *
   * @param value the value to compare against
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.tier')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static numberLessOrEqualTo(value: number, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.NUMBER_LESS_OR_EQUAL_TO, `${value}`, subject);
  }

  /**
   * Matches when the tested value is set.
   *
   * Amazon Connect Customer supports this only on instances where enhanced compare
   * conditions are enabled.
   *
   * @param subject the value to test. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.loyaltyId')`. Omit it otherwise: the
   * action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static exists(subject?: ParameterValue): Condition {
    checkSubject(subject);
    return new Condition(ConditionOperator.EXISTS, subject === undefined ? [] : [subject.jsonValue], false, subject !== undefined);
  }

  /**
   * Matches when the tested value is a map that has `key`, for example a contact
   * attribute holding a JSON object.
   *
   * Amazon Connect Customer supports this only on instances where enhanced compare
   * conditions are enabled.
   *
   * @param key the key to look for
   * @param subject the map to look in. Required when this condition is combined
   * with `Condition.and` or `Condition.or`, and must be a JSONPath reference such
   * as `ParameterValue.fromJsonPath('$.Attributes.preferences')`. Omit it otherwise:
   * the action supplies the value, for example `Compare`'s `comparisonValue`.
   * @default - the value supplied by the action
   */
  public static keyExists(key: string, subject?: ParameterValue): Condition {
    return Condition.leaf(ConditionOperator.KEY_EXISTS, key, subject);
  }

  /**
   * Matches when every one of `conditions` matches.
   *
   * Each condition must name the value it tests with its `subject`. Amazon
   * Connect accepts between 2 and 10 conditions, and supports this only on
   * instances where enhanced compare conditions are enabled.
   *
   * @param conditions the conditions to combine
   */
  public static and(...conditions: Condition[]): Condition {
    return Condition.combine(ConditionOperator.AND, conditions);
  }

  /**
   * Matches when at least one of `conditions` matches.
   *
   * Each condition must name the value it tests with its `subject`. Amazon
   * Connect accepts between 2 and 10 conditions, and supports this only on
   * instances where enhanced compare conditions are enabled.
   *
   * @param conditions the conditions to combine
   */
  public static or(...conditions: Condition[]): Condition {
    return Condition.combine(ConditionOperator.OR, conditions);
  }

  private static leaf(operator: ConditionOperator, value: string, subject?: ParameterValue): Condition {
    checkSubject(subject);
    const operands = subject === undefined ? [value] : [subject.jsonValue, value];
    return new Condition(operator, operands, false, subject !== undefined);
  }

  private static combine(operator: ConditionOperator, conditions: Condition[]): Condition {
    if (conditions.length < MIN_COMBINED_CONDITIONS || conditions.length > MAX_COMBINED_CONDITIONS) {
      throw new UnscopedValidationError(
        lit`CombinedConditionCount`,
        `${operator} combines between ${MIN_COMBINED_CONDITIONS} and ${MAX_COMBINED_CONDITIONS} conditions, ` +
          `got ${conditions.length}`,
      );
    }
    for (const condition of conditions) {
      if (condition._isCombined) {
        throw new UnscopedValidationError(
          lit`NestedCombinedCondition`,
          `${operator} cannot contain another combined condition; list the conditions directly instead`,
        );
      }
      if (!condition._hasSubject) {
        throw new UnscopedValidationError(
          lit`CombinedConditionWithoutSubject`,
          `every condition combined with ${operator} must name the value it tests; ` +
            "pass a subject, for example Condition.isEqualTo('gold', ParameterValue.fromJsonPath('$.Attributes.tier'))",
        );
      }
    }
    return new Condition(operator, conditions.map(c => c.renderCondition() as ConditionJson), true, false);
  }

  /**
   * Whether this condition combines others with `and` or `or`.
   *
   * @internal
   */
  public readonly _isCombined: boolean;

  /**
   * Whether this condition names the value it tests.
   *
   * @internal
   */
  public readonly _hasSubject: boolean;

  private constructor(
    private readonly operator: ConditionOperator,
    private readonly operands: OperandJson[],
    isCombined: boolean,
    hasSubject: boolean,
  ) {
    this._isCombined = isCombined;
    this._hasSubject = hasSubject;
  }

  /**
   * Render this condition to its flow language form.
   *
   * Called by the action that owns the condition; there is no need to call it
   * directly.
   */
  public renderCondition(): object {
    return {
      Operator: this.operator,
      Operands: this.operands,
    } satisfies ConditionJson;
  }
}

/**
 * Fail if a condition's subject isn't a JSONPath reference.
 */
function checkSubject(subject?: ParameterValue): void {
  if (subject !== undefined && !subject.jsonValue.startsWith('$.')) {
    throw new UnscopedValidationError(
      lit`ConditionSubjectNotJsonPath`,
      `a condition's subject must be a JSONPath reference, got ${JSON.stringify(subject.jsonValue)}; ` +
        'build it with ParameterValue.fromJsonPath',
    );
  }
}
