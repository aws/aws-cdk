/**
 * Only this directory is bundled into the Lambda asset, so the enums declared in `table.ts` cannot be
 * imported for their values; the accepted values are spelled out here instead.
 */

import type { TableAndClusterProps } from './types';
import type { HandlerColumn as Column, TablePrivilege } from '../handler-props';
import { TableSortStyle } from './types';

/**
 * A property value the handler will not put into a statement. Thrown before any statement runs, so
 * `updateTable` can tell a refused reverse plan from other errors.
 */
export class RefusedValueError extends Error {
  public readonly name = 'RefusedValueError';
}

/**
 * Redshift folds only ASCII letters in identifiers to lower case, and `public` is a pseudo-role rather than a user.
 *
 * @see https://docs.aws.amazon.com/redshift/latest/dg/r_names.html
 */
export function isPublicGrantee(username: string): boolean {
  return username.replace(/[A-Z]/g, letter => letter.toLowerCase()) === 'public';
}

export function validateUsername(username: string): void {
  if (isPublicGrantee(username)) {
    throw new Error(`user name ${JSON.stringify(username)} is not allowed: PUBLIC names a pseudo-role rather than a user; name an individual user instead`);
  }
}

/**
 * The `TableAction` member names the construct writes, plus the table privileges an escape hatch can set.
 *
 * @see https://docs.aws.amazon.com/redshift/latest/dg/r_GRANT.html
 */
export const TABLE_ACTIONS: readonly string[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'DROP', 'REFERENCES', 'ALL', 'ALTER', 'TRUNCATE', 'ALL PRIVILEGES'];

/**
 * Table actions are SQL keywords too: returns the privileges with each action in its member's spelling, as
 * `canonicalEnumValues` does. Other shapes are kept, so the handler refuses them only where it reads them.
 */
export function canonicalTableActions(tablePrivileges: TablePrivilege[]): TablePrivilege[] {
  return Array.isArray(tablePrivileges)
    ? tablePrivileges.map(privilege => (
      Array.isArray(privilege?.actions)
        ? { ...privilege, actions: privilege.actions.map(action => canonicalMember(action, TABLE_ACTIONS)) }
        : privilege
    ))
    : tablePrivileges;
}

/** GRANT and REVOKE carry at least one privilege, so an empty list is refused too. */
export function validateTableActions(actions: unknown): asserts actions is string[] {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new RefusedValueError(`table privilege actions ${JSON.stringify(actions)} is not supported; expected a non-empty list of table actions`);
  }
  for (const action of actions) {
    validateOneOf(action, TABLE_ACTIONS, 'table action');
  }
}

export function validateTablePrivileges(tablePrivileges: unknown): asserts tablePrivileges is Array<Pick<TablePrivilege, 'actions'>> {
  if (!Array.isArray(tablePrivileges)) {
    throw new RefusedValueError(`table privileges ${JSON.stringify(tablePrivileges)} is not supported; expected a list of table privileges`);
  }
  for (const privilege of tablePrivileges) {
    if (typeof privilege !== 'object' || privilege === null) {
      throw new RefusedValueError(`table privilege ${JSON.stringify(privilege)} is not supported; expected an object with a list of actions`);
    }
    validateTableActions((privilege as { actions?: unknown }).actions);
  }
}

export const DIST_STYLES: readonly string[] = ['AUTO', 'EVEN', 'KEY', 'ALL'];

export const COLUMN_ENCODINGS: readonly string[] = [
  'AUTO', 'RAW', 'AZ64', 'BYTEDICT', 'DELTA', 'DELTA32K', 'LZO',
  'MOSTLY8', 'MOSTLY16', 'MOSTLY32', 'RUNLENGTH', 'TEXT255', 'TEXT32K', 'ZSTD',
];

const SORT_STYLES: readonly string[] = Object.values(TableSortStyle);

/**
 * Returns the properties with each enum value in its member's spelling, since SQL keywords ignore ASCII letter
 * case. Any other value is kept for validation to refuse.
 */
export function canonicalEnumValues(props: TableAndClusterProps): TableAndClusterProps {
  return {
    ...props,
    distStyle: canonicalMember(props.distStyle, DIST_STYLES),
    sortStyle: canonicalMember(props.sortStyle, SORT_STYLES),
    tableColumns: Array.isArray(props.tableColumns)
      ? props.tableColumns.map(column => (
        isUnsetEncoding(column.encoding) ? column : { ...column, encoding: canonicalMember(column.encoding, COLUMN_ENCODINGS) }
      ))
      : props.tableColumns,
  };
}

/** An empty or null encoding is unset, as on update: the column gets no ENCODE clause. */
function isUnsetEncoding(encoding: unknown): boolean {
  return encoding === undefined || encoding === null || encoding === '';
}

function canonicalMember<T>(value: T, members: readonly string[]): T {
  if (typeof value !== 'string') {
    return value;
  }
  const spelling = value.replace(/[a-z]/g, letter => letter.toUpperCase());
  return (members.includes(spelling) ? spelling : value) as T;
}

/**
 * A type name and keyword attributes, with double-quoted names that hold no `"`, backslash or control character.
 * Outside a name no single quote, operator, comment marker, semicolon or line break can appear.
 */
const COLUMN_DEFINITION = /^[A-Za-z](?:[A-Za-z0-9_ .(),]|"[^"\\\x00-\x1f\x7f]+")*$/;

/** A keyword, function or number: no quote, operator, comment marker, semicolon or line break can appear. */
const UNQUOTED_DEFAULT = /^[A-Za-z0-9][A-Za-z0-9_ .(),]*$/;

/** A short hint at the form {@link isColumnDefinition} accepts, shared by the provider's and the `Table` construct's errors. */
export const COLUMN_DEFINITION_FORM = 'use a type name and keyword attributes of ASCII letters, digits, _, spaces, dots, parentheses, commas and double-quoted names, such as varchar(20) NOT NULL; put a default in defaultValue';

/** A short hint at the form {@link isUnquotedDefault} accepts, shared by the provider's and the `Table` construct's errors. */
export const UNQUOTED_DEFAULT_FORM = 'use a keyword, function or number of ASCII letters, digits, _, spaces, dots, parentheses and commas, such as getdate(); put any other default in ColumnDefault.literal(...)';

/**
 * A type name and keyword attributes that stay inside one column. Event properties are untyped JSON, so a
 * value that is not a string is refused.
 */
export function isColumnDefinition(dataType: unknown): boolean {
  return typeof dataType === 'string' && COLUMN_DEFINITION.test(dataType) && staysInOneColumn(dataType);
}

/** An unquoted default that stays inside one column; a non-string is refused, as for a data type. */
export function isUnquotedDefault(value: unknown): boolean {
  return typeof value === 'string' && UNQUOTED_DEFAULT.test(value) && staysInOneColumn(value);
}

/** Text that one of the expressions above accepted, so every `"` in it opens or closes a name. */
function staysInOneColumn(text: string): boolean {
  // Parentheses must balance, and a comma is accepted only inside them.
  // The walk skips each double-quoted name, whose parentheses and commas are part of it.
  let depth = 0;
  let inName = false;
  for (const character of text) {
    if (character === '"') {
      inName = !inName;
    } else if (inName) {
      continue;
    } else if (character === '(') {
      depth++;
    } else if (character === ')' && --depth < 0) {
      return false;
    } else if (character === ',' && depth === 0) {
      return false;
    }
  }
  return depth === 0;
}

export function validateColumns(columns: Column[]): void {
  for (const column of columns) {
    validateColumn(column);
  }
}

/** Checks every value of a column that a statement carries or the deployed state stores. */
export function validateColumn(column: Column): void {
  validateColumnDefinition(column.dataType);
  if (!isUnsetEncoding(column.encoding)) {
    validateColumnEncoding(column.encoding);
  }
  validateString(column.name, 'column name');
  if (column.comment) {
    validateString(column.comment, 'column comment');
  }
  if (column.defaultValue !== undefined && column.defaultUnquoted !== undefined) {
    throw new RefusedValueError(`column ${JSON.stringify(column.name)} sets two defaults; set one defaultValue`);
  }
  if (column.defaultValue !== undefined) {
    validateString(column.defaultValue, 'column default value');
  }
  if (column.defaultUnquoted !== undefined) {
    validateString(column.defaultUnquoted, 'column default value');
    if (!isUnquotedDefault(column.defaultUnquoted)) {
      throw new RefusedValueError(`column default ${JSON.stringify(column.defaultUnquoted)} is not accepted: ${UNQUOTED_DEFAULT_FORM}`);
    }
  }
}

/** Refuses a value that a statement quotes as a name or a literal but that is not a string. */
export function validateString(value: unknown, description: string): asserts value is string {
  if (typeof value !== 'string') {
    throw new RefusedValueError(`${description} ${JSON.stringify(value)} is not supported; expected a string`);
  }
}

export function validateColumnDefinition(dataType: unknown): asserts dataType is string {
  if (!isColumnDefinition(dataType)) {
    throw new RefusedValueError(`column data type ${JSON.stringify(dataType)} is not accepted: ${COLUMN_DEFINITION_FORM}`);
  }
}

export function validateColumnEncoding(encoding: unknown): asserts encoding is string {
  validateOneOf(encoding, COLUMN_ENCODINGS, 'column encoding');
}

export function validateDistStyle(distStyle: unknown): asserts distStyle is string | undefined {
  if (distStyle !== undefined) {
    validateOneOf(distStyle, DIST_STYLES, 'distribution style');
  }
}

export function validateSortStyle(sortStyle: unknown): asserts sortStyle is string | undefined {
  if (sortStyle !== undefined) {
    validateOneOf(sortStyle, SORT_STYLES, 'sort style');
  }
}

function validateOneOf(value: unknown, allowed: readonly string[], description: string): asserts value is string {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new RefusedValueError(`${description} ${JSON.stringify(value)} is not supported; expected one of ${allowed.join(', ')}`);
  }
}
