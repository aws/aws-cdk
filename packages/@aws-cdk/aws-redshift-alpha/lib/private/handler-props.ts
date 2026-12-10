import type { Column, TableDistStyle, TableSortStyle } from '../table';

/** A column as the query provider receives it: a literal default in `defaultValue`, an unquoted one in `defaultUnquoted`. */
export interface HandlerColumn extends Omit<Column, 'defaultValue'> {
  readonly defaultValue?: string;
  readonly defaultUnquoted?: string;
}

export interface DatabaseQueryHandlerProps {
  readonly handler: string;
  readonly clusterName: string;
  readonly adminUserArn: string;
  readonly databaseName: string;
}

export interface UserHandlerProps {
  readonly username: string;
  readonly passwordSecretArn: string;
}

export interface TableHandlerProps {
  readonly tableName: {
    readonly prefix: string;
    readonly generateSuffix: string;
  };
  readonly tableColumns: HandlerColumn[];
  readonly distStyle?: TableDistStyle;
  readonly sortStyle: TableSortStyle;
  readonly tableComment?: string;
  readonly useColumnIds: boolean;
  readonly caseSensitiveIdentifier?: string;
}

export interface TablePrivilege {
  readonly tableId: string;
  readonly tableName: string;
  readonly actions: string[];
}

export interface UserTablePrivilegesHandlerProps {
  readonly username: string;
  readonly tablePrivileges: TablePrivilege[];
}
