import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { DurationValue } from '../../duration-value';
import type { ParameterValue } from '../../parameter-value';
import { requireNonEmpty } from '../../private/checks';
import { renderDurationNumber } from '../../private/duration';
import type { AgentValue } from '../../resource-values';

/**
 * A required level of one predefined attribute.
 *
 * Predefined attributes are defined on the instance and given to agents at a
 * level from 1 to 5; a condition asks for the agents who have at least the level
 * it names.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/predefined-attributes.html
 */
export interface PredefinedAttributeProficiency {
  /**
   * The name of the predefined attribute, as it is defined on the instance.
   *
   * At most 64 characters. The attribute has to exist on the instance the flow
   * belongs to, and Amazon Connect Customer only finds out while the contact is running.
   */
  readonly name: string;

  /**
   * The value of the predefined attribute to ask for.
   *
   * At most 64 characters — `English` for a `Language` attribute, say. Pass a
   * `$.Attributes.<name>` reference to take the value from the contact.
   */
  readonly value: string;

  /**
   * The lowest proficiency level that satisfies this condition.
   *
   * From 1 to 5, and not necessarily whole: 2.5 is a valid level to ask for.
   * Agents at or above the level match, so 1 asks for anyone who has the
   * attribute at all.
   */
  readonly level: number;
}

/**
 * What a routing step requires of the agents it will accept.
 *
 * Use the static factory methods to build an expression.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-updateroutingcriteria.html
 */
export class RoutingExpression {
  /**
   * Accept the agents who have at least the given level of one predefined
   * attribute.
   *
   * @param proficiency the attribute and level to require
   */
  public static proficiencyAtLeast(proficiency: PredefinedAttributeProficiency): RoutingExpression {
    return new RoutingExpression({
      AttributeCondition: {
        Name: proficiency.name,
        Value: proficiency.value,
        ProficiencyLevel: proficiency.level,
        ComparisonOperator: 'NumberGreaterOrEqualTo',
      },
    });
  }

  /**
   * Accept only the agents who satisfy every one of `expressions`.
   *
   * Amazon Connect Customer documents the members as attribute conditions, which is what
   * the *Set routing criteria* block builds, but the service accepts any
   * expression here.
   *
   * @param expressions the expressions an agent has to satisfy all of
   */
  public static allOf(expressions: RoutingExpression[]): RoutingExpression {
    return new RoutingExpression({
      AndExpression: expressions.map((e) => e.renderRoutingExpression()),
    });
  }

  /**
   * Accept only the given agents.
   *
   * Use this to send a contact back to the agent who dealt with it last, by
   * naming an attribute the earlier contact stored the agent in.
   *
   * @param agents the agents to accept, each a `.../agent/<id>` ARN, a bare agent id, or a reference resolved per contact
   */
  public static matchingAgents(agents: AgentValue[]): RoutingExpression {
    return new RoutingExpression({
      AttributeCondition: {
        ComparisonOperator: 'Match',
        MatchCriteria: {
          AgentsCriteria: {
            AgentIds: agents.map((a) => a.jsonValue),
          },
        },
      },
    });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this expression to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderRoutingExpression(): object {
    return this.json;
  }
}

/**
 * One step of a contact's routing criteria.
 *
 * Amazon Connect Customer tries the steps in order, moving on to the next one when the
 * current step runs out of time without finding an agent. Once the last step
 * expires the contact is offered to any agent in its queue, so the steps narrow
 * the search rather than restrict it for good.
 */
export interface RoutingStep {
  /**
   * What this step requires of the agents it will accept.
   */
  readonly expression: RoutingExpression;

  /**
   * How long to look for an agent that satisfies this step before moving on to
   * the next one.
   *
   * Whole seconds, and the same for every contact — a reference cannot be used
   * here.
   *
   * Amazon Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   *
   * @default - the step never expires, so no later step is ever reached
   */
  readonly expiry?: DurationValue;
}

/**
 * The routing criteria an `UpdateContactRoutingCriteria` action sets on a
 * contact.
 *
 * Either a list of steps written out here, or a reference to criteria the
 * contact already carries — Amazon Connect Customer accepts one of the two, so use the
 * static factory methods to choose.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-updateroutingcriteria.html
 */
export class RoutingCriteria {
  /**
   * Routing criteria written out as a list of steps.
   *
   * @param steps the steps to try, in order. At least one is required.
   */
  public static fromSteps(steps: RoutingStep[]): RoutingCriteria {
    requireNonEmpty(lit`EmptyRoutingCriteriaSteps`, steps, 'steps');
    return new RoutingCriteria({
      Steps: steps.map((step) => ({
        Expression: step.expression.renderRoutingExpression(),
        ...(step.expiry !== undefined ? { Expiry: { DurationInSeconds: renderDurationNumber(step.expiry, 'seconds', 'expiry') } } : {}),
      })),
    });
  }

  /**
   * Routing criteria taken from a value resolved per contact.
   *
   * The value has to resolve to the flow language form of a whole criteria
   * object, which is what an earlier flow would have stored — this is how
   * criteria are carried from one flow to another, not a way to build them out
   * of parts.
   *
   * @param value the value to read the criteria from, usually a `$.Attributes.<name>` reference
   */
  public static fromValue(value: ParameterValue): RoutingCriteria {
    return new RoutingCriteria(value.jsonValue);
  }

  private readonly json: any;

  private constructor(json: any) {
    this.json = json;
  }

  /**
   * Render these routing criteria to their flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderRoutingCriteria(): any {
    return this.json;
  }
}
