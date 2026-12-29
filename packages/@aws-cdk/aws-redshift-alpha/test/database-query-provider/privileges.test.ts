
import type * as AWSLambda from 'aws-lambda';

const username = 'username';
const tableName = 'tableName';
const tableId = 'tableId';
const actions = ['INSERT', 'SELECT'];
const tablePrivileges = [{ tableId, tableName, actions }];
const clusterName = 'clusterName';
const adminUserArn = 'adminUserArn';
const databaseName = 'databaseName';
const physicalResourceId = 'PhysicalResourceId';
const resourceProperties = {
  username,
  tablePrivileges,
  clusterName,
  adminUserArn,
  databaseName,
  ServiceToken: '',
};
const requestId = 'requestId';
const genericEvent: AWSLambda.CloudFormationCustomResourceEventCommon = {
  ResourceProperties: resourceProperties,
  ServiceToken: '',
  ResponseURL: '',
  StackId: '',
  RequestId: requestId,
  LogicalResourceId: '',
  ResourceType: '',
};

const mockExecuteStatement = jest.fn(async () => ({ Id: 'statementId' }));
jest.mock('@aws-sdk/client-redshift-data', () => {
  return {
    RedshiftData: class {
      executeStatement = mockExecuteStatement;
      describeStatement = jest.fn(async () => ({ Status: 'FINISHED' }));
    },
  };
});

import { handler as managePrivileges } from '../../lib/private/database-query-provider/privileges';
import { makePhysicalId } from '../../lib/private/database-query-provider/util';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('create', () => {
  const baseEvent: AWSLambda.CloudFormationCustomResourceCreateEvent = {
    RequestType: 'Create',
    ...genericEvent,
  };

  test('serializes properties in statement and creates physical resource ID', async () => {
    const event = baseEvent;

    await expect(managePrivileges(resourceProperties, event)).resolves.toEqual({
      PhysicalResourceId: 'clusterName:databaseName:username:requestId',
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT INSERT, SELECT ON ${tableName} TO ${username}`,
    }));
  });

  test('serializes properties in statement when tableName in physical resource ID', async () => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{
        tableId,
        tableName: `${makePhysicalId(tableName, resourceProperties, requestId)}`,
        actions,
      }],
    };

    const event = {
      ...baseEvent,
      ResourceProperties: properties,
      StackId: 'xxxxx:' + requestId,
    };

    await expect(managePrivileges(properties, event)).resolves.toEqual({
      PhysicalResourceId: 'clusterName:databaseName:username:requestId',
    });

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT INSERT, SELECT ON ${tableName} TO ${username}`,
    }));
  });
});

describe('delete', () => {
  const baseEvent: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
    RequestType: 'Delete',
    PhysicalResourceId: physicalResourceId,
    ...genericEvent,
  };

  test('executes statement', async () => {
    const event = baseEvent;

    await managePrivileges(resourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${tableName} FROM ${username}`,
    }));
  });

  test('serializes properties in statement when tableName in physical resource ID', async () => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{
        tableId,
        tableName: `${makePhysicalId(tableName, resourceProperties, requestId)}`,
        actions,
      }],
    };

    const event = {
      ...baseEvent,
      ResourceProperties: properties,
      StackId: 'xxxxx:' + requestId,
    };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${tableName} FROM ${username}`,
    }));
  });
});

describe('update', () => {
  const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
    RequestType: 'Update',
    OldResourceProperties: resourceProperties,
    PhysicalResourceId: physicalResourceId,
    ...genericEvent,
  };

  test('replaces if cluster name changes', async () => {
    const newClusterName = 'newClusterName';
    const newResourceProperties = {
      ...resourceProperties,
      clusterName: newClusterName,
    };

    await expect(managePrivileges(newResourceProperties, event)).resolves.not.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      ClusterIdentifier: newClusterName,
      Sql: expect.stringMatching(/GRANT/),
    }));
  });

  test('does not replace if admin user ARN changes', async () => {
    const newAdminUserArn = 'newAdminUserArn';
    const newResourceProperties = {
      ...resourceProperties,
      adminUserArn: newAdminUserArn,
    };

    await expect(managePrivileges(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('replaces if database name changes', async () => {
    const newDatabaseName = 'newDatabaseName';
    const newResourceProperties = {
      ...resourceProperties,
      databaseName: newDatabaseName,
    };

    await expect(managePrivileges(newResourceProperties, event)).resolves.not.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Database: newDatabaseName,
      Sql: expect.stringMatching(/GRANT/),
    }));
  });

  test('replaces if user name changes', async () => {
    const newUsername = 'newUsername';
    const newResourceProperties = {
      ...resourceProperties,
      username: newUsername,
    };

    await expect(managePrivileges(newResourceProperties, event)).resolves.not.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`GRANT .* TO ${newUsername}`)),
    }));
  });

  test('does not replace when table name is changed', async () => {
    const newTableName = 'newTableName';
    const newTablePrivileges = [{ tableId, tableName: newTableName, actions }];
    const newResourceProperties = {
      ...resourceProperties,
      tablePrivileges: newTablePrivileges,
    };

    // Checking if the table resource has not been recreated
    await expect(managePrivileges(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    // Upon a table name change, Redshift maintains the same table priviliges as before.
    // The name of the table has changed, a new table has not been created.
    // Therefore 'REVOKE' statements should not be used.
    expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${newTableName} FROM ${username}`,
    }));
    // Likewise, here the table name has changed, so the current priviliges will still be intact.
    expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`.+ ON ${tableName} TO ${username}`)),
    }));
  });

  test('does not replace when table actions are changed', async () => {
    const newTablePrivileges = [{ tableId, tableName, actions: ['DROP'] }];
    const newResourceProperties = {
      ...resourceProperties,
      tablePrivileges: newTablePrivileges,
    };

    // Checking if the table resource has not been recreated
    await expect(managePrivileges(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    // Old actions are REVOKED, as they are not included in the list
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${tableName} FROM ${username}`,
    }));
    // New actions are GRANTED, as they are included in the list
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT DROP ON ${tableName} TO ${username}`,
    }));
  });

  test('does not replace when table id is changed', async () => {
    const newTableId = 'newTableId';
    const newTablePrivileges = [{ tableId: newTableId, tableName, actions }];
    const newResourceProperties = {
      ...resourceProperties,
      tablePrivileges: newTablePrivileges,
    };

    // Checking if the table resource has not been recreated, we are not changing on table id either.
    // Due to the construct only needing to be changed on a new user, not a new table
    await expect(managePrivileges(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    // Upon removal of the old table, the priviliges will also be revoked automatically,
    // as the table no longer exists.
    // Calling REVOKE statments on a non-existing table will throw errors by Redshift
    expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`REVOKE .+ ON ${tableName} FROM ${username}`)),
    }));
    // Adds the permissions onto the newly created table
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`GRANT .+ ON ${tableName} TO ${username}`)),
    }));
  });

  test('does not replace when table id is appended', async () => {
    const newTablePrivileges = [{ tableId: 'newTableId', tableName, actions }];
    const newResourceProperties = {
      ...resourceProperties,
      tablePrivileges: newTablePrivileges,
    };

    const newEvent = {
      ...event,
      OldResourceProperties: {
        ...event.OldResourceProperties,
        tablePrivileges: [{ tableName, actions }],
      },
    };

    // Checking if the table resource has not been recreated
    await expect(managePrivileges(newResourceProperties, newEvent)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    // Upon initial deployment from non table id usage to table id usage,
    // permissions would not need to be granted/revoked, as the table should already exist
    expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`.+ ON ${tableName} FROM ${username}`)),
    }));
  });

  test('serializes properties in grant statement when tableName in physical resource ID', async () => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{
        tableId,
        tableName: `${makePhysicalId(tableName, resourceProperties, requestId)}`,
        actions,
      }],
    };

    const newEvent = {
      ...event,
      ResourceProperties: properties,
      StackId: 'xxxxx:' + requestId,
    };

    await managePrivileges(properties, newEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT INSERT, SELECT ON ${tableName} TO ${username}`,
    }));
  });

  test('serializes properties in drop statement when tableName in physical resource ID', async () => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{
        tableId,
        tableName: `${makePhysicalId(tableName, resourceProperties, requestId)}`,
        actions: ['DROP'],
      }],
    };

    const newEvent = {
      ...event,
      ResourceProperties: properties,
      StackId: 'xxxxx:' + requestId,
    };

    await managePrivileges(properties, newEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${tableName} FROM ${username}`,
    }));
  });
});

describe('PUBLIC grantee', () => {
  const publicSpellings = ['PUBLIC', 'public', 'Public'];

  test.each(publicSpellings)('fails when the grantee is %j on create, before any statement runs', async (username_) => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };

    await expect(managePrivileges({ ...resourceProperties, username: username_ }, event)).rejects.toThrow(/pseudo-role/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each(publicSpellings)('revokes from %j on delete rather than refusing', async (username_) => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, username: username_ }, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE INSERT, SELECT ON ${tableName} FROM ${username_}`,
    }));
  });

  test('fails when the grantee is PUBLIC on update, before any statement runs', async () => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: resourceProperties,
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };

    await expect(managePrivileges({ ...resourceProperties, username: 'PUBLIC' }, event)).rejects.toThrow(/pseudo-role/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('fails when the grantee is PUBLIC for a table newly added by an update', async () => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: { ...resourceProperties, username: 'PUBLIC' },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      username: 'PUBLIC',
      tablePrivileges: [
        { tableId, tableName, actions: ['INSERT', 'SELECT'] },
        { tableId: 'addedTableId', tableName: 'addedTableName', actions: ['SELECT'] },
      ],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/pseudo-role/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('still accepts a user name that merely contains "public"', async () => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, username: 'public_reader' }, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT INSERT, SELECT ON ${tableName} TO public_reader`,
    }));
  });

  const paddedGrantees: Array<[string, string]> = [
    [' PUBLIC ', '" PUBLIC "'],
    ['\tpublic\n', '"\tpublic\n"'],
  ];

  test.each(paddedGrantees)('emits %j as a quoted identifier rather than the pseudo-role', async (username_, grantee) => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, username: username_ }, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT INSERT, SELECT ON ${tableName} TO ${grantee}`,
    }));
  });
});

describe('table actions', () => {
  const createEvent: AWSLambda.CloudFormationCustomResourceCreateEvent = {
    RequestType: 'Create',
    ...genericEvent,
  };

  // An action must be a single Redshift table privilege keyword; none of these is.
  const rejectedActions = [
    'SELECTS',
    'SELECT, INSERT',
    'USAGE',
    'ALL  PRIVILEGES',
    'CREATE',
    'ſelect',
    'ınsert',
    '',
  ];

  // A valid entry goes first so `not.toHaveBeenCalled()` can fail: with one entry the throw precedes that
  // entry's own statement regardless.
  test.each(rejectedActions)('fails for %j as an action, before any statement runs', async (action) => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [
        { tableId, tableName, actions: ['SELECT'] },
        { tableId: 'otherTableId', tableName: 'otherTableName', actions: [action] },
      ],
    };

    await expect(managePrivileges(properties, createEvent)).rejects.toThrow(/table action/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // SQL keywords ignore letter case, so the spelling names the privilege. validate.test.ts pins the allowlist,
  // so one spelling of a `TableAction` member and of each privilege outside the enum covers the rest.
  test.each([
    ['select', 'SELECT'],
    ['alter', 'ALTER'],
    ['Truncate', 'TRUNCATE'],
    ['all privileges', 'ALL PRIVILEGES'],
  ])('accepts %j as %s', async (spelling, action) => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{ tableId, tableName, actions: [spelling] }],
    };

    await managePrivileges(properties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT ${action} ON ${tableName} TO ${username}`,
    }));
  });

  test.each<[string, string[], string[], string[]]>([
    ['a letter-case change', ['SELECT', 'INSERT'], ['select', 'Insert'], []],
    ['a letter-case correction of legacy spellings', ['select', 'insert'], ['SELECT', 'INSERT'], []],
    ['an action added in another letter case', ['SELECT'], ['SELECT', 'insert'], [`GRANT SELECT, INSERT ON ${tableName} TO ${username}`]],
    ['an action removed from legacy spellings', ['select', 'insert'], ['SELECT'], [
      `REVOKE SELECT, INSERT ON ${tableName} FROM ${username}`,
      `GRANT SELECT ON ${tableName} TO ${username}`,
    ]],
    ['a widened set', ['SELECT'], ['SELECT', 'INSERT'], [`GRANT SELECT, INSERT ON ${tableName} TO ${username}`]],
    ['a reordered set', ['SELECT', 'INSERT'], ['INSERT', 'SELECT'], []],
    ['the removal of a privilege outside the enum', ['SELECT', 'TRUNCATE'], ['SELECT'], [
      `REVOKE SELECT, TRUNCATE ON ${tableName} FROM ${username}`,
      `GRANT SELECT ON ${tableName} TO ${username}`,
    ]],
    ['the rollback of that removal', ['SELECT'], ['SELECT', 'truncate'], [`GRANT SELECT, TRUNCATE ON ${tableName} TO ${username}`]],
  ])('updates %s with canonical actions only', async (_label, oldActions, newActions, expectedSql) => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: { ...resourceProperties, tablePrivileges: [{ tableId, tableName, actions: oldActions }] },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, tablePrivileges: [{ tableId, tableName, actions: newActions }] }, event);

    expect(mockExecuteStatement.mock.calls).toEqual(expectedSql.map(Sql => [expect.objectContaining({ Sql })]));
  });

  test('revokes legacy spellings in their canonical form on delete', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, tablePrivileges: [{ tableId, tableName, actions: ['select', 'Insert'] }] }, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `REVOKE SELECT, INSERT ON ${tableName} FROM ${username}`,
    }));
  });

  // An escape hatch can set Redshift table privileges that `TableAction` lacks, so teardown must revoke them.
  test('revokes privileges outside the enum in their canonical form on delete', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };

    await managePrivileges({ ...resourceProperties, tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'alter', 'Truncate', 'all privileges'] }] }, event);

    expect(mockExecuteStatement.mock.calls).toEqual([[expect.objectContaining({
      Sql: `REVOKE SELECT, ALTER, TRUNCATE, ALL PRIVILEGES ON ${tableName} FROM ${username}`,
    })]]);
  });

  // Both old entries need a matching tableId in the new list, or `tablesToRevoke` filters them out; the
  // valid one is first so the dispatch assertion can fail.
  test('fails for an action carried over from the old resource properties on update, before any statement runs', async () => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...resourceProperties,
        tablePrivileges: [
          { tableId, tableName, actions: ['SELECT', 'INSERT'] },
          { tableId: 'otherTableId', tableName: 'otherTableName', actions: ['SELECTS'] },
        ],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [
        { tableId, tableName, actions: ['DROP'] },
        { tableId: 'otherTableId', tableName: 'otherTableName', actions: ['DROP'] },
      ],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/table action/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Drives `tablesToGrant` rather than `tablesToRevoke`: both extra tables are new in this update. Two of
  // them, valid first, so the dispatch assertion can fail.
  test('fails for an action outside the enum on a table newly added by an update, before any statement runs', async () => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: resourceProperties,
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [
        { tableId, tableName, actions: ['INSERT', 'SELECT'] },
        { tableId: 'addedTableId', tableName: 'addedTableName', actions: ['SELECT'] },
        { tableId: 'addedTableId2', tableName: 'addedTableName2', actions: ['SELECTS'] },
      ],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/table action/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Dropping INSERT plans a REVOKE for this table, so the dispatch assertion fails if the new actions are
  // only checked once the GRANT runs.
  test('fails for an invalid action in the GRANT batch of an update before any REVOKE runs', async () => {
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...resourceProperties,
        tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'CREATE'] }],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/table action/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('fails for an invalid second action batch entry on Delete before any REVOKE runs', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [
        { tableId, tableName, actions: ['SELECT'] },
        { tableId: 'otherTableId', tableName: 'otherTableName', actions: ['SELECTS'] },
      ],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/table action/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // CloudFormation rolls back a refused update by sending the refused properties as the old ones. An update
  // that isn't a replacement reads every old entry but uses its actions only when the new list still grants
  // its table, and a replacement does not read the old list, so these rollbacks complete. A null old entry or
  // old privileges that are not a list would fail an update that isn't a replacement, so those rows change the
  // user name. Each update is refused where the handler validates the malformed value.
  test.each<[string, Record<string, unknown>, RegExp, string[]]>([
    ['an added table whose actions are not a list', {
      tablePrivileges: [...tablePrivileges, { tableId: 'addedTableId', tableName: 'addedTableName', actions: 'SELECT' }],
    }, /table privilege actions "SELECT" is not supported/, []],
    ['an added table without actions', {
      tablePrivileges: [...tablePrivileges, { tableId: 'addedTableId', tableName: 'addedTableName' }],
    }, /table privilege actions undefined is not supported/, []],
    ['an added privilege that is not an object', { tablePrivileges: [...tablePrivileges, 'SELECT'] }, /table privilege "SELECT" is not supported/, []],
    ['a new user name and a null privilege', {
      username: 'newUsername', tablePrivileges: [...tablePrivileges, null],
    }, /table privilege null is not supported/, [`GRANT INSERT, SELECT ON ${tableName} TO ${username}`]],
    ['a new user name and privileges that are not a list', {
      username: 'newUsername', tablePrivileges: tablePrivileges[0],
    }, /table privileges \{.*\} is not supported/, [`GRANT INSERT, SELECT ON ${tableName} TO ${username}`]],
    ['an empty action list for a granted table', {
      tablePrivileges: [{ tableId, tableName, actions: [] }],
    }, /table privilege actions \[\] is not supported/, [`GRANT INSERT, SELECT ON ${tableName} TO ${username}`]],
  ])('fails for an update with %s before any statement runs, and completes its rollback', async (_label, change, refusal, rollbackSql) => {
    const refusedProperties = { ...resourceProperties, ...change } as typeof resourceProperties;
    const update = (oldProperties: typeof resourceProperties): AWSLambda.CloudFormationCustomResourceUpdateEvent => ({
      RequestType: 'Update',
      OldResourceProperties: oldProperties,
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    });

    await expect(managePrivileges(refusedProperties, update(resourceProperties))).rejects.toThrow(refusal);
    expect(mockExecuteStatement).not.toHaveBeenCalled();

    await managePrivileges(resourceProperties, update(refusedProperties));

    expect(mockExecuteStatement.mock.calls).toEqual(rollbackSql.map(Sql => [expect.objectContaining({ Sql })]));
  });

  // The rollback receives the refused list as the old properties and must revoke the refused action, and REVOKE
  // checks its list too. So the rollback fails before any statement rather than report the privilege removed.
  test('fails the rollback of a refused action on an existing table before any statement runs', async () => {
    const refusedProperties = { ...resourceProperties, tablePrivileges: [{ tableId, tableName, actions: ['INSERT', 'SELECT', 'BOGUS'] }] };
    const update = (oldProperties: typeof resourceProperties): AWSLambda.CloudFormationCustomResourceUpdateEvent => ({
      RequestType: 'Update',
      OldResourceProperties: oldProperties,
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    });

    await expect(managePrivileges(refusedProperties, update(resourceProperties))).rejects.toThrow(/table action "BOGUS"/);
    await expect(managePrivileges(resourceProperties, update(refusedProperties))).rejects.toThrow(/table action "BOGUS"/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // GRANT and REVOKE need at least one privilege. The valid entry comes first, so a statement for it would
  // show here if validation ran after it.
  test.each<[string, AWSLambda.CloudFormationCustomResourceEvent]>([
    ['Create', { RequestType: 'Create', ...genericEvent }],
    ['Delete', { RequestType: 'Delete', PhysicalResourceId: physicalResourceId, ...genericEvent }],
  ])('fails for an empty action list on %s, before any statement runs', async (_label, event) => {
    const properties = {
      ...resourceProperties,
      tablePrivileges: [
        { tableId: 'otherTableId', tableName: 'otherTableName', actions: ['SELECT'] },
        { tableId, tableName, actions: [] },
      ],
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/table privilege actions \[\] is not supported/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each<[string, AWSLambda.CloudFormationCustomResourceEvent]>([
    ['Create', { RequestType: 'Create', ...genericEvent }],
    ['Delete', { RequestType: 'Delete', PhysicalResourceId: physicalResourceId, ...genericEvent }],
  ])('runs no statement for an empty privilege list on %s', async (_label, event) => {
    await managePrivileges({ ...resourceProperties, tablePrivileges: [] }, event);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });
});

describe('generated SQL for accepted grantee names', () => {
  const createEvent: AWSLambda.CloudFormationCustomResourceCreateEvent = {
    RequestType: 'Create',
    ...genericEvent,
  };

  const cases: Array<[string, string, string[], string]> = [
    ['GROUP analysts', 'my_table', ['SELECT'], 'GRANT SELECT ON my_table TO "GROUP analysts"'],
    ['ROLE analysts', 'my_table', ['SELECT'], 'GRANT SELECT ON my_table TO "ROLE analysts"'],
    ['publıc', 'my_table', ['SELECT'], 'GRANT SELECT ON my_table TO publıc'],
    ['PuBlıC', 'my_table', ['SELECT'], 'GRANT SELECT ON my_table TO PuBlıC'],
  ];

  test.each(cases)('grants to %s on %s as %j', async (username_, tableName_, actions_, expected) => {
    const properties = {
      ...resourceProperties,
      username: username_,
      tablePrivileges: [{ tableId, tableName: tableName_, actions: actions_ }],
    };

    await managePrivileges(properties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({ Sql: expected }));
  });
});

describe('grant update preflight', () => {
  test('fails on PUBLIC narrowing before any statement runs', async () => {
    const properties = {
      ...resourceProperties,
      username: 'PUBLIC',
      tablePrivileges: [{ tableId, tableName, actions: ['SELECT'] }],
    };
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...resourceProperties,
        username: 'PUBLIC',
        tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
      ResourceProperties: properties,
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/pseudo-role/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Also the shape of CloudFormation's rollback after a refused PUBLIC narrowing: the rollback is
  // refused too, so the stack ends in UPDATE_ROLLBACK_FAILED and the resource must be skipped.
  // No statement runs in either direction, so the database still matches the original properties.
  test('fails when restoring a wider PUBLIC grant, including the rollback of a refused narrowing, before submitting SQL', async () => {
    const properties = {
      ...resourceProperties,
      username: 'PUBLIC',
      tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
    };
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...resourceProperties,
        username: 'PUBLIC',
        tablePrivileges: [{ tableId, tableName, actions: ['SELECT'] }],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
      ResourceProperties: properties,
    };

    await expect(managePrivileges(properties, event)).rejects.toThrow(/pseudo-role/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each([
    { description: 'no-op', grants: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }] },
    { description: 'whole-entry removal', grants: [] },
  ])('preserves PUBLIC $description without statements', async ({ grants }) => {
    const properties = {
      ...resourceProperties,
      username: 'PUBLIC',
      tablePrivileges: grants,
    };
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...resourceProperties,
        username: 'PUBLIC',
        tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
      ResourceProperties: properties,
    };

    await expect(managePrivileges(properties, event)).resolves.toEqual({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('replaces PUBLIC with an ordinary user by granting to the new user', async () => {
    const properties = {
      ...resourceProperties,
      username: 'alice',
      tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
    };
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: { ...properties, username: 'PUBLIC' },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
      ResourceProperties: properties,
    };

    await expect(managePrivileges(properties, event)).resolves.toEqual({
      PhysicalResourceId: 'clusterName:databaseName:alice:requestId',
    });
    expect(mockExecuteStatement).toHaveBeenCalledTimes(1);
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `GRANT SELECT, INSERT ON ${tableName} TO alice`,
    }));
  });

  test('narrows an ordinary user grant with the existing revoke and grant order', async () => {
    const properties = {
      ...resourceProperties,
      username: 'alice',
      tablePrivileges: [{ tableId, tableName, actions: ['SELECT'] }],
    };
    const event: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
      RequestType: 'Update',
      OldResourceProperties: {
        ...properties,
        tablePrivileges: [{ tableId, tableName, actions: ['SELECT', 'INSERT'] }],
      },
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
      ResourceProperties: properties,
    };

    await expect(managePrivileges(properties, event)).resolves.toEqual({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledTimes(2);
    expect(mockExecuteStatement).toHaveBeenNthCalledWith(1, expect.objectContaining({
      Sql: `REVOKE SELECT, INSERT ON ${tableName} FROM alice`,
    }));
    expect(mockExecuteStatement).toHaveBeenNthCalledWith(2, expect.objectContaining({
      Sql: `GRANT SELECT ON ${tableName} TO alice`,
    }));
  });
});

describe('special-character handling', () => {
  const specialUsername = 'gr"p';

  test('quotes the user name and doubles embedded double quotes in GRANT', async () => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };
    const properties = { ...resourceProperties, username: specialUsername };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('TO "gr""p"'),
    }));
  });

  test('quotes the user name and doubles embedded double quotes in REVOKE', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = { ...resourceProperties, username: specialUsername };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('FROM "gr""p"'),
    }));
  });

  test('quotes the table object name produced by normalizedTableName', async () => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{ tableId, tableName: 'sales report', actions }],
    };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('ON "sales report"'),
    }));
  });

  test('keeps each bare-safe component of a schema-qualified table object unquoted in GRANT', async () => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{ tableId, tableName: 'public.users', actions }],
    };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('ON public.users TO username'),
    }));
  });

  test('keeps each bare-safe component of a schema-qualified table object unquoted in REVOKE', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tablePrivileges: [{ tableId, tableName: 'public.users', actions }],
    };

    await managePrivileges(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('ON public.users FROM username'),
    }));
  });

  test('passes the action list through unchanged', async () => {
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = {
      RequestType: 'Create',
      ...genericEvent,
    };

    await managePrivileges(resourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(/^GRANT INSERT, SELECT ON /),
    }));
  });
});
