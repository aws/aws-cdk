
import type * as AWSLambda from 'aws-lambda';
import { quoteIdentifier, quoteLiteral, quoteQualifiedIdentifier } from './escape';
import { executeStatement } from './redshift-data';
import type { ClusterProps, TableAndClusterProps } from './types';
import { TableSortStyle } from './types';
import { areColumnsEqual, getDistKeyColumn, getSortKeyColumns, makePhysicalId } from './util';
import { canonicalEnumValues, RefusedValueError, validateColumn, validateColumnEncoding, validateColumns, validateDistStyle, validateSortStyle, validateString } from './validate';
import type { HandlerColumn as Column } from '../handler-props';

export async function handler(props: TableAndClusterProps, event: AWSLambda.CloudFormationCustomResourceEvent) {
  const tableNamePrefix = props.tableName.prefix;
  const getTableNameSuffix = (generateSuffix: string) => generateSuffix === 'true' ? `${event.StackId.substring(event.StackId.length - 12)}` : '';
  const tableAndClusterProps = canonicalEnumValues(props);
  const tableColumns = tableAndClusterProps.tableColumns;
  let tableName = tableNamePrefix + getTableNameSuffix(props.tableName.generateSuffix);

  if ((event.RequestType === 'Create' || event.RequestType === 'Update') && tableName.split('.').includes('')) {
    throw new Error(`table name ${JSON.stringify(tableName)} must not contain empty components`);
  }

  if (event.RequestType === 'Create') {
    tableName = await createTable(tableNamePrefix, getTableNameSuffix(props.tableName.generateSuffix), tableColumns, tableAndClusterProps);
    return { PhysicalResourceId: makePhysicalId(tableName, tableAndClusterProps, event.StackId.substring(event.StackId.length - 12)) };
  } else if (event.RequestType === 'Delete') {
    await dropTable(
      event.PhysicalResourceId.includes(event.StackId.substring(event.StackId.length - 12)) ? tableName : event.PhysicalResourceId,
      tableAndClusterProps,
    );
    return;
  } else if (event.RequestType === 'Update') {
    const isTableV2 = event.PhysicalResourceId.includes(event.StackId.substring(event.StackId.length - 12));
    const oldTableName = event.OldResourceProperties.tableName.prefix + getTableNameSuffix(event.OldResourceProperties.tableName.generateSuffix);
    // CloudFormation rolls back a failed update by sending the previous properties as the new ones,
    // so reading the setting from both sets makes an update and its rollback compare names alike.
    const caseSensitive = props.caseSensitiveIdentifier === 'true' || event.OldResourceProperties.caseSensitiveIdentifier === 'true';
    // A rejected update ran no statements, so its rollback has nothing to undo.
    if (isTableV2 && isRollbackOfRejectedUpdate(oldTableName, tableName, event.PhysicalResourceId, caseSensitive)) {
      return { PhysicalResourceId: event.PhysicalResourceId };
    }
    tableName = await updateTable(
      isTableV2 ? oldTableName : event.PhysicalResourceId,
      tableNamePrefix,
      getTableNameSuffix(props.tableName.generateSuffix),
      tableColumns,
      tableAndClusterProps,
      canonicalEnumValues(event.OldResourceProperties as unknown as TableAndClusterProps),
      isTableV2,
      caseSensitive,
    );
    return { PhysicalResourceId: event.PhysicalResourceId };
  } else {
    /* eslint-disable-next-line dot-notation */
    throw new Error(`Unrecognized event type: ${event['RequestType']}`);
  }
}

async function createTable(
  tableNamePrefix: string,
  tableNameSuffix: string,
  tableColumns: Column[],
  tableAndClusterProps: TableAndClusterProps,
): Promise<string> {
  // Check the columns, styles and comment before creating the table; `dropTable` checks none of them, so an
  // already-deployed table stays removable.
  validateCreateTable(tableColumns, tableAndClusterProps);

  const tableName = tableNamePrefix + tableNameSuffix;
  const tableColumnsString = tableColumns.map(column => `${columnDefinition(column)}${getEncodingColumnString(column)}`).join();

  let statement = `CREATE TABLE ${quoteQualifiedIdentifier(tableName)} (${tableColumnsString})`;

  if (tableAndClusterProps.distStyle) {
    statement += ` DISTSTYLE ${tableAndClusterProps.distStyle}`;
  }

  const distKeyColumn = getDistKeyColumn(tableColumns);
  if (distKeyColumn) {
    statement += ` DISTKEY(${quoteIdentifier(distKeyColumn.name)})`;
  }

  const sortKeyColumns = getSortKeyColumns(tableColumns);
  if (sortKeyColumns.length > 0) {
    const sortKeyColumnsString = getSortKeyColumnsString(sortKeyColumns);
    statement += ` ${tableAndClusterProps.sortStyle} SORTKEY(${sortKeyColumnsString})`;
  }

  await executeStatement(statement, tableAndClusterProps);

  for (const column of tableColumns) {
    if (column.comment) {
      await executeStatement(`COMMENT ON COLUMN ${quoteQualifiedIdentifier(tableName)}.${quoteIdentifier(column.name)} IS ${quoteLiteral(column.comment)}`, tableAndClusterProps);
    }
  }
  if (tableAndClusterProps.tableComment) {
    await executeStatement(`COMMENT ON TABLE ${quoteQualifiedIdentifier(tableName)} IS ${quoteLiteral(tableAndClusterProps.tableComment)}`, tableAndClusterProps);
  }

  return tableName;
}

function validateCreateTable(tableColumns: Column[], tableAndClusterProps: TableAndClusterProps): void {
  validateColumns(tableColumns);
  validateDistStyle(tableAndClusterProps.distStyle);
  validateSortStyle(tableAndClusterProps.sortStyle);
  if (tableAndClusterProps.tableComment) {
    validateString(tableAndClusterProps.tableComment, 'table comment');
  }
}

async function dropTable(tableName: string, clusterProps: ClusterProps) {
  await executeStatement(`DROP TABLE ${quoteQualifiedIdentifier(tableName)}`, clusterProps);
}

async function updateTable(
  tableName: string,
  tableNamePrefix: string,
  tableNameSuffix: string,
  tableColumns: Column[],
  tableAndClusterProps: TableAndClusterProps,
  oldResourceProperties: TableAndClusterProps,
  isTableV2: boolean,
  caseSensitive: boolean,
): Promise<string> {
  const newTableName = tableNamePrefix + tableNameSuffix;
  const comparableTableName = comparableName(tableName, caseSensitive);
  const comparableNewTableName = comparableName(newTableName, caseSensitive);

  // Redshift RENAME TO keeps the table in its existing schema.
  // Keep the qualifier unchanged so later operations target the renamed table.
  if (isTableV2 && qualifierOf(tableName, caseSensitive) !== qualifierOf(newTableName, caseSensitive)) {
    throw new Error(`changing the table qualifier is not supported: ${JSON.stringify(tableName)} to ${JSON.stringify(newTableName)}; keep the same qualifier when renaming`);
  }

  // Plan first: a refused update fails here, before any statement runs.
  const plan = planUpdate(tableName, { from: oldResourceProperties, to: tableAndClusterProps });
  const renameStatement = isTableV2 && tableNamePrefix !== oldResourceProperties.tableName.prefix && comparableTableName !== comparableNewTableName
    ? `ALTER TABLE ${quoteQualifiedIdentifier(tableName)} RENAME TO ${quoteIdentifier(newTableName.split('.').pop()!)}`
    : undefined;
  // A refused reverse plan can mean the rollback of a refused update, which ran nothing. Undoing that update by
  // dropping a column whose name it keeps would drop the column that holds the data, so that update is refused.
  const reverseRefusal = refusalOf(() => planUpdate(tableName, { from: tableAndClusterProps, to: oldResourceProperties }));
  if (reverseRefusal && plan !== 'create-table') {
    // Folded whatever the case setting, which the update itself may change.
    const keptNames = new Set(tableColumns.map(column => comparableName(String(column.name), false)));
    const droppedKept = droppedColumns(oldResourceProperties.tableColumns, tableColumns, tableAndClusterProps.useColumnIds)
      .find(column => keptNames.has(comparableName(String(column.name), false)));
    if (droppedKept) {
      throw new RefusedValueError(`update refused: it would drop column ${JSON.stringify(droppedKept.name)} while keeping a column of that name. Deploy the corrected column definition first, or skip this table if this is a rollback`);
    }
  }
  if (plan === 'create-table') {
    return createTable(tableNamePrefix, tableNameSuffix, tableColumns, tableAndClusterProps);
  }

  // Limited by human input
  // eslint-disable-next-line @cdklabs/promiseall-no-unbounded-parallelism
  await Promise.all(plan.map(statement => executeStatement(statement, tableAndClusterProps)));

  if (renameStatement) {
    await executeStatement(renameStatement, tableAndClusterProps);
    return newTableName;
  }

  return tableName;
}

function refusalOf(plan: () => unknown): RefusedValueError | undefined {
  try {
    plan();
    return undefined;
  } catch (error) {
    if (error instanceof RefusedValueError) {
      return error;
    }
    throw error;
  }
}

function isSameColumn(oldColumn: Column, column: Column, useColumnIds: boolean): boolean {
  if (useColumnIds && oldColumn.id) {
    return oldColumn.id === column.id;
  }
  return oldColumn.name === column.name;
}

/** The stored columns that an update to `columns` drops. */
function droppedColumns(oldColumns: Column[], columns: Column[], useColumnIds: boolean): Column[] {
  return oldColumns.filter(oldColumn => columns.every(column => !isSameColumn(oldColumn, column, useColumnIds)));
}

/**
 * Validates an update and returns its statements, or 'create-table' when it replaces the table. It runs no
 * statement, so it also checks the reverse of an update.
 */
function planUpdate(
  tableName: string,
  { from: oldResourceProperties, to: tableAndClusterProps }: { from: TableAndClusterProps; to: TableAndClusterProps },
): string[] | 'create-table' {
  const { tableColumns, useColumnIds } = tableAndClusterProps;
  validateDistStyle(tableAndClusterProps.distStyle);
  validateSortStyle(tableAndClusterProps.sortStyle);
  const planCreateTable = () => {
    validateCreateTable(tableColumns, tableAndClusterProps);
    return 'create-table' as const;
  };

  const alterationStatements: string[] = [];

  const oldClusterProps = oldResourceProperties;
  if (tableAndClusterProps.clusterName !== oldClusterProps.clusterName || tableAndClusterProps.databaseName !== oldClusterProps.databaseName) {
    return planCreateTable();
  }

  const oldTableColumns = oldResourceProperties.tableColumns;
  const columnDeletions = droppedColumns(oldTableColumns, tableColumns, useColumnIds);
  if (columnDeletions.length > 0) {
    alterationStatements.push(...columnDeletions.map(column => `ALTER TABLE ${quoteQualifiedIdentifier(tableName)} DROP COLUMN ${quoteIdentifier(column.name)}`));
  }

  const columnAdditions = tableColumns.filter(column => (
    !oldTableColumns.some(oldColumn => isSameColumn(oldColumn, column, useColumnIds))
  )).map(column => {
    validateColumn(column);
    return `ADD ${columnDefinition(column)}`;
  });
  if (columnAdditions.length > 0) {
    alterationStatements.push(...columnAdditions.map(addition => `ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ${addition}`));
  }

  const columnEncoding = tableColumns.filter(column => {
    return oldTableColumns.some(oldColumn => column.name === oldColumn.name && column.encoding !== oldColumn.encoding);
  }).map(column => {
    const encoding = column.encoding || 'AUTO';
    validateColumnEncoding(encoding);
    return `ALTER COLUMN ${quoteIdentifier(column.name)} ENCODE ${encoding}`;
  });
  if (columnEncoding.length > 0) {
    alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ${columnEncoding.join(', ')}`);
  }

  const columnComments = tableColumns.filter(column => {
    return oldTableColumns.some(oldColumn => column.name === oldColumn.name && column.comment !== oldColumn.comment);
  }).map(column => {
    if (column.comment) {
      validateString(column.comment, 'column comment');
    }
    return `COMMENT ON COLUMN ${quoteQualifiedIdentifier(tableName)}.${quoteIdentifier(column.name)} IS ${column.comment ? quoteLiteral(column.comment) : 'NULL'}`;
  });
  if (columnComments.length > 0) {
    alterationStatements.push(...columnComments);
  }

  if (useColumnIds) {
    const columnNameUpdates = tableColumns.reduce((updates, column) => {
      const oldColumn = oldTableColumns.find(oldCol => oldCol.id && oldCol.id === column.id);
      if (oldColumn && oldColumn.name !== column.name) {
        validateString(column.name, 'column name');
        updates[oldColumn.name] = column.name;
      }
      return updates;
    }, {} as Record<string, string>);
    if (Object.keys(columnNameUpdates).length > 0) {
      alterationStatements.push(...Object.entries(columnNameUpdates).map(([oldName, newName]) => (
        `ALTER TABLE ${quoteQualifiedIdentifier(tableName)} RENAME COLUMN ${quoteIdentifier(oldName)} TO ${quoteIdentifier(newName)}`
      )));
    }
  }

  const oldDistStyle = oldResourceProperties.distStyle;
  if ((!oldDistStyle && tableAndClusterProps.distStyle) ||
    (oldDistStyle && !tableAndClusterProps.distStyle)) {
    return planCreateTable();
  } else if (oldDistStyle !== tableAndClusterProps.distStyle) {
    alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER DISTSTYLE ${tableAndClusterProps.distStyle}`);
  }

  const oldDistKey = getDistKeyColumn(oldTableColumns)?.name;
  const newDistKey = getDistKeyColumn(tableColumns)?.name;
  if (!oldDistKey && newDistKey) {
    // Table has no existing distribution key, add a new one
    alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER DISTSTYLE KEY DISTKEY ${quoteIdentifier(newDistKey)}`);
  } else if (oldDistKey && !newDistKey) {
    // Table has a distribution key, remove and set to AUTO
    alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER DISTSTYLE AUTO`);
  } else if (oldDistKey !== newDistKey) {
    // Table has an existing distribution key, change it
    // (both keys are defined here; the undefined cases are handled by the branches above)
    alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER DISTKEY ${quoteIdentifier(newDistKey!)}`);
  }

  const oldSortKeyColumns = getSortKeyColumns(oldTableColumns);
  const newSortKeyColumns = getSortKeyColumns(tableColumns);
  const oldSortStyle = oldResourceProperties.sortStyle;
  const newSortStyle = tableAndClusterProps.sortStyle;
  if ((oldSortStyle === newSortStyle && !areColumnsEqual(oldSortKeyColumns, newSortKeyColumns))
    || (oldSortStyle !== newSortStyle)) {
    switch (newSortStyle) {
      case TableSortStyle.INTERLEAVED:
        // INTERLEAVED sort key addition requires replacement.
        // https://docs.aws.amazon.com/redshift/latest/dg/r_ALTER_TABLE.html
        return planCreateTable();

      case TableSortStyle.COMPOUND: {
        const sortKeyColumnsString = getSortKeyColumnsString(newSortKeyColumns);
        alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER ${newSortStyle} SORTKEY(${sortKeyColumnsString})`);
        break;
      }

      case TableSortStyle.AUTO: {
        alterationStatements.push(`ALTER TABLE ${quoteQualifiedIdentifier(tableName)} ALTER SORTKEY ${newSortStyle}`);
        break;
      }
    }
  }

  const oldComment = oldResourceProperties.tableComment;
  const newComment = tableAndClusterProps.tableComment;
  if (oldComment !== newComment) {
    if (newComment) {
      validateString(newComment, 'table comment');
    }
    alterationStatements.push(`COMMENT ON TABLE ${quoteQualifiedIdentifier(tableName)} IS ${newComment ? quoteLiteral(newComment) : 'NULL'}`);
  }

  return alterationStatements;
}

// Redshift folds ASCII letters in identifiers to lowercase, and keeps the case of quoted ones only
// when enable_case_sensitive_identifier is on.
function comparableName(name: string, caseSensitive: boolean): string {
  return name.split('.').map(component => (
    caseSensitive && quoteIdentifier(component) !== component ? component : component.replace(/[A-Z]/g, letter => letter.toLowerCase())
  )).join('.');
}

function qualifierOf(name: string, caseSensitive: boolean): string {
  const comparable = comparableName(name, caseSensitive);
  return comparable.slice(0, comparable.lastIndexOf('.') + 1);
}

function isRollbackOfRejectedUpdate(oldTableName: string, newTableName: string, physicalResourceId: string, caseSensitive: boolean): boolean {
  // cluster:database:name:stack physical IDs (isTableV2) keep the created name, and updateTable keeps its qualifier.
  // Tables renamed across a qualifier by earlier releases are indistinguishable here and are treated as rolled back.
  // The created name cannot be read back when it, or a cluster or database name, contains ":".
  const createdName = physicalResourceId.split(':').slice(2, -1).join(':');
  if (createdName.includes(':')) {
    return false;
  }
  const createdQualifier = qualifierOf(createdName, caseSensitive);
  const oldWasRejected = oldTableName.split('.').includes('') || qualifierOf(oldTableName, caseSensitive) !== createdQualifier;
  return oldWasRejected && !createdName.split('.').includes('') && qualifierOf(newTableName, caseSensitive) === createdQualifier;
}

function getSortKeyColumnsString(sortKeyColumns: Column[]) {
  return sortKeyColumns.map(column => quoteIdentifier(column.name)).join();
}

/** The column's name, data type and default, for CREATE TABLE and ALTER TABLE ... ADD; validateColumn ran first. */
function columnDefinition(column: Column): string {
  const defaultClause = column.defaultUnquoted !== undefined ? ` DEFAULT ${column.defaultUnquoted}`
    : column.defaultValue !== undefined ? ` DEFAULT ${quoteLiteral(column.defaultValue)}` : '';
  return `${quoteIdentifier(column.name)} ${column.dataType}${defaultClause}`;
}

function getEncodingColumnString(column: Column): string {
  if (column.encoding) {
    return ` ENCODE ${column.encoding}`;
  }
  return '';
}
