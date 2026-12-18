import type { Construct } from 'constructs';
import type { DataTableReferenceValue } from '../resource-values';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { DataTableKeyGroups } from './parameters/data-table';

/**
 * Properties for a `ListDataTableValues` action.
 */
export interface ListDataTableValuesProps extends ActionProps {
  /**
   * The data table to read, as an id or ARN, or a reference to one.
   */
  readonly dataTableId: DataTableReferenceValue;

  /**
   * The groups of records to list.
   */
  readonly primaryKeyGroups: DataTableKeyGroups;
}

/**
 * Lists every record in an Amazon Connect Customer data table that matches a set of
 * primary attribute values, and makes them available to the rest of the flow.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const next: connectflows.MessageParticipant;
 *
 * const list = new connectflows.ListDataTableValues(this, 'ListOpenOrders', {
 *   dataTableId: connectflows.DataTableReferenceValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE33333'),
 *   primaryKeyGroups: connectflows.DataTableKeyGroups.of([{
 *     name: 'orders',
 *     primaryValues: { customerId: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerId') },
 *   }]),
 * });
 * list.next(next);
 */
export class ListDataTableValues extends NonTerminalAction {
  private readonly props: ListDataTableValuesProps;

  constructor(scope: Construct, id: string, props: ListDataTableValuesProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.LIST_DATA_TABLE_VALUES;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      DataTableId: this.props.dataTableId.jsonValue,
      PrimaryKeyGroups: this.props.primaryKeyGroups.renderKeyGroups(),
    };
  }
}
