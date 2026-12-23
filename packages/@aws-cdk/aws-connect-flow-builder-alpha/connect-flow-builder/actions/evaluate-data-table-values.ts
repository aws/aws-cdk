import type { Construct } from 'constructs';
import type { DataTableReferenceValue } from '../resource-values';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { DataTableQuery } from './parameters/data-table';

/**
 * Properties for an `EvaluateDataTableValues` action.
 */
export interface EvaluateDataTableValuesProps extends ActionProps {
  /**
   * The data table to read, as an id or ARN, or a reference to one.
   */
  readonly dataTableId: DataTableReferenceValue;

  /**
   * The lookups to run, from 1 to 10.
   *
   * Every query must name the same primary attributes in its `primaryValues`.
   */
  readonly queries: DataTableQuery[];
}

/**
 * Looks up records in an Amazon Connect Customer data table by their primary attribute
 * values, and makes the requested attributes available to the rest of the flow.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const route: connectflows.UpdateContactTargetQueue;
 *
 * const lookup = new connectflows.EvaluateDataTableValues(this, 'LookUpCaller', {
 *   dataTableId: connectflows.DataTableReferenceValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE33333'),
 *   queries: [{
 *     name: 'caller',
 *     attributes: ['tier', 'preferredLanguage'],
 *     primaryValues: {
 *       phoneNumber: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
 *     },
 *   }],
 * });
 * lookup.next(route);
 */
export class EvaluateDataTableValues extends NonTerminalAction {
  private readonly props: EvaluateDataTableValuesProps;

  constructor(scope: Construct, id: string, props: EvaluateDataTableValuesProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.EVALUATE_DATA_TABLE_VALUES;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      DataTableId: this.props.dataTableId.jsonValue,
      Queries: this.props.queries.map((query) => ({
        QueryName: query.name,
        Attributes: query.attributes,
        PrimaryValues: Object.entries(query.primaryValues).map(([name, value]) => ({
          AttributeName: name,
          Value: value.jsonValue,
        })),
      })),
    };
  }
}
