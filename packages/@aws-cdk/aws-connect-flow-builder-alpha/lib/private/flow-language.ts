/**
 * The wire shape of the Amazon Connect Customer flow language.
 *
 * These types describe the JSON that is sent to the service verbatim, so their
 * property names are PascalCase rather than the camelCase used by the public
 * API. They are deliberately NOT exported from the module's public API — the
 * flow language is an implementation detail of the constructs, and keeping it
 * private means it can evolve without a breaking change.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language.html
 */

/**
 * A single condition, e.g. `{ Operator: 'Equals', Operands: ['abc'] }`.
 */
export interface ConditionJson {
  readonly Operator: string;
  readonly Operands: OperandJson[];
}

/**
 * An operand is either a literal value or JSONPath, or a nested condition (for
 * `And` and `Or`). A nested condition is the bare `{ Operator, Operands }`
 * object, with no wrapper.
 */
export type OperandJson = string | ConditionJson;

/**
 * A conditional transition: take `NextAction` when `Condition` matches.
 */
export interface ConditionTransitionJson {
  readonly NextAction: string;
  readonly Condition: ConditionJson;
}

/**
 * An error transition: take `NextAction` when `ErrorType` occurs.
 */
export interface ErrorTransitionJson {
  readonly NextAction: string;
  readonly ErrorType: string;
}

/**
 * The transitions of a non-terminal action. Terminal actions emit `{}`.
 */
export interface TransitionsJson {
  readonly NextAction: string;
  readonly Conditions: ConditionTransitionJson[];
  readonly Errors: ErrorTransitionJson[];
}

/**
 * A single action within a flow.
 */
export interface ActionJson {
  readonly Identifier: string;
  readonly Type: string;
  readonly Transitions: object;
  readonly Parameters: object;
}

/**
 * One branch a flow module exposes to the flow that invokes it.
 */
export interface FlowModuleTransitionJson {
  readonly DisplayName: string;
  readonly ReferenceName: string;
  readonly Description: string;
}

/**
 * The interface a flow module presents to its callers. Required on a flow
 * module document and rejected on a contact flow one.
 */
export interface FlowModuleSettingsJson {
  readonly InputParameters: object[];
  readonly OutputParameters: object[];
  readonly Transitions: FlowModuleTransitionJson[];
}

/**
 * The `Content` document of a flow or flow module.
 */
export interface FlowContentJson {
  readonly Version: string;
  readonly StartAction: string;
  readonly Actions: ActionJson[];
  readonly Settings?: FlowModuleSettingsJson;
}
