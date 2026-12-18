import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  DataTableKeyGroups,
  DataTableLockVersion,
  DataTableReferenceValue,
  DataTableUpsertGroups,
  DataTableValue,
  DisconnectParticipant,
  EvaluateDataTableValues,
  FlowContent,
  ListDataTableValues,
  ParameterValue,
  UpsertDataTableValues,
} from '../../connect-flow-builder';

const TABLE_ID = 'a1b2c3d4-5678-90ab-cdef-EXAMPLE33333';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
  return content.Actions[0];
}

describe('EvaluateDataTableValues', () => {
  test('renders each query with its primary values as a list', () => {
    const lookup = new EvaluateDataTableValues(stack, 'Lookup', {
      identifier: 'Lookup',
      dataTableId: DataTableReferenceValue.fromString(TABLE_ID),
      queries: [{
        name: 'caller',
        attributes: ['tier', 'language'],
        primaryValues: { phoneNumber: ParameterValue.fromJsonPath('$.CustomerEndpoint.Address') },
      }],
    });
    lookup.next(end);

    expect(renderAction(lookup)).toEqual({
      Identifier: 'Lookup',
      Type: 'EvaluateDataTableValues',
      Parameters: {
        DataTableId: TABLE_ID,
        Queries: [{
          QueryName: 'caller',
          Attributes: ['tier', 'language'],
          PrimaryValues: [{ AttributeName: 'phoneNumber', Value: '$.CustomerEndpoint.Address' }],
        }],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });
});

describe('ListDataTableValues', () => {
  test('renders a fixed list of key groups', () => {
    const list = new ListDataTableValues(stack, 'List', {
      dataTableId: DataTableReferenceValue.fromString(TABLE_ID),
      primaryKeyGroups: DataTableKeyGroups.of([{
        name: 'orders',
        primaryValues: { customerId: ParameterValue.fromJsonPath('$.Attributes.customerId') },
      }]),
    });
    list.next(end);

    expect(renderAction(list).Parameters).toEqual({
      DataTableId: TABLE_ID,
      PrimaryKeyGroups: [{
        PrimaryKeyGroupName: 'orders',
        PrimaryValues: [{ Name: 'customerId', Value: '$.Attributes.customerId' }],
      }],
    });
  });

  test('renders key groups read at contact time as a string', () => {
    const list = new ListDataTableValues(stack, 'List', {
      dataTableId: DataTableReferenceValue.fromString(TABLE_ID),
      primaryKeyGroups: DataTableKeyGroups.fromValue(ParameterValue.fromJsonPath('$.Attributes.groups')),
    });
    list.next(end);

    expect(renderAction(list).Parameters.PrimaryKeyGroups).toEqual('$.Attributes.groups');
  });
});

describe('UpsertDataTableValues', () => {
  test('renders values, default values and the latest lock version', () => {
    const save = new UpsertDataTableValues(stack, 'Save', {
      dataTableId: DataTableReferenceValue.fromString(TABLE_ID),
      lockVersion: DataTableLockVersion.LATEST,
      records: DataTableUpsertGroups.of([{
        name: 'record',
        primaryValues: { customerId: ParameterValue.fromJsonPath('$.Attributes.customerId') },
        attributes: {
          reason: DataTableValue.of(ParameterValue.fromString('billing')),
          followUp: DataTableValue.DEFAULT,
        },
      }]),
    });
    save.next(end);

    expect(renderAction(save).Parameters).toEqual({
      DataTableId: TABLE_ID,
      LockVersion: 'LATEST',
      DataTableUpsertAttributes: [{
        PrimaryKeyGroupName: 'record',
        PrimaryValues: [{ Name: 'customerId', Value: '$.Attributes.customerId' }],
        Attributes: [
          { Name: 'reason', Value: 'billing' },
          { Name: 'followUp', UseDefaultValue: true },
        ],
      }],
    });
  });

  test('renders a pinned lock version and records read at contact time', () => {
    const save = new UpsertDataTableValues(stack, 'Save', {
      dataTableId: DataTableReferenceValue.fromString(TABLE_ID),
      lockVersion: DataTableLockVersion.of(ParameterValue.fromJsonPath('$.Attributes.lockVersion')),
      records: DataTableUpsertGroups.fromValue(ParameterValue.fromJsonPath('$.Attributes.records')),
    });
    save.next(end);

    expect(renderAction(save).Parameters).toEqual({
      DataTableId: TABLE_ID,
      LockVersion: '$.Attributes.lockVersion',
      DataTableUpsertAttributes: '$.Attributes.records',
    });
  });
});
