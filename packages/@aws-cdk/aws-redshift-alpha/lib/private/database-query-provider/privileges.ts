
import type * as AWSLambda from 'aws-lambda';
import type { TablePrivilege, UserTablePrivilegesHandlerProps } from '../handler-props';
import { quoteIdentifier, quoteQualifiedIdentifier } from './escape';
import { executeStatement } from './redshift-data';
import type { ClusterProps } from './types';
import { makePhysicalId } from './util';
import { canonicalTableActions, validateTablePrivileges, validateUsername } from './validate';

export async function handler(props: UserTablePrivilegesHandlerProps & ClusterProps, event: AWSLambda.CloudFormationCustomResourceEvent) {
  const username = props.username;
  const tablePrivileges = canonicalTableActions(props.tablePrivileges);
  const clusterProps = props;

  if (event.RequestType === 'Create') {
    await grantPrivileges(username, tablePrivileges, clusterProps, event.StackId);
    return { PhysicalResourceId: makePhysicalId(username, clusterProps, event.RequestId) };
  } else if (event.RequestType === 'Delete') {
    await revokePrivileges(username, tablePrivileges, clusterProps, event.StackId);
    return;
  } else if (event.RequestType === 'Update') {
    const oldResourceProperties = event.OldResourceProperties as unknown as UserTablePrivilegesHandlerProps & ClusterProps;
    const { replace } = await updatePrivileges(
      username,
      tablePrivileges,
      clusterProps,
      { ...oldResourceProperties, tablePrivileges: canonicalTableActions(oldResourceProperties.tablePrivileges) },
      event.StackId,
    );
    const physicalId = replace ? makePhysicalId(username, clusterProps, event.RequestId) : event.PhysicalResourceId;
    return { PhysicalResourceId: physicalId };
  } else {
    /* eslint-disable-next-line dot-notation */
    throw new Error(`Unrecognized event type: ${event['RequestType']}`);
  }
}

async function revokePrivileges(
  username: string,
  tablePrivileges: TablePrivilege[],
  clusterProps: ClusterProps,
  stackId: string,
) {
  validateTablePrivileges(tablePrivileges);

  // Limited by human input
  // eslint-disable-next-line @cdklabs/promiseall-no-unbounded-parallelism
  await Promise.all(tablePrivileges.map(({ tableName, actions }) => {
    return executeStatement(
      `REVOKE ${actions.join(', ')} ON ${quoteQualifiedIdentifier(normalizedTableName(tableName, stackId))} FROM ${quoteIdentifier(username)}`,
      clusterProps,
    );
  }));
}

async function grantPrivileges(
  username: string,
  tablePrivileges: TablePrivilege[],
  clusterProps: ClusterProps,
  stackId: string,
) {
  // Only grants check the user name, so existing PUBLIC grants stay revocable during teardown.
  validateUsername(username);
  validateTablePrivileges(tablePrivileges);

  // Limited by human input
  // eslint-disable-next-line @cdklabs/promiseall-no-unbounded-parallelism
  await Promise.all(tablePrivileges.map(({ tableName, actions }) => {
    return executeStatement(
      `GRANT ${actions.join(', ')} ON ${quoteQualifiedIdentifier(normalizedTableName(tableName, stackId))} TO ${quoteIdentifier(username)}`,
      clusterProps,
    );
  }));
}

async function updatePrivileges(
  username: string,
  tablePrivileges: TablePrivilege[],
  clusterProps: ClusterProps,
  oldResourceProperties: UserTablePrivilegesHandlerProps & ClusterProps,
  stackId: string,
): Promise<{ replace: boolean }> {
  const oldClusterProps = oldResourceProperties;
  if (clusterProps.clusterName !== oldClusterProps.clusterName || clusterProps.databaseName !== oldClusterProps.databaseName) {
    await grantPrivileges(username, tablePrivileges, clusterProps, stackId);
    return { replace: true };
  }

  const oldUsername = oldResourceProperties.username;
  if (oldUsername !== username) {
    await grantPrivileges(username, tablePrivileges, clusterProps, stackId);
    return { replace: true };
  }

  const oldTablePrivileges = oldResourceProperties.tablePrivileges;
  const tablesToRevoke = oldTablePrivileges.filter(({ tableId, actions }) => (
    tablePrivileges.find(({ tableId: otherTableId, actions: otherActions }) => (
      tableId === otherTableId && actions.some(action => !otherActions.includes(action))
    ))
  ));
  const tablesToGrant = tablePrivileges.filter(({ tableId, tableName, actions }) => {
    const tableAdded = !oldTablePrivileges.find(({ tableId: otherTableId, tableName: otherTableName }) => (
      tableId === otherTableId && tableName === otherTableName
    ));
    const actionsChanged = oldTablePrivileges.some(({ tableId: otherTableId, actions: otherActions }) => (
      tableId === otherTableId && (
        otherActions.some(action => !actions.includes(action)) ||
        actions.some(action => !otherActions.includes(action))
      )
    ));
    return tableAdded || actionsChanged;
  });
  // Validate before the revoke below so a rejected PUBLIC narrowing runs no statements.
  if (tablesToGrant.length > 0) {
    validateUsername(username);
    validateTablePrivileges(tablesToGrant);
  }
  if (tablesToRevoke.length > 0) {
    await revokePrivileges(username, tablesToRevoke, clusterProps, stackId);
  }
  if (tablesToGrant.length > 0) {
    await grantPrivileges(username, tablesToGrant, clusterProps, stackId);
  }

  return { replace: false };
}

/**
 * We need this normalization logic because some of the `TableName` values
 * are physical IDs generated in the {@link makePhysicalId} function.
 * */
const normalizedTableName = (tableName: string, stackId: string): string => {
  const segments = tableName.split(':');
  const suffix = segments.slice(-1);
  if (suffix != null && stackId.endsWith(suffix[0])) {
    return segments.slice(-2)[0] ?? tableName;
  }
  return tableName;
};
