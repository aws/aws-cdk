import type { Construct } from 'constructs';
import type { DataTableReferenceValue } from '../resource-values';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { DataTableLockVersion, DataTableUpsertGroups } from './parameters/data-table';

/**
 * Properties for an `UpsertDataTableValues` action.
 */
export interface UpsertDataTableValuesProps extends ActionProps {
  /**
   * The data table to write, as an id or ARN, or a reference to one.
   */
  readonly dataTableId: DataTableReferenceValue;

  /**
   * The version of the table to write to.
   */
  readonly lockVersion: DataTableLockVersion;

  /**
   * The records to create or update.
   */
  readonly records: DataTableUpsertGroups;
}

/**
 * Creates or updates records in an Amazon Connect Customer data table.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const next: connectflows.MessageParticipant;
 *
 * const save = new connectflows.UpsertDataTableValues(this, 'RecordCallReason', {
 *   dataTableId: connectflows.DataTableReferenceValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE33333'),
 *   lockVersion: connectflows.DataTableLockVersion.LATEST,
 *   records: connectflows.DataTableUpsertGroups.of([{
 *     primaryValues: { customerId: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerId') },
 *     attributes: {
 *       lastCallReason: connectflows.DataTableValue.of(connectflows.ParameterValue.fromJsonPath('$.Attributes.reason')),
 *       followUpRequired: connectflows.DataTableValue.DEFAULT,
 *     },
 *   }]),
 * });
 * save.next(next);
 */
export class UpsertDataTableValues extends NonTerminalAction {
  private readonly props: UpsertDataTableValuesProps;

  constructor(scope: Construct, id: string, props: UpsertDataTableValuesProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPSERT_DATA_TABLE_VALUES;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      DataTableId: this.props.dataTableId.jsonValue,
      LockVersion: this.props.lockVersion.value,
      DataTableUpsertAttributes: this.props.records.renderUpsertGroups(),
    };
  }
}
