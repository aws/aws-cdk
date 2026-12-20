import type { ClusterProps } from './types';
import type { Column } from '../../table';

/** The fields of a column these helpers read, so the construct's and the handler's columns both fit. */
type KeyColumn = Pick<Column, 'name' | 'distKey' | 'sortKey'>;

export function makePhysicalId(resourceName: string, clusterProps: ClusterProps, requestId: string): string {
  return `${clusterProps.clusterName}:${clusterProps.databaseName}:${resourceName}:${requestId}`;
}

export function getDistKeyColumn<T extends KeyColumn>(columns: T[]): T | undefined {
  // string comparison is required for custom resource since everything is passed as string
  const distKeyColumns = columns.filter(column => column.distKey === true || (column.distKey as unknown as string) === 'true');

  if (distKeyColumns.length === 0) {
    return undefined;
  } else if (distKeyColumns.length > 1) {
    throw new Error('Multiple dist key columns found');
  }

  return distKeyColumns[0];
}

export function getSortKeyColumns<T extends KeyColumn>(columns: T[]): T[] {
  // string comparison is required for custom resource since everything is passed as string
  return columns.filter(column => column.sortKey === true || (column.sortKey as unknown as string) === 'true');
}

/** Compares sort-key columns by name: an in-place definition change runs no statement, so it keeps the key. */
export function areColumnsEqual(columnsA: KeyColumn[], columnsB: KeyColumn[]): boolean {
  if (columnsA.length !== columnsB.length) {
    return false;
  }
  return columnsA.every(columnA => {
    return columnsB.find(column => column.name === columnA.name);
  });
}
