
import type { ExecuteStatementCommandInput } from '@aws-sdk/client-redshift-data';
import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import type * as AWSLambda from 'aws-lambda';

const mockExecuteStatement = jest.fn(async (_input: ExecuteStatementCommandInput) => ({ Id: 'statementId' }));
jest.mock('@aws-sdk/client-redshift-data', () => ({
  RedshiftData: class {
    executeStatement = mockExecuteStatement;
    describeStatement = jest.fn(async () => ({ Status: 'FINISHED' }));
  },
}));

import * as redshift from '../../lib';
import { ColumnEncoding, TableDistStyle, TableSortStyle } from '../../lib';
import { handler as managePrivileges } from '../../lib/private/database-query-provider/privileges';
import { handler as manageTable } from '../../lib/private/database-query-provider/table';
import type { TableAndClusterProps } from '../../lib/private/database-query-provider/types';
import { RefusedValueError } from '../../lib/private/database-query-provider/validate';
import type { HandlerColumn as Column } from '../../lib/private/handler-props';

type ResourcePropertiesType = TableAndClusterProps & { ServiceToken: string };

const tableNamePrefix = 'tableNamePrefix';
const tableColumns = [{ name: 'col1', dataType: 'varchar(1)' }];
const clusterName = 'clusterName';
const adminUserArn = 'adminUserArn';
const databaseName = 'databaseName';
const physicalResourceId = 'clusterName:databaseName:tableNamePrefix:111111111111';
const stackId = 'arn:aws:cloudformation:us-east-1:788445345501:stack/aws-cdk-redshift-cluster-database/e782bf70-b8f4-11ed-8c6a-111111111111';
const stackIdTruncated = '111111111111';
const resourceProperties: ResourcePropertiesType = {
  useColumnIds: true,
  tableName: {
    prefix: tableNamePrefix,
    generateSuffix: 'true',
  },
  tableColumns,
  sortStyle: TableSortStyle.AUTO,
  clusterName,
  adminUserArn,
  databaseName,
  ServiceToken: '',
};
const requestId = 'requestId';
// Whichever test first synthesizes a stack pays the one-off setup of aws-cdk-lib's synthesis-time template
// validation, which can exceed Jest's default 5 s budget on a loaded machine.
const synthesisTimeout = 60_000;
const genericEvent: AWSLambda.CloudFormationCustomResourceEventCommon = {
  ResourceProperties: resourceProperties,
  ServiceToken: '',
  ResponseURL: '',
  StackId: stackId,
  RequestId: requestId,
  LogicalResourceId: '',
  ResourceType: '',
};

// An update from `old` to the properties the handler is called with.
const updateFrom = (old: Partial<ResourcePropertiesType>): AWSLambda.CloudFormationCustomResourceUpdateEvent => ({
  RequestType: 'Update',
  OldResourceProperties: { ...resourceProperties, ...old },
  PhysicalResourceId: physicalResourceId,
  ...genericEvent,
});
const generatedTableName = `${tableNamePrefix}${stackIdTruncated}`;
const idColumn = { id: 'c0', name: 'id', dataType: 'int' };
const valColumn = { id: 'c1', name: 'val', dataType: 'varchar(20)' };
const changedValColumn = { ...valColumn, id: 'c2' };
const noteColumn = { name: 'note', dataType: 'int' };
const sortKeyColumns = [{ ...tableColumns[0], sortKey: true }];
const withEncoding = (encoding: string): Partial<ResourcePropertiesType> => ({
  tableColumns: [{ ...tableColumns[0], encoding: encoding as ColumnEncoding }],
});
// The whole error for an update that drops a column whose name remains while its undo is refused.
const droppedNameRefusal = (name: string): RegExp => new RegExp(
  `^update refused: it would drop column "${name}" while keeping a column of that name\\. `
  + 'Deploy the corrected column definition first, or skip this table if this is a rollback$',
);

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

    await expect(manageTable(resourceProperties, event)).resolves.toEqual({
      PhysicalResourceId: 'clusterName:databaseName:tableNamePrefix111111111111:111111111111',
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1))`,
    }));
  });

  test('does not modify table name if no suffix generation requested', async () => {
    const event = baseEvent;
    const newResourceProperties = {
      ...resourceProperties,
      tableName: {
        ...resourceProperties.tableName,
        generateSuffix: 'false',
      },
    };

    await expect(manageTable(newResourceProperties, event)).resolves.toEqual({
      PhysicalResourceId: 'clusterName:databaseName:tableNamePrefix:111111111111',
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix} (col1 varchar(1))`,
    }));
  });

  test('serializes distKey and distStyle in statement', async () => {
    const event = baseEvent;
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', distKey: true }],
      distStyle: TableDistStyle.KEY,
    };

    await manageTable(newResourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1)) DISTSTYLE KEY DISTKEY(col1)`,
    }));
  });

  test('serializes sortKeys and sortStyle in statement', async () => {
    const event = baseEvent;
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [
        { name: 'col1', dataType: 'varchar(1)', sortKey: true },
        { name: 'col2', dataType: 'varchar(1)' },
        { name: 'col3', dataType: 'varchar(1)', sortKey: true },
      ],
      sortStyle: TableSortStyle.COMPOUND,
    };

    await manageTable(newResourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1),col2 varchar(1),col3 varchar(1)) COMPOUND SORTKEY(col1,col3)`,
    }));
  });

  test('serializes distKey and sortKeys as string booleans', async () => {
    const event = baseEvent;
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [
        { name: 'col1', dataType: 'varchar(4)', distKey: 'true' as unknown as boolean },
        { name: 'col2', dataType: 'float', sortKey: 'true' as unknown as boolean },
        { name: 'col3', dataType: 'float', sortKey: 'true' as unknown as boolean },
      ],
      distStyle: TableDistStyle.KEY,
      sortStyle: TableSortStyle.COMPOUND,
    };

    await manageTable(newResourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(4),col2 float,col3 float) DISTSTYLE KEY DISTKEY(col1) COMPOUND SORTKEY(col2,col3)`,
    }));
  });

  test('serializes table comment in statement', async () => {
    const event = baseEvent;
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableComment: 'table comment',
    };

    await manageTable(newResourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON TABLE ${tableNamePrefix}${stackIdTruncated} IS 'table comment'`,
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

    await manageTable(resourceProperties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `DROP TABLE ${tableNamePrefix}${stackIdTruncated}`,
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

    await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      ClusterIdentifier: newClusterName,
      Sql: expect.stringMatching(new RegExp(`CREATE TABLE ${tableNamePrefix}${stackIdTruncated}`)),
    }));
  });

  test('does not replace if admin user ARN changes', async () => {
    const newAdminUserArn = 'newAdminUserArn';
    const newResourceProperties = {
      ...resourceProperties,
      adminUserArn: newAdminUserArn,
    };

    await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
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

    await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Database: newDatabaseName,
      Sql: expect.stringMatching(new RegExp(`CREATE TABLE ${tableNamePrefix}${stackIdTruncated}`)),
    }));
  });

  describe('table name', () => {
    test('does not replace if PhysicalResourceId is old format', async () => {
      const newResourceProperties = {
        ...resourceProperties,
        PhysicalResourceId: 'newTableName',
        tableName: {
          ...resourceProperties.tableName,
          prefix: 'newTableName',
          generateSuffix: 'false',
        },
      };

      const newEvent = {
        ...event,
        PhysicalResourceId: 'newTableName',
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableName: {
            ...event.OldResourceProperties.tableName,
            generateSuffix: 'false',
          },
        },
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: 'newTableName',
      });
      expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} RENAME TO newTableName`,
      }));
    });

    test('does not replace if table name changes', async () => {
      const newResourceProperties = {
        ...resourceProperties,
        tableName: {
          ...resourceProperties.tableName,
          prefix: 'newTableName',
          generateSuffix: 'false',
        },
      };

      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableName: {
            ...event.OldResourceProperties.tableName,
            generateSuffix: 'false',
          },
        },
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix} RENAME TO newTableName`,
      }));
    });

    // The planned statements name the table by its old name, so the rename runs after them.
    test('renames the table after the other statements of the update', async () => {
      await manageTable({
        ...resourceProperties,
        tableName: { prefix: 'renamedPrefix', generateSuffix: 'true' },
        tableColumns: [...tableColumns, noteColumn],
      }, updateFrom({}));

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
        `ALTER TABLE ${generatedTableName} ADD note int`,
        `ALTER TABLE ${generatedTableName} RENAME TO renamedPrefix${stackIdTruncated}`,
      ]);
    });

    test('sends the rename only after every other statement of the update has finished', async () => {
      const releases: Array<() => void> = [];
      const held = async () => {
        await new Promise<void>(resolve => releases.push(resolve));
        return { Id: 'statementId' };
      };
      mockExecuteStatement.mockImplementationOnce(held).mockImplementationOnce(held);
      const sent = () => mockExecuteStatement.mock.calls.map(([input]) => input.Sql);
      // Longer than the wait before a statement's status is read, so a released statement has finished.
      const settle = () => new Promise(resolve => setTimeout(resolve, 250));
      const added = [`ALTER TABLE ${generatedTableName} ADD note int`, `ALTER TABLE ${generatedTableName} ADD other int`];

      const update = manageTable({
        ...resourceProperties,
        tableName: { prefix: 'renamedPrefix', generateSuffix: 'true' },
        tableColumns: [...tableColumns, noteColumn, { name: 'other', dataType: 'int' }],
      }, updateFrom({}));
      try {
        await settle();
        expect(sent()).toEqual(added);

        releases[0]();
        await settle();
        expect(sent()).toEqual(added);

        releases[1]();
        await update;
        expect(sent()).toEqual([...added, `ALTER TABLE ${generatedTableName} RENAME TO renamedPrefix${stackIdTruncated}`]);
      } finally {
        releases.forEach(release => release());
        await update;
      }
    });

    test('creates the replacement table under the new name without renaming the old one', async () => {
      await manageTable({
        ...resourceProperties,
        clusterName: 'otherClusterName',
        tableName: { prefix: 'renamedPrefix', generateSuffix: 'true' },
      }, updateFrom({}));

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
        `CREATE TABLE renamedPrefix${stackIdTruncated} (col1 varchar(1))`,
      ]);
    });

    test('does not rename the table when only the suffix setting changes', async () => {
      await manageTable({
        ...resourceProperties,
        tableName: { prefix: tableNamePrefix, generateSuffix: 'false' },
      }, updateFrom({}));

      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });

    test('does not replace if table name added', async () => {
      const newResourceProperties = {
        ...resourceProperties,
        tableName: {
          prefix: 'newTable',
          generateSuffix: 'false',
        },
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} RENAME TO newTable`,
      }));
    });

    test('does not replace if table name removed', async () => {
      const newResourceProperties = {
        ...resourceProperties,
        tableName: {
          prefix: 'Table',
          generateSuffix: 'true',
        },
      };

      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableName: {
            ...event.OldResourceProperties.tableName,
            generateSuffix: 'false',
          },
        },
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix} RENAME TO Table${stackIdTruncated}`,
      }));
    });
  });

  test('does not replace if table columns removed', async () => {
    const newResourceProperties = {
      ...resourceProperties,
      tableColumns: [],
    };

    await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringMatching(new RegExp(`ALTER TABLE ${newResourceProperties.tableName.prefix}.+ DROP COLUMN col1`)),
    }));
  });

  test('does not replace if table columns added', async () => {
    const newTableColumnName = 'col2';
    const newTableColumnDataType = 'varchar(1)';
    const newTableColumns = [{ name: 'col1', dataType: 'varchar(1)' }, { name: newTableColumnName, dataType: newTableColumnDataType }];
    const newResourceProperties = {
      ...resourceProperties,
      tableColumns: newTableColumns,
    };

    await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
      PhysicalResourceId: physicalResourceId,
    });
    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ADD ${newTableColumnName} ${newTableColumnDataType}`,
    }));
  });

  describe('column name', () => {
    test('does not replace if column name changed', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [
            { id: 'col1', name: 'col1', dataType: 'varchar(1)' },
          ],
        },
      };
      const newTableColumnName = 'col2';
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: [
          { id: 'col1', name: newTableColumnName, dataType: 'varchar(1)' },
        ],
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} RENAME COLUMN col1 TO ${newTableColumnName}`,
      }));
    });

    test('does not replace if column id assigned, from undefined', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [
            { name: 'col1', dataType: 'varchar(1)' },
          ],
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: [
          { id: 'col1', name: 'col1', dataType: 'varchar(1)' },
        ],
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).not.toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} RENAME COLUMN col1 TO col1`,
      }));
    });
  });

  describe('distStyle and distKey', () => {
    test('replaces if distStyle is added', async () => {
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        distStyle: TableDistStyle.EVEN,
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1)) DISTSTYLE EVEN`,
      }));
    });

    test('replaces if distStyle is removed', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          distStyle: TableDistStyle.EVEN,
        },
      };
      const newResourceProperties = {
        ...resourceProperties,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1))`,
      }));
    });

    test('does not replace if distStyle is changed', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          distStyle: TableDistStyle.EVEN,
        },
      };
      const newDistStyle = TableDistStyle.ALL;
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        distStyle: newDistStyle,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER DISTSTYLE ${newDistStyle}`,
      }));
    });

    test('adds key without creating table if distKey is added', async () => {
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: [{ name: 'col1', dataType: 'varchar(1)', distKey: true }],
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER DISTSTYLE KEY DISTKEY col1`,
      }));
    });

    test('removes key without replacing table if distKey is removed', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [{ name: 'col1', dataType: 'varchar(1)', distKey: true }],
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER DISTSTYLE AUTO`,
      }));
    });

    test('does not replace if distKey is changed', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [
            { name: 'col1', dataType: 'varchar(1)', distKey: true },
            { name: 'col2', dataType: 'varchar(1)' },
          ],
        },
      };
      const newDistKey = 'col2';
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: [
          { name: 'col1', dataType: 'varchar(1)' },
          { name: 'col2', dataType: 'varchar(1)', distKey: true },
        ],
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER DISTKEY ${newDistKey}`,
      }));
    });
  });

  describe('sortStyle and sortKeys', () => {
    const oldTableColumnsWithSortKeys: Column[] = [
      { name: 'col1', dataType: 'varchar(1)', sortKey: true },
      { name: 'col2', dataType: 'varchar(1)' },
    ];
    const newTableColumnsWithSortKeys: Column[] = [
      { name: 'col1', dataType: 'varchar(1)' },
      { name: 'col2', dataType: 'varchar(1)', sortKey: true },
    ];

    // An in-place definition change runs no statement, so the sort key keeps the same columns.
    test.each([TableSortStyle.INTERLEAVED, TableSortStyle.COMPOUND])('sends no statement for an in-place data type change of a sort-key column with %s sort style', async (sortStyle) => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: { ...event.OldResourceProperties, tableColumns: oldTableColumnsWithSortKeys, sortStyle },
      };
      const changedColumns = [{ ...oldTableColumnsWithSortKeys[0], dataType: 'varchar(2)' }, oldTableColumnsWithSortKeys[1]];

      await expect(manageTable({ ...resourceProperties, tableColumns: changedColumns, sortStyle }, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });

    test('replaces when same sortStyle, different sortKey columns: INTERLEAVED', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: oldTableColumnsWithSortKeys,
          sortStyle: TableSortStyle.INTERLEAVED,
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: newTableColumnsWithSortKeys,
        sortStyle: TableSortStyle.INTERLEAVED,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1),col2 varchar(1)) INTERLEAVED SORTKEY(col2)`,
      }));
    });

    test('replaces when different sortStyle: INTERLEAVED', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: oldTableColumnsWithSortKeys,
          sortStyle: TableSortStyle.AUTO,
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: oldTableColumnsWithSortKeys,
        sortStyle: TableSortStyle.INTERLEAVED,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1),col2 varchar(1)) INTERLEAVED SORTKEY(col1)`,
      }));
    });

    test('does not replace when same sortStyle, different sortKey columns: COMPOUND', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: oldTableColumnsWithSortKeys,
          sortStyle: TableSortStyle.COMPOUND,
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: newTableColumnsWithSortKeys,
        sortStyle: TableSortStyle.COMPOUND,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER COMPOUND SORTKEY(col2)`,
      }));
    });

    test('does not replace when different sortStyle: COMPOUND', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: oldTableColumnsWithSortKeys,
          sortStyle: TableSortStyle.AUTO,
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: oldTableColumnsWithSortKeys,
        sortStyle: TableSortStyle.COMPOUND,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER COMPOUND SORTKEY(col1)`,
      }));
    });

    test('does not replace when different sortStyle: AUTO', async () => {
      const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: oldTableColumnsWithSortKeys,
          sortStyle: TableSortStyle.COMPOUND,
        },
      };
      const newResourceProperties: ResourcePropertiesType = {
        ...resourceProperties,
        tableColumns: oldTableColumnsWithSortKeys,
        sortStyle: TableSortStyle.AUTO,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER SORTKEY AUTO`,
      }));
    });
  });

  describe('table comment', () => {
    test('does not replace if comment added on table', async () => {
      const newComment = 'newComment';
      const newResourceProperties = {
        ...resourceProperties,
        tableComment: newComment,
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `COMMENT ON TABLE ${tableNamePrefix}${stackIdTruncated} IS '${newComment}'`,
      }));
    });

    test('does not replace if comment removed on table', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableComment: 'oldComment',
        },
      };
      const newResourceProperties = {
        ...resourceProperties,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `COMMENT ON TABLE ${tableNamePrefix}${stackIdTruncated} IS NULL`,
      }));
    });
  });

  describe('column comment', () => {
    test('does not replace if comment added on column', async () => {
      const newComment = 'newComment';
      const newResourceProperties = {
        ...resourceProperties,
        tableColumns: [{ name: 'col1', dataType: 'varchar(1)', comment: newComment }],
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `COMMENT ON COLUMN ${tableNamePrefix}${stackIdTruncated}.col1 IS '${newComment}'`,
      }));
    });

    test('does not replace if comment removed on column', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [{ name: 'col1', dataType: 'varchar(1)', comment: 'oldComment' }],
        },
      };

      await expect(manageTable(resourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `COMMENT ON COLUMN ${tableNamePrefix}${stackIdTruncated}.col1 IS NULL`,
      }));
    });
  });

  describe('column encoding', () => {
    test('does not replace if encoding added on column', async () => {
      const newResourceProperties = {
        ...resourceProperties,
        tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: ColumnEncoding.RAW }],
      };

      await expect(manageTable(newResourceProperties, event)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER COLUMN col1 ENCODE RAW`,
      }));
    });

    test('does not replace if encoding removed on column', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: ColumnEncoding.RAW }],
        },
      };
      const newResourceProperties = {
        ...resourceProperties,
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER COLUMN col1 ENCODE AUTO`,
      }));
    });

    test('adds a comma between multiple statements', async () => {
      const newEvent = {
        ...event,
        OldResourceProperties: {
          ...event.OldResourceProperties,
          tableColumns: [{ name: 'col1', dataType: 'varchar(1)' }, { name: 'col2', dataType: 'varchar(1)' }],
        },
      };

      const newResourceProperties = {
        ...resourceProperties,
        tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: ColumnEncoding.RAW }, { name: 'col2', dataType: 'varchar(1)', encoding: ColumnEncoding.RAW }],
      };

      await expect(manageTable(newResourceProperties, newEvent)).resolves.toMatchObject({
        PhysicalResourceId: physicalResourceId,
      });
      expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
        Sql: `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ALTER COLUMN col1 ENCODE RAW, ALTER COLUMN col2 ENCODE RAW`,
      }));
    });
  });
});

describe('special-character handling', () => {
  const createEvent: AWSLambda.CloudFormationCustomResourceCreateEvent = {
    RequestType: 'Create',
    ...genericEvent,
  };
  const updateEvent: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
    RequestType: 'Update',
    OldResourceProperties: resourceProperties,
    PhysicalResourceId: physicalResourceId,
    ...genericEvent,
  };

  test('escapes single quotes in a table comment', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableComment: "it's a table",
    };

    await manageTable(newResourceProperties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('IS \'it\'\'s a table\''),
    }));
  });

  test('escapes backslashes in a table comment', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableComment: 'path\\to\\table',
    };

    await manageTable(newResourceProperties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON TABLE ${tableNamePrefix}${stackIdTruncated} IS 'path\\\\to\\\\table'`,
    }));
  });

  test('escapes backslashes in a table comment changed by an update', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableComment: 'ends in \\',
    };

    await manageTable(newResourceProperties, updateEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON TABLE ${tableNamePrefix}${stackIdTruncated} IS 'ends in \\\\'`,
    }));
  });

  test('escapes single quotes in a column comment', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', comment: "o'brien" }],
    };

    await manageTable(newResourceProperties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON COLUMN ${tableNamePrefix}${stackIdTruncated}.col1 IS 'o''brien'`,
    }));
  });

  test('escapes backslashes in a column comment', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', comment: 'C:\\data' }],
    };

    await manageTable(newResourceProperties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON COLUMN ${tableNamePrefix}${stackIdTruncated}.col1 IS 'C:\\\\data'`,
    }));
  });

  test('escapes backslashes in a column comment changed by an update', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', comment: 'ends in \\' }],
    };

    await manageTable(newResourceProperties, updateEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `COMMENT ON COLUMN ${tableNamePrefix}${stackIdTruncated}.col1 IS 'ends in \\\\'`,
    }));
  });

  test('quotes table and column identifiers and doubles embedded double quotes in CREATE TABLE', async () => {
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableName: {
        prefix: 'my table',
        generateSuffix: 'true',
      },
      tableColumns: [{ name: 'we"ird', dataType: 'varchar(1)' }],
    };

    await manageTable(newResourceProperties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE "my table${stackIdTruncated}" ("we""ird" varchar(1))`,
    }));
  });

  test('quotes identifiers and doubles embedded double quotes in RENAME COLUMN', async () => {
    const newEvent: AWSLambda.CloudFormationCustomResourceEvent = {
      ...updateEvent,
      OldResourceProperties: {
        ...updateEvent.OldResourceProperties,
        tableColumns: [
          { id: 'colId', name: 'old"a', dataType: 'varchar(1)' },
        ],
      },
    };
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableColumns: [
        { id: 'colId', name: 'new"b', dataType: 'varchar(1)' },
      ],
    };

    await manageTable(newResourceProperties, newEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: expect.stringContaining('RENAME COLUMN "old""a" TO "new""b"'),
    }));
  });

  test('quotes the table identifier in DROP TABLE', async () => {
    const deleteEvent: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const newResourceProperties: ResourcePropertiesType = {
      ...resourceProperties,
      tableName: {
        prefix: 'my table',
        generateSuffix: 'true',
      },
    };

    await manageTable(newResourceProperties, deleteEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `DROP TABLE "my table${stackIdTruncated}"`,
    }));
  });
});

describe.each(['literal', 'lazy'])('qualified %s table creation', (kind) => {
  test.each([
    ['analytics.orders', 'analytics.orders'],
    ['dev.analytics.orders', 'dev.analytics.orders'],
    ['public.orders', 'public.orders'],
    ['sales team.order log', '"sales team"."order log"'],
    ['sales"team.order"log', '"sales""team"."order""log"'],
  ])('creates, comments and grants on the same table for %j', async (name, relation) => {
    const stack = new cdk.Stack();
    const cluster = new redshift.Cluster(stack, 'Cluster', {
      vpc: new ec2.Vpc(stack, 'Vpc'),
      masterUser: { masterUsername: 'admin' },
    });
    const table = new redshift.Table(stack, 'Table', {
      cluster,
      databaseName,
      tableName: kind === 'lazy' ? cdk.Lazy.string({ produce: () => name }) : name,
      tableColumns: [{ name: 'item.id', dataType: 'int', comment: 'item count' }],
      tableComment: 'daily orders',
    });
    const user = redshift.User.fromUserAttributes(stack, 'User', {
      cluster,
      databaseName,
      username: 'alice',
      password: cdk.SecretValue.unsafePlainText('INSECURE_NOT_FOR_PRODUCTION'),
    });
    table.grant(user, redshift.TableAction.SELECT);
    const resources = Object.values(Template.fromStack(stack).findResources('Custom::RedshiftDatabaseQuery'))
      .map(resource => resource.Properties);
    const connection = { clusterName, databaseName, adminUserArn };
    const tableProps = { ...resources.find(props => props.handler === 'table'), ...connection };
    const privilegeProps = { ...resources.find(props => props.handler === 'user-table-privileges'), ...connection };
    const event: AWSLambda.CloudFormationCustomResourceCreateEvent = { ...genericEvent, RequestType: 'Create' };

    await manageTable(tableProps, event);
    await managePrivileges(privilegeProps, event);

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      `CREATE TABLE ${relation} ("item.id" int)`,
      `COMMENT ON COLUMN ${relation}."item.id" IS 'item count'`,
      `COMMENT ON TABLE ${relation} IS 'daily orders'`,
      `GRANT SELECT ON ${relation} TO alice`,
    ]);
  }, synthesisTimeout);
});

describe('qualified table lifecycle', () => {
  const properties: ResourcePropertiesType = {
    ...resourceProperties,
    tableName: { prefix: 'analytics.orders', generateSuffix: 'false' },
    tableColumns: [
      { id: 'id', name: 'id', dataType: 'int' },
      { id: 'region', name: 'region', dataType: 'int' },
    ],
    distStyle: TableDistStyle.AUTO,
  };
  const tableId = 'clusterName:databaseName:analytics.orders:111111111111';
  const updateEvent: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
    ...genericEvent,
    RequestType: 'Update',
    OldResourceProperties: properties,
    PhysicalResourceId: tableId,
  };

  test.each<[string, Partial<TableAndClusterProps>, Partial<TableAndClusterProps>, string[]]>([
    ['columns and comments', {}, {
      tableColumns: [
        { id: 'id', name: 'id', dataType: 'int', encoding: ColumnEncoding.ZSTD, comment: "o'brien" },
        { id: 'total', name: 'order total', dataType: 'int' },
      ],
      tableComment: 'daily orders',
    }, [
      'ALTER TABLE analytics.orders DROP COLUMN region',
      'ALTER TABLE analytics.orders ADD "order total" int',
      'ALTER TABLE analytics.orders ALTER COLUMN id ENCODE ZSTD',
      "COMMENT ON COLUMN analytics.orders.id IS 'o''brien'",
      "COMMENT ON TABLE analytics.orders IS 'daily orders'",
    ]],
    ['column rename', {}, {
      tableColumns: [
        { id: 'id', name: 'item.id', dataType: 'int' },
        { id: 'region', name: 'region', dataType: 'int' },
      ],
    }, ['ALTER TABLE analytics.orders RENAME COLUMN id TO "item.id"']],
    ['distribution style', {}, { distStyle: TableDistStyle.EVEN }, [
      'ALTER TABLE analytics.orders ALTER DISTSTYLE EVEN',
    ]],
    ['distribution key', {}, {
      tableColumns: [{ id: 'id', name: 'id', dataType: 'int', distKey: true }, properties.tableColumns[1]!],
    }, ['ALTER TABLE analytics.orders ALTER DISTSTYLE KEY DISTKEY id']],
    ['compound sort key', {}, {
      sortStyle: TableSortStyle.COMPOUND,
      tableColumns: [{ id: 'id', name: 'id', dataType: 'int', sortKey: true }, properties.tableColumns[1]!],
    }, ['ALTER TABLE analytics.orders ALTER COMPOUND SORTKEY(id)']],
    ['automatic sort key', {
      sortStyle: TableSortStyle.COMPOUND,
      tableColumns: [{ id: 'id', name: 'id', dataType: 'int', sortKey: true }, properties.tableColumns[1]!],
    }, {}, ['ALTER TABLE analytics.orders ALTER SORTKEY AUTO']],
  ])('updates %s on the qualified table', async (_label, oldChanges, newChanges, statements) => {
    await expect(manageTable({ ...properties, ...newChanges }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, ...oldChanges },
    })).resolves.toEqual({ PhysicalResourceId: tableId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(statements);
  });

  test.each([
    ['orders', 'orders_next', 'ALTER TABLE orders RENAME TO orders_next'],
    ['analytics.orders', 'analytics.orders_next', 'ALTER TABLE analytics.orders RENAME TO orders_next'],
    ['sales team.order log', 'sales team.order "next', 'ALTER TABLE "sales team"."order log" RENAME TO "order ""next"'],
  ])('renames %j using a leaf target', async (oldName, newName, statement) => {
    await expect(manageTable({
      ...properties,
      tableName: { prefix: newName, generateSuffix: 'false' },
    }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableName: { prefix: oldName, generateSuffix: 'false' } },
    })).resolves.toEqual({ PhysicalResourceId: tableId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
  });

  test.each<[string, Partial<TableAndClusterProps>]>([
    ['comment', { tableComment: 'changed' }],
    ['column', { tableColumns: [...properties.tableColumns, { name: 'total', dataType: 'int' }] }],
    ['cluster replacement', { clusterName: 'anotherCluster' }],
    ['database replacement', { databaseName: 'anotherDatabase' }],
    ['distribution replacement', { distStyle: undefined }],
    ['sort replacement', {
      sortStyle: TableSortStyle.INTERLEAVED,
      tableColumns: [{ id: 'id', name: 'id', dataType: 'int', sortKey: true }, properties.tableColumns[1]!],
    }],
  ])('fails a qualifier change before a %s update writes SQL', async (_label, changes) => {
    await expect(manageTable({
      ...properties,
      ...changes,
      tableName: { prefix: 'archive.orders', generateSuffix: 'false' },
    }, updateEvent)).rejects.toThrow('changing the table qualifier is not supported');

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // The qualifier check runs before either plan, so it fails even when the reverse plan would be refused.
  test('fails a qualifier change whose reverse would be refused, before any statement runs', async () => {
    const legacy = { id: 'legacy', name: 'legacy', dataType: 'int, int' };

    await expect(manageTable({
      ...properties,
      tableName: { prefix: 'archive.orders', generateSuffix: 'false' },
    }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableColumns: [...properties.tableColumns, legacy] },
    })).rejects.toThrow('changing the table qualifier is not supported');

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each([
    ['orders', 'public.orders'],
    ['public.orders', 'orders'],
  ])('fails changing qualifier spelling from %j to %j before SQL', async (oldName, newName) => {
    await expect(manageTable({
      ...properties,
      tableName: { prefix: newName, generateSuffix: 'false' },
    }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableName: { prefix: oldName, generateSuffix: 'false' } },
    })).rejects.toThrow('changing the table qualifier is not supported');

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each([undefined, 'changed'])('fails adding an empty qualifier with comment %j before SQL', async (tableComment) => {
    await expect(manageTable({
      ...properties,
      tableName: { prefix: '.orders_next', generateSuffix: 'false' },
      tableComment,
    }, {
      ...updateEvent,
      PhysicalResourceId: 'clusterName:databaseName:orders:111111111111',
      OldResourceProperties: { ...properties, tableName: { prefix: 'orders', generateSuffix: 'false' } },
    })).rejects.toThrow('table name ".orders_next" must not contain empty components');

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each<[string, Partial<TableAndClusterProps>, Partial<TableAndClusterProps>]>([
    ['the rollback of a rejected update from "archive.orders" as a no-op', {}, { tableName: { prefix: 'archive.orders', generateSuffix: 'false' }, tableComment: 'changed' }],
    ['the rollback of a rejected update from ".orders_next" as a no-op', {}, { tableName: { prefix: '.orders_next', generateSuffix: 'false' }, tableComment: 'changed' }],
    ['the rollback of a rejected update from "analytics." as a no-op', {}, { tableName: { prefix: 'analytics.', generateSuffix: 'false' }, tableComment: 'changed' }],
    ['the rollback of a rejected update after an earlier leaf rename as a no-op', { tableName: { prefix: 'analytics.orders_a', generateSuffix: 'false' } }, {
      tableName: { prefix: 'archive.orders_a', generateSuffix: 'false' }, tableComment: 'changed',
    }],
    ['the rollback of a rejected update that also changed the cluster name as a no-op', {}, {
      tableName: { prefix: 'archive.orders', generateSuffix: 'false' }, clusterName: 'anotherCluster',
    }],
    ['the rollback of a rejected update after an earlier cluster change as a no-op', { clusterName: 'anotherCluster' }, {
      tableName: { prefix: 'archive.orders', generateSuffix: 'false' }, clusterName: 'anotherCluster',
    }],
    // Earlier releases renamed "analytics.orders" to "archive.orders" as one identifier.
    ['an update from a name an earlier release renamed across qualifiers as a rollback', { tableComment: 'changed' }, {
      tableName: { prefix: 'archive.orders', generateSuffix: 'false' },
    }],
  ])('treats %s', async (_description, changes, oldChanges) => {
    await expect(manageTable({ ...properties, ...changes }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, ...oldChanges },
    })).resolves.toEqual({ PhysicalResourceId: tableId });

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('renames back on the rollback of a leaf rename', async () => {
    await expect(manageTable(properties, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableName: { prefix: 'analytics.orders_next', generateSuffix: 'false' } },
    })).resolves.toEqual({ PhysicalResourceId: tableId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(['ALTER TABLE analytics.orders_next RENAME TO orders']);
  });

  // The colon cases pick new names with the qualifier that the physical ID's created name would be misread with.
  test.each<[string, Partial<TableAndClusterProps>, string, string, string]>([
    ['when the cluster name contains a colon', { clusterName: 'cluster:a' }, 'cluster:a:databaseName:analytics.orders:111111111111', 'analytics.orders', 'databaseName:analytics.orders'],
    ['when the database name contains a colon', { databaseName: 'database:a' }, 'clusterName:database:a:analytics.orders:111111111111', 'analytics.orders', 'a:analytics.orders'],
    ['when the physical ID records a database name containing a colon', {}, 'clusterName:database:a:analytics.orders:111111111111', 'analytics.orders', 'a:analytics.orders'],
    // Earlier releases accepted empty components and renames that changed the qualifier.
    ['for a table created with an empty name component', {}, 'clusterName:databaseName:orders.:111111111111', 'archive.orders', 'orders.next'],
  ])('fails a qualifier change %s', async (_description, names, physicalId, oldName, newName) => {
    await expect(manageTable({ ...properties, ...names, tableName: { prefix: newName, generateSuffix: 'false' } }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, ...names, tableName: { prefix: oldName, generateSuffix: 'false' } },
      PhysicalResourceId: physicalId,
    })).rejects.toThrow('changing the table qualifier is not supported');

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('keeps V1 rename disabled', async () => {
    await expect(manageTable({
      ...properties,
      tableName: { prefix: 'analytics.orders_next', generateSuffix: 'false' },
    }, {
      ...updateEvent,
      PhysicalResourceId: 'analytics.orders',
    })).resolves.toEqual({ PhysicalResourceId: 'analytics.orders' });

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each([
    ['V1', 'analytics.orders', 'analytics.orders', 'false', 'analytics.orders'],
    ['V2', tableId, tableId, 'false', 'analytics.orders'],
    ['generated', 'clusterName:databaseName:analytics.orders111111111111:111111111111', 'clusterName:databaseName:analytics.orders111111111111:111111111111', 'true', 'analytics.orders111111111111'],
    ['quoted components', 'clusterName:databaseName:sales team.order log:111111111111', 'sales team.order log', 'false', '"sales team"."order log"'],
  ])('revokes and drops the same %s table', async (kind, physicalId, grantName, generateSuffix, relation) => {
    const tableName = kind === 'quoted components' ? 'sales team.order log' : 'analytics.orders';
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      ...genericEvent,
      RequestType: 'Delete',
      PhysicalResourceId: physicalId,
    };

    await managePrivileges({
      clusterName,
      databaseName,
      adminUserArn,
      username: 'alice',
      tablePrivileges: [{ tableId: 'Table', tableName: grantName, actions: ['SELECT'] }],
    }, event);
    await manageTable({ ...properties, tableName: { prefix: tableName, generateSuffix } }, event);

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      `REVOKE SELECT ON ${relation} FROM alice`,
      `DROP TABLE ${relation}`,
    ]);
  });
});

describe('qualified table name comparison', () => {
  const propertiesFor = (name: string, changes: Partial<TableAndClusterProps> = {}): ResourcePropertiesType => ({
    ...resourceProperties,
    tableName: { prefix: name, generateSuffix: 'false' },
    ...changes,
  });
  const eventFor = (name: string, changes: Partial<TableAndClusterProps> = {}): AWSLambda.CloudFormationCustomResourceUpdateEvent => ({
    ...genericEvent,
    RequestType: 'Update',
    OldResourceProperties: propertiesFor(name, changes),
    PhysicalResourceId: `clusterName:databaseName:${name}:111111111111`,
  });

  test.each([
    ['Schema.orders', 'schema.orders_next', 'ALTER TABLE Schema.orders RENAME TO orders_next'],
    ['DEV.Schema.orders', 'dev.schema.orders_next', 'ALTER TABLE DEV.Schema.orders RENAME TO orders_next'],
    ['_Schema$.orders', '_schema$.orders_next', 'ALTER TABLE _Schema$.orders RENAME TO orders_next'],
  ])('renames %j to %j within the same qualifier', async (oldName, newName, statement) => {
    const event = eventFor(oldName);

    await expect(manageTable(propertiesFor(newName), event))
      .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
  });

  test.each([
    ['Schema.Orders', 'schema.orders'],
    ['public.orders', 'PUBLIC.orders'],
    ['Orders', 'orders'],
  ])('preserves %j without a redundant rename to %j', async (oldName, newName) => {
    const event = eventFor(oldName);

    await expect(manageTable(propertiesFor(newName), event))
      .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  });

  test('updates a comment without renaming an equivalent whole name', async () => {
    const event = eventFor('Schema.Orders');

    await expect(manageTable({ ...propertiesFor('schema.orders'), tableComment: 'updated' }, event))
      .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      "COMMENT ON TABLE Schema.Orders IS 'updated'",
    ]);
  });

  test.each([
    ['Ä.orders', 'ä.orders_next'],
  ])('fails changing distinct qualifiers from %j to %j before SQL', async (oldName, newName) => {
    await expect(manageTable({ ...propertiesFor(newName), tableComment: 'updated' }, eventFor(oldName)))
      .rejects.toThrow('changing the table qualifier is not supported');

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  });

  // A rollback sends the previous name as the new one, and the physical ID keeps the created name.
  test.each<[string, string, string, string[]]>([
    ['Order-Log', 'Order-Log', 'order-log', []],
    ['Sales-Team.Orders-Log', 'Sales-Team.Orders-Log', 'Sales-Team.orders-log', []],
    ['Sales-Team.Orders-Log', 'Sales-Team.orders-log', 'Sales-Team.Orders-Log', []],
    ['Sales-Team.orders', 'Sales-Team.orders', 'sales-team.orders', []],
    ['Sales-Team.orders', 'sales-team.orders', 'Sales-Team.orders', []],
    ['Sales-Team.orders', 'Sales-Team.orders', 'sales-team.orders_next', ['ALTER TABLE "Sales-Team".orders RENAME TO orders_next']],
    ['Sales-Team.orders', 'sales-team.orders_next', 'Sales-Team.orders', ['ALTER TABLE "sales-team".orders_next RENAME TO orders']],
  ])('compares quoted components ignoring letter case for a table created as %j, from %j to %j', async (created, oldName, newName, statements) => {
    const event = { ...eventFor(created), OldResourceProperties: propertiesFor(oldName) };

    await expect(manageTable(propertiesFor(newName), event))
      .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(statements);
  });

  test.each([
    ['Order-Log', 'order-log-next', 'ALTER TABLE "Order-Log" RENAME TO "order-log-next"'],
    ['order-log-next', 'order-log', 'ALTER TABLE "order-log-next" RENAME TO "order-log"'],
  ])('changes the letter case of a quoted table name created as "Order-Log" through another name, from %j to %j', async (oldName, newName, statement) => {
    const event = { ...eventFor('Order-Log'), OldResourceProperties: propertiesFor(oldName) };

    await expect(manageTable(propertiesFor(newName), event))
      .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
  });

  describe('with case-sensitive identifiers', () => {
    const caseSensitive = { caseSensitiveIdentifier: 'true' };

    test.each([
      ['Sales-Team.Orders-Log', 'Sales-Team.Orders-Log', 'Sales-Team.orders-log', 'ALTER TABLE "Sales-Team"."Orders-Log" RENAME TO "orders-log"'],
      ['Sales-Team.Orders-Log', 'Sales-Team.orders-log', 'Sales-Team.Orders-Log', 'ALTER TABLE "Sales-Team"."orders-log" RENAME TO "Orders-Log"'],
    ])('renames a quoted table name created as %j from %j to %j', async (created, oldName, newName, statement) => {
      const event = { ...eventFor(created, caseSensitive), OldResourceProperties: propertiesFor(oldName, caseSensitive) };

      await expect(manageTable(propertiesFor(newName, caseSensitive), event))
        .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
    });

    test.each([
      ['Sales-Team.orders', 'sales-team.orders'],
      ['Sales-Team.orders', 'sales-team.orders_next'],
    ])('fails changing the letter case of a quoted qualifier from %j to %j before SQL', async (oldName, newName) => {
      await expect(manageTable(propertiesFor(newName, { ...caseSensitive, tableComment: 'updated' }), eventFor(oldName, caseSensitive)))
        .rejects.toThrow('changing the table qualifier is not supported');

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
    });

    test.each([
      ['Sales-Team.orders', 'sales-team.orders'],
      ['Sales-Team.orders', 'sales-team.orders_next'],
    ])('treats the rollback to %j of a rejected change to %j as a no-op', async (original, attempted) => {
      const event = {
        ...eventFor(original, caseSensitive),
        OldResourceProperties: propertiesFor(attempted, { ...caseSensitive, tableComment: 'updated' }),
      };

      await expect(manageTable(propertiesFor(original, caseSensitive), event))
        .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });

    test.each([
      ['Schema.Orders', 'schema.orders'],
      ['Sales-Team.Orders', 'Sales-Team.orders'],
    ])('preserves %j without a redundant rename to %j', async (oldName, newName) => {
      const event = eventFor(oldName, caseSensitive);

      await expect(manageTable(propertiesFor(newName, caseSensitive), event))
        .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });

    // A rollback swaps the two property sets, so an update that turns the setting on or off and its rollback
    // each see it on one side only.
    describe('when an update turns the setting on or off', () => {
      const withColumn = { tableColumns: [...tableColumns, { name: 'col2', dataType: 'int' }] };

      test.each([
        ['sales-team.orders', 'Sales-Team.orders_next'],
        ['sales-team.orders', 'Sales-Team.orders'],
      ])('fails turning the setting on and changing the letter case of a quoted qualifier from %j to %j before SQL', async (oldName, newName) => {
        await expect(manageTable(propertiesFor(newName, { ...caseSensitive, ...withColumn }), eventFor(oldName)))
          .rejects.toThrow('changing the table qualifier is not supported');

        expect(mockExecuteStatement).not.toHaveBeenCalled();
      });

      test.each([
        ['sales-team.orders', 'Sales-Team.orders_next'],
        ['sales-team.orders', 'Sales-Team.orders'],
      ])('treats the rollback to %j of a rejected change to %j that turned the setting on as a no-op', async (original, attempted) => {
        const event = { ...eventFor(original), OldResourceProperties: propertiesFor(attempted, { ...caseSensitive, ...withColumn }) };

        await expect(manageTable(propertiesFor(original), event))
          .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

        expect(mockExecuteStatement).not.toHaveBeenCalled();
      });

      test.each<[string, string, string, Partial<TableAndClusterProps>, Partial<TableAndClusterProps>, string]>([
        ['an update turning the setting off', 'analytics.Order-Log', 'analytics.order-log', caseSensitive, {}, 'ALTER TABLE analytics."Order-Log" RENAME TO "order-log"'],
        ['its rollback', 'analytics.order-log', 'analytics.Order-Log', {}, caseSensitive, 'ALTER TABLE analytics."order-log" RENAME TO "Order-Log"'],
      ])('renames a quoted table name in %s, from %j to %j', async (_update, oldName, newName, oldChanges, newChanges, statement) => {
        const event = { ...eventFor('analytics.Order-Log'), OldResourceProperties: propertiesFor(oldName, oldChanges) };

        await expect(manageTable(propertiesFor(newName, newChanges), event))
          .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

        expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
      });

      test.each<[string, string, string, Partial<TableAndClusterProps>, Partial<TableAndClusterProps>]>([
        ['on', 'Sales-Team.Orders-Log', 'Sales-Team.Orders-Log', {}, caseSensitive],
        ['on', 'Sales-Team.orders', 'sales-team.orders', {}, caseSensitive],
        ['off', 'Sales-Team.Orders-Log', 'Sales-Team.Orders-Log', caseSensitive, {}],
      ])('runs no statement when an update only turns the setting %s, for a table created as %j and named %j', async (_setting, created, name, oldChanges, newChanges) => {
        const event = { ...eventFor(created), OldResourceProperties: propertiesFor(name, oldChanges) };

        await expect(manageTable(propertiesFor(name, newChanges), event))
          .resolves.toEqual({ PhysicalResourceId: event.PhysicalResourceId });

        expect(mockExecuteStatement).not.toHaveBeenCalled();
      });
    });
  });
});

describe('resolved table name components', () => {
  test.each([
    ['', 'false'],
    ['.orders', 'false'],
    ['dev..orders', 'true'],
    ['analytics.', 'false'],
  ])('fails Create for empty components in %j with suffix %s before SQL', async (name, generateSuffix) => {
    await expect(manageTable({
      ...resourceProperties,
      tableName: { prefix: name, generateSuffix },
      tableComment: 'daily orders',
    }, { ...genericEvent, RequestType: 'Create' })).rejects.toThrow('must not contain empty components');

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  });

  test.each([
    ['orders', ''],
    ['dev.analytics.orders', 'dev..orders'],
    ['analytics.orders', 'analytics.'],
  ])('fails Update from %j to %j before a comment writes SQL', async (oldName, newName) => {
    await expect(manageTable({
      ...resourceProperties,
      tableName: { prefix: newName, generateSuffix: 'false' },
      tableComment: 'updated',
    }, {
      ...genericEvent,
      RequestType: 'Update',
      PhysicalResourceId: `clusterName:databaseName:${oldName}:111111111111`,
      OldResourceProperties: {
        ...resourceProperties,
        tableName: { prefix: oldName, generateSuffix: 'false' },
      },
    })).rejects.toThrow(`table name ${JSON.stringify(newName)} must not contain empty components`);

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  });

  test('fails a resolved empty component at runtime after accepting the token at construction', async () => {
    const stack = new cdk.Stack();
    const cluster = new redshift.Cluster(stack, 'Cluster', {
      vpc: new ec2.Vpc(stack, 'Vpc'),
      masterUser: { masterUsername: 'admin' },
    });
    new redshift.Table(stack, 'Table', {
      cluster,
      databaseName,
      tableName: cdk.Lazy.string({ produce: () => 'analytics.' }),
      tableColumns,
    });
    const [resource] = Object.values(Template.fromStack(stack).findResources('Custom::RedshiftDatabaseQuery'));
    const props = { ...resource.Properties, clusterName, databaseName, adminUserArn };

    await expect(manageTable(props, { ...genericEvent, RequestType: 'Create' }))
      .rejects.toThrow('table name "analytics." must not contain empty components');

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  }, synthesisTimeout);

  test.each([
    ['', 'CREATE TABLE "111111111111" (col1 varchar(1))', 'clusterName:databaseName:111111111111:111111111111'],
    ['analytics.', 'CREATE TABLE analytics."111111111111" (col1 varchar(1))', 'clusterName:databaseName:analytics.111111111111:111111111111'],
  ])('creates a nonempty resolved name from prefix %j and a generated suffix', async (prefix, statement, physicalId) => {
    await expect(manageTable({
      ...resourceProperties,
      tableName: { prefix, generateSuffix: 'true' },
    }, { ...genericEvent, RequestType: 'Create' })).resolves.toEqual({ PhysicalResourceId: physicalId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([statement]);
  });

  test('renames to a nonempty leaf supplied by the generated suffix', async () => {
    await expect(manageTable({
      ...resourceProperties,
      tableName: { prefix: 'analytics.', generateSuffix: 'true' },
    }, {
      ...genericEvent,
      RequestType: 'Update',
      PhysicalResourceId: 'clusterName:databaseName:analytics.orders:111111111111',
      OldResourceProperties: {
        ...resourceProperties,
        tableName: { prefix: 'analytics.orders', generateSuffix: 'false' },
      },
    })).resolves.toEqual({ PhysicalResourceId: 'clusterName:databaseName:analytics.orders:111111111111' });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      'ALTER TABLE analytics.orders RENAME TO "111111111111"',
    ]);
  });

  test('preserves an equivalent whole name resolved from different suffix settings', async () => {
    await expect(manageTable({
      ...resourceProperties,
      tableName: { prefix: 'schema.orders111111111111', generateSuffix: 'false' },
    }, {
      ...genericEvent,
      RequestType: 'Update',
      PhysicalResourceId: 'clusterName:databaseName:Schema.Orders111111111111:111111111111',
      OldResourceProperties: {
        ...resourceProperties,
        tableName: { prefix: 'Schema.Orders', generateSuffix: 'true' },
      },
    })).resolves.toEqual({ PhysicalResourceId: 'clusterName:databaseName:Schema.Orders111111111111:111111111111' });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([]);
  });
});

describe('closed-set property validation', () => {
  const createEvent: AWSLambda.CloudFormationCustomResourceCreateEvent = {
    RequestType: 'Create',
    ...genericEvent,
  };

  // One row per refused class.
  test.each<[string, string]>([
    ['a single quote', "varchar(10) DEFAULT 'x'"],
    ['an operator', 'int DEFAULT 2*3'],
    ['a dollar sign', 'int REFERENCES my$tbl(id)'],
    ['a non-ASCII letter', 'int REFERENCES café(id)'],
    ['a tab', 'int\tNOT NULL'],
    ['a line break', 'int\nNOT NULL'],
    ['a semicolon', 'int;'],
    ['a backslash', 'int\\'],
    ['a comment marker', 'int -- note'],
    ['a leading space', ' int'],
    ['no type name', '(20)'],
    ['the empty string', ''],
    ['a top-level comma', 'int, int'],
    ['an unbalanced closing parenthesis', 'int)('],
    ['an unclosed parenthesis', 'varchar(10'],
    ['an empty double-quoted name', 'int REFERENCES ""(id)'],
    ['an unterminated double-quoted name', 'int REFERENCES "t(id)'],
    ['a backslash in a double-quoted name', 'int REFERENCES "a\\b"(id)'],
    ['a line break in a double-quoted name', 'int REFERENCES "a\nb"(id)'],
    ['a double-quoted name first', '"int"'],
    ['a semicolon between two double-quoted names', 'int REFERENCES "a";"b"'],
    ['a top-level comma after a double-quoted name', 'int REFERENCES "t"(id), int'],
  ])('fails for a data type with %s, before any statement runs', async (_label, dataType) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType }] };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(/column data type/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Match the hint at the accepted form so the echoed input alone cannot satisfy the assertion.
  test.each(["varchar(10) DEFAULT 'none'", 'int;'])('fails for data type %j with a hint at the accepted form in the error', async (dataType) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType }] };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(
      `column data type ${JSON.stringify(dataType)} is not accepted: use a type name and keyword attributes of ASCII letters, digits, _, spaces, dots, parentheses, commas and double-quoted names, such as varchar(20) NOT NULL; put a default in defaultValue`,
    );
  });

  const acceptedDataTypes = [
    'integer',
    'DOUBLE PRECISION',
    'varchar(max)',
    'varchar(20) NOT NULL',
    'decimal(10,2)',
    'NUMERIC(18, 4) NOT NULL',
    'bigint IDENTITY(1,1)',
    'int GENERATED BY DEFAULT AS IDENTITY(1,1)',
    'int REFERENCES other(id)',
    'int REFERENCES analytics.other(id)',
    'timestamp DEFAULT getdate()',
    'int DEFAULT 5',
    'character varying(10) ENCODE lzo COLLATE case_sensitive',
    'TIMESTAMP WITHOUT TIME ZONE ',
    // Inside a double-quoted name, parentheses, commas, `--` and non-ASCII letters are part of the name.
    'int REFERENCES "order-details"(id)',
    'int REFERENCES public."my table"("my id")',
    'int REFERENCES "a),b"(id)',
    'int REFERENCES "a--b"(id)',
    'int REFERENCES "café"(id)',
  ];

  test.each(acceptedDataTypes)('accepts data type %j', async (dataType) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType }] };

    await manageTable(properties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 ${dataType})`,
    }));
  });

  // Update must validate definitions and enum values before submitting SQL that uses them.
  const updateEvent: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
    RequestType: 'Update',
    OldResourceProperties: resourceProperties,
    PhysicalResourceId: physicalResourceId,
    ...genericEvent,
  };

  // A data type must be a string; a list is refused.
  test.each([
    ['', createEvent],
    [' on a column added by an update', updateEvent],
  ])('fails for a data type that is not a string%s, before any statement runs', async (_where, event) => {
    const properties = {
      ...resourceProperties,
      tableColumns: [...tableColumns, { name: 'added', dataType: ['int', 'int'] as unknown as string }],
    };

    await expect(manageTable(properties, event)).rejects.toThrow(/column data type/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Create quotes names and comments into its statements, and runs the comments after CREATE TABLE, so each is
  // checked before the first statement.
  test.each<[string, Partial<ResourcePropertiesType>, RegExp]>([
    ['a column name', { tableColumns: [{ name: ['col1'] as unknown as string, dataType: 'int' }] }, /column name \["col1"\] is not supported/],
    ['a column comment', { tableColumns: [{ name: 'col1', dataType: 'int', comment: ['x'] as unknown as string }] }, /column comment \["x"\] is not supported/],
    ['a table comment', { tableComment: { text: 'x' } as unknown as string }, /table comment \{"text":"x"\} is not supported/],
  ])('fails for %s that is not a string on create, before any statement runs', async (_label, change, refusal) => {
    await expect(manageTable({ ...resourceProperties, ...change }, createEvent)).rejects.toThrow(refusal);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('fails for a table comment that is not a string on an update that recreates the table, before any statement runs', async () => {
    const event = { ...updateEvent, OldResourceProperties: { ...resourceProperties, clusterName: 'otherClusterName' } };

    await expect(manageTable({ ...resourceProperties, tableComment: ['x'] as unknown as string }, event)).rejects.toThrow(/table comment \["x"\] is not supported/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // A default value is written as a string literal right after the data type.
  test.each<[string, string]>([
    ["it's", "'it''s'"],
    ['C:\\temp', "'C:\\\\temp'"],
    ['', "''"],
  ])('creates a column with default value %j as %s', async (defaultValue, literal) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType: 'varchar(10)', defaultValue, encoding: ColumnEncoding.LZO }] };

    await manageTable(properties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(10) DEFAULT ${literal} ENCODE LZO)`,
    }));
  });

  // An unquoted default is written as it is right after the data type.
  test.each(['5', 'getdate()', 'current_date', 'round(1.5, 0)'])('creates a column with unquoted default %j', async (defaultUnquoted) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType: 'timestamp', defaultUnquoted, encoding: ColumnEncoding.LZO }] };

    await manageTable(properties, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 timestamp DEFAULT ${defaultUnquoted} ENCODE LZO)`,
    }));
  });

  test.each<[string, Partial<Column>, string]>([
    ['a default value', { defaultValue: "it's" }, "varchar(10) DEFAULT 'it''s'"],
    ['an unquoted default', { defaultUnquoted: 'getdate()' }, 'varchar(10) DEFAULT getdate()'],
  ])('adds a column with %s', async (_label, change, definition) => {
    const properties = {
      ...resourceProperties,
      tableColumns: [...tableColumns, { name: 'added', dataType: 'varchar(10)', ...change }],
    };

    await manageTable(properties, updateEvent);

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      `ALTER TABLE ${tableNamePrefix}${stackIdTruncated} ADD added ${definition}`,
    ]);
  });

  // One row per refused class of an unquoted default.
  test.each<[string, string]>([
    ['a single quote', "to_char('x')"],
    ['a double quote', 'f("x")'],
    ['an operator', '1-1'],
    ['a dollar sign', 'a$1'],
    ['a backslash', 'a\\b'],
    ['a tab', 'a\tb'],
    ['a non-ASCII letter', 'café'],
    ['a line break', 'x\ny'],
    ['a semicolon', '1;'],
    ['a leading parenthesis', '(5)'],
    ['the empty string', ''],
    ['a top-level comma', 'a, b'],
    ['an unclosed parenthesis', 'getdate('],
  ])('fails for an unquoted default with %s, before any statement runs', async (_label, defaultUnquoted) => {
    const properties = { ...resourceProperties, tableColumns: [{ name: 'col1', dataType: 'int', defaultUnquoted }] };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(
      `column default ${JSON.stringify(defaultUnquoted)} is not accepted: use a keyword, function or number of ASCII letters, digits, _, spaces, dots, parentheses and commas, such as getdate(); put any other default in ColumnDefault.literal(...)`,
    );
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each<[string, Partial<Column>, RegExp]>([
    ['a default value that is not a string', { defaultValue: 5 as unknown as string }, /column default value 5 is not supported; expected a string/],
    ['an unquoted default that is not a string', { defaultUnquoted: 5 as unknown as string }, /column default value 5 is not supported; expected a string/],
    ['both a default value and an unquoted default', { defaultValue: '5', defaultUnquoted: '5' }, /column "added" sets two defaults; set one defaultValue/],
  ])('fails for %s, before any statement runs', async (_label, change, refusal) => {
    for (const event of [createEvent, updateEvent]) {
      mockExecuteStatement.mockClear();
      const properties = { ...resourceProperties, tableColumns: [...tableColumns, { name: 'added', dataType: 'int', ...change }] };

      await expect(manageTable(properties, event)).rejects.toThrow(refusal);
      expect(mockExecuteStatement).not.toHaveBeenCalled();
    }
  });

  // As for a data type, a default is written only when its column is created or added.
  test.each<[string, Partial<Column>, Partial<Column>]>([
    ['an addition of a default value', {}, { defaultValue: 'a' }],
    ['a change of a default value', { defaultValue: 'a' }, { defaultValue: 'b' }],
    ['a removal of a default value', { defaultValue: 'a' }, {}],
    ['an addition of an unquoted default', {}, { defaultUnquoted: '5' }],
    ['a change of an unquoted default', { defaultUnquoted: '5' }, { defaultUnquoted: 'getdate()' }],
    ['a removal of an unquoted default', { defaultUnquoted: '5' }, {}],
    ['a move from a default value to an unquoted default', { defaultValue: '5' }, { defaultUnquoted: '5' }],
  ])('runs no statement for %s of an existing column', async (_label, oldDefault, newDefault) => {
    const column = { name: 'col1', dataType: 'varchar(10)' };
    const event = { ...updateEvent, OldResourceProperties: { ...resourceProperties, tableColumns: [{ ...column, ...oldDefault }] } };

    await manageTable({ ...resourceProperties, tableColumns: [{ ...column, ...newDefault }] }, event);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // An earlier release deployed defaults inside the data type; the provider still accepts them, so the update
  // paths run as declared.
  describe('a stored column with a DEFAULT in its data type', () => {
    const stored = { ...resourceProperties, tableColumns: [{ id: 'n', name: 'n', dataType: 'int DEFAULT 5' }, { id: 'o', name: 'o', dataType: 'int' }] };
    const added = { ...stored, tableColumns: [...stored.tableColumns, { id: 'a', name: 'added', dataType: 'int' }] };
    const table = `${tableNamePrefix}${stackIdTruncated}`;

    test.each<[string, ResourcePropertiesType, ResourcePropertiesType, string[]]>([
      ['an update that adds a column', stored, added, [`ALTER TABLE ${table} ADD added int`]],
      ['the rollback of that update', added, stored, [`ALTER TABLE ${table} DROP COLUMN added`]],
      ['a removal of that column with an id change of another column', stored, { ...stored, tableColumns: [{ id: 'o2', name: 'o', dataType: 'int' }] },
        [`ALTER TABLE ${table} DROP COLUMN n`, `ALTER TABLE ${table} DROP COLUMN o`, `ALTER TABLE ${table} ADD o int`]],
    ])('runs %s', async (_label, old, next, expectedSql) => {
      await manageTable(next, { ...updateEvent, OldResourceProperties: old });

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
    });
  });

  test('fails for a distribution style outside the enum on an update that adds one, before any statement runs', async () => {
    const properties = { ...resourceProperties, distStyle: 'BOGUS' as TableDistStyle };

    await expect(manageTable(properties, updateEvent)).rejects.toThrow(/distribution style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Adding a style re-creates the table, so this update replaces an existing style, which `updateTable`
  // writes as `ALTER DISTSTYLE`.
  test('fails for a distribution style outside the enum on an update that changes one, before any statement runs', async () => {
    const event = {
      ...updateEvent,
      OldResourceProperties: { ...resourceProperties, distStyle: TableDistStyle.EVEN },
    };
    const properties = { ...resourceProperties, distStyle: 'BOGUS' as TableDistStyle };

    await expect(manageTable(properties, event)).rejects.toThrow(/distribution style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // `updateTable` writes no statement for an unrecognised sort style, so only the error is asserted.
  test('fails for a sort style outside the enum on update', async () => {
    const properties = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', sortKey: true }],
      sortStyle: 'BOGUS' as TableSortStyle,
    };

    await expect(manageTable(properties, updateEvent)).rejects.toThrow(/sort style/);
  });

  // `dropTable` writes no column definition and checks none, so a table whose deployed `dataType` is now
  // refused can still be removed without editing the app first.
  test('drops the table on delete even when a column data type would be rejected', async () => {
    const event: AWSLambda.CloudFormationCustomResourceDeleteEvent = {
      RequestType: 'Delete',
      PhysicalResourceId: physicalResourceId,
      ...genericEvent,
    };
    const properties = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: "VARCHAR(20) DEFAULT 'C:\\temp'" }],
    };

    await manageTable(properties, event);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `DROP TABLE ${tableNamePrefix}${stackIdTruncated}`,
    }));
  });

  test.each(['PLAIN', 'BOGUS', 'moſtly8'])('fails for column encoding %j, before any statement runs', async (encoding) => {
    const properties = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: encoding as ColumnEncoding }],
    };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(/column encoding/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // An empty or null encoding is unset, as it is on update, so the column gets no ENCODE clause.
  test.each(['', null])('creates a column whose encoding is %j without an ENCODE clause', async (encoding) => {
    const properties = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: encoding as unknown as ColumnEncoding }],
    };

    await manageTable(properties, createEvent);

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} (col1 varchar(1))`,
    ]);
  });

  test.each(['RANDOM', 'BOGUS', 'even ', ''])('fails for distribution style %j, before any statement runs', async (distStyle) => {
    const properties = { ...resourceProperties, distStyle: distStyle as TableDistStyle };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(/distribution style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each(['LINEAR', 'BOGUS', 'ınterleaved', ''])('fails for sort style %j, before any statement runs', async (sortStyle) => {
    const properties = { ...resourceProperties, sortStyle: sortStyle as TableSortStyle };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(/sort style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // `createTable` writes the sort style only when a column is a sort key.
  test('fails for a sort style outside the enum on a table with a sort key, before any statement runs', async () => {
    const properties = {
      ...resourceProperties,
      tableColumns: [{ name: 'col1', dataType: 'varchar(1)', sortKey: true }],
      sortStyle: 'BOGUS' as TableSortStyle,
    };

    await expect(manageTable(properties, createEvent)).rejects.toThrow(/sort style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // SQL keywords ignore letter case, so each spelling names its member and the statement carries the member.
  // validate.test.ts pins each allowlist to its enum, so one spelling per statement covers the rest.
  test.each<[string, string, Partial<ResourcePropertiesType>, string]>([
    ['zStd', 'ZSTD', { tableColumns: [{ name: 'col1', dataType: 'varchar(1)', encoding: 'zStd' as ColumnEncoding }] }, '(col1 varchar(1) ENCODE ZSTD)'],
    ['even', 'EVEN', { distStyle: 'even' as TableDistStyle }, '(col1 varchar(1)) DISTSTYLE EVEN'],
    ['Interleaved', 'INTERLEAVED', { tableColumns: [{ name: 'col1', dataType: 'varchar(1)', sortKey: true }], sortStyle: 'Interleaved' as TableSortStyle }, '(col1 varchar(1)) INTERLEAVED SORTKEY(col1)'],
  ])('accepts %j as %s', async (_spelling, _member, change, statementTail) => {
    await manageTable({ ...resourceProperties, ...change }, createEvent);

    expect(mockExecuteStatement).toHaveBeenCalledWith(expect.objectContaining({
      Sql: `CREATE TABLE ${tableNamePrefix}${stackIdTruncated} ${statementTail}`,
    }));
  });
});

describe('letter case of enum values', () => {
  // SQL keywords ignore letter case, so the table already has the style or encoding in its canonical spelling.
  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>]>([
    ['distribution style', { distStyle: TableDistStyle.EVEN }, { distStyle: 'even' as TableDistStyle }],
    ['sort style', { tableColumns: sortKeyColumns, sortStyle: TableSortStyle.COMPOUND }, { tableColumns: sortKeyColumns, sortStyle: 'compound' as TableSortStyle }],
    ['column encoding', withEncoding(ColumnEncoding.ZSTD), withEncoding('zstd')],
  ])('emits no statement for a letter-case change of the %s', async (_label, next, current) => {
    await manageTable({ ...resourceProperties, ...next }, updateFrom(current));

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, string[]]>([
    ['distribution style', { distStyle: 'all' as TableDistStyle }, { distStyle: TableDistStyle.EVEN }, [`ALTER TABLE ${generatedTableName} ALTER DISTSTYLE ALL`]],
    ['sort style', { tableColumns: sortKeyColumns, sortStyle: 'compound' as TableSortStyle }, { tableColumns: sortKeyColumns }, [`ALTER TABLE ${generatedTableName} ALTER COMPOUND SORTKEY(col1)`]],
    ['column encoding', withEncoding('zstd'), withEncoding(ColumnEncoding.RAW), [`ALTER TABLE ${generatedTableName} ALTER COLUMN col1 ENCODE ZSTD`]],
  ])('emits the canonical spelling of a changed %s', async (_label, next, current, expectedSql) => {
    await manageTable({ ...resourceProperties, ...next }, updateFrom(current));

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
  });

  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, string[]]>([
    ['column addition', { distStyle: TableDistStyle.EVEN, tableColumns: [...tableColumns, noteColumn] }, { distStyle: 'even' as TableDistStyle }, [
      `ALTER TABLE ${generatedTableName} ADD note int`,
    ]],
    ['column id change', { distStyle: TableDistStyle.EVEN, tableColumns: [idColumn, changedValColumn] }, { distStyle: 'even' as TableDistStyle, tableColumns: [idColumn, valColumn] }, [
      `ALTER TABLE ${generatedTableName} DROP COLUMN val`,
      `ALTER TABLE ${generatedTableName} ADD val varchar(20)`,
    ]],
  ])('runs only the column statements of a distribution style correction with a %s', async (_label, next, current, expectedSql) => {
    await manageTable({ ...resourceProperties, ...next }, updateFrom(current));

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
  });
});

describe('rollback of a refused update', () => {
  // CloudFormation rolls back a failed update by sending the previous properties as the new ones and the
  // refused ones as the old ones.
  const refusedDefault = "varchar(20) DEFAULT 'C:\\temp'";
  const renamedValColumn = { ...valColumn, name: 'val_old' };

  // Undoing a refused update, which changed nothing, by dropping a column whose name it keeps would drop the
  // column that holds the data, so that rollback is refused before any statement runs.
  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>]>([
    ['column id change that keeps the name', { tableColumns: [idColumn, valColumn] }, { tableColumns: [idColumn, { ...changedValColumn, dataType: refusedDefault }] }],
    ['rename that gives the name to a new column', { tableColumns: [idColumn, valColumn] }, { tableColumns: [idColumn, renamedValColumn, { ...changedValColumn, dataType: refusedDefault }] }],
    ['column id change with a refused distribution style', { distStyle: TableDistStyle.EVEN, tableColumns: [idColumn, valColumn] }, { distStyle: 'BOGUS' as TableDistStyle, tableColumns: [idColumn, changedValColumn] }],
    ['column id change with a refused column encoding', { tableColumns: [idColumn, valColumn] }, { tableColumns: [{ ...idColumn, encoding: 'BOGUS' as ColumnEncoding }, changedValColumn] }],
    ['rename that gives the name to a new column, with a refused column encoding', { tableColumns: [idColumn, valColumn] }, { tableColumns: [{ ...idColumn, encoding: 'BOGUS' as ColumnEncoding }, renamedValColumn, changedValColumn] }],
    ['rename that gives the name to a new column, with a column comment that is not a string', { tableColumns: [idColumn, valColumn] }, { tableColumns: [{ ...idColumn, comment: ['note'] as unknown as string }, renamedValColumn, changedValColumn] }],
    ['column id change with a table comment that is not a string', { tableColumns: [idColumn, valColumn] }, { tableComment: { text: 'note' } as unknown as string, tableColumns: [idColumn, changedValColumn] }],
    ['rename by letter case only, without column ids', { useColumnIds: false, tableColumns: [idColumn, valColumn] }, { useColumnIds: false, tableColumns: [idColumn, { ...valColumn, name: 'Val', dataType: refusedDefault }] }],
    ['rename that gives the name in other letter case to a new column', { tableColumns: [idColumn, valColumn] }, { tableColumns: [idColumn, renamedValColumn, { ...changedValColumn, name: 'VAL', dataType: refusedDefault }] }],
    ['rename of a quoted name by letter case only that also turns case-sensitive names on',
      { useColumnIds: false, tableColumns: [idColumn, { ...valColumn, name: 'my v' }] },
      { useColumnIds: false, caseSensitiveIdentifier: 'true', tableColumns: [idColumn, { ...valColumn, name: 'my V', dataType: refusedDefault }] }],
    ['rename of a quoted name to lower case only that also turns case-sensitive names on',
      { useColumnIds: false, tableColumns: [idColumn, { ...valColumn, name: 'my V' }] },
      { useColumnIds: false, caseSensitiveIdentifier: 'true', tableColumns: [idColumn, { ...valColumn, name: 'my v', dataType: refusedDefault }] }],
  ])('fails the rollback of a refused update with a %s, before any statement runs', async (_label, restored, refused) => {
    await expect(manageTable({ ...resourceProperties, ...refused }, updateFrom(restored))).rejects.toThrow(RefusedValueError);

    await expect(manageTable({ ...resourceProperties, ...restored }, updateFrom(refused)))
      .rejects.toThrow(droppedNameRefusal('[^"]+'));
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Outside those shapes, the rollback runs the ordinary plan back to the previous properties.
  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, string[]]>([
    ['column addition', { tableColumns }, { tableColumns: [...tableColumns, { name: 'note', dataType: refusedDefault }] },
      [`ALTER TABLE ${generatedTableName} DROP COLUMN note`]],
    ['column encoding', withEncoding(ColumnEncoding.RAW), withEncoding('BOGUS'),
      [`ALTER TABLE ${generatedTableName} ALTER COLUMN col1 ENCODE RAW`]],
    ['distribution style', { distStyle: TableDistStyle.EVEN }, { distStyle: 'BOGUS' as TableDistStyle },
      [`ALTER TABLE ${generatedTableName} ALTER DISTSTYLE EVEN`]],
    ['sort style', { tableColumns: sortKeyColumns, sortStyle: TableSortStyle.COMPOUND }, { tableColumns: sortKeyColumns, sortStyle: 'BOGUS' as TableSortStyle },
      [`ALTER TABLE ${generatedTableName} ALTER COMPOUND SORTKEY(col1)`]],
    ['sort style that removes a column', { tableColumns: [...tableColumns, noteColumn] }, { sortStyle: 'BOGUS' as TableSortStyle },
      [`ALTER TABLE ${generatedTableName} ADD note int`, `ALTER TABLE ${generatedTableName} ALTER SORTKEY AUTO`]],
    ['distribution style addition', {}, { distStyle: 'BOGUS' as TableDistStyle },
      [`CREATE TABLE ${generatedTableName} (col1 varchar(1))`]],
    ['replacement', { tableColumns }, { clusterName: 'otherClusterName', tableColumns: [...tableColumns, { name: 'note', dataType: refusedDefault }] },
      [`CREATE TABLE ${generatedTableName} (col1 varchar(1))`]],
    ['column addition with a refused column encoding', {}, { tableColumns: [{ ...tableColumns[0], encoding: 'BOGUS' as ColumnEncoding }, noteColumn] },
      [`ALTER TABLE ${generatedTableName} DROP COLUMN note`, `ALTER TABLE ${generatedTableName} ALTER COLUMN col1 ENCODE AUTO`]],
  ])('runs the ordinary plan for the rollback of a refused %s', async (_label, restored, refused, expectedSql) => {
    await expect(manageTable({ ...resourceProperties, ...refused }, updateFrom(restored))).rejects.toThrow(RefusedValueError);

    await expect(manageTable({ ...resourceProperties, ...restored }, updateFrom(refused)))
      .resolves.toEqual({ PhysicalResourceId: physicalResourceId });
    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
  });

  test('fails for a refused update even when its previous properties would be refused too', async () => {
    const properties = { ...resourceProperties, sortStyle: 'BOGUS' as TableSortStyle };

    await expect(manageTable(properties, updateFrom({ distStyle: 'BOGUS' as TableDistStyle }))).rejects.toThrow(/sort style/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // The reverse plan is checked before any statement, so an error other than a refusal fails the update.
  test('fails for an update whose reverse fails for a reason other than a refused value, before any statement runs', async () => {
    const properties = { ...resourceProperties, clusterName: 'otherClusterName' };

    await expect(manageTable(properties, updateFrom({ tableColumns: {} as unknown as Column[] }))).rejects.toThrow(TypeError);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test('still drops and adds a column whose id changes when both definitions are accepted', async () => {
    const properties = { ...resourceProperties, tableColumns: [idColumn, { ...changedValColumn, dataType: 'varchar(30)' }] };

    await manageTable(properties, updateFrom({ tableColumns: [idColumn, valColumn] }));

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual([
      `ALTER TABLE ${generatedTableName} DROP COLUMN val`,
      `ALTER TABLE ${generatedTableName} ADD val varchar(30)`,
    ]);
  });
});

describe('string values introduced by an update', () => {
  // The update quotes each of these into a statement, so a value of another JSON type is refused. CloudFormation
  // delivers numbers and booleans as strings, so a list or a map is the shape that can arrive.
  test.each<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, RegExp]>([
    ['a table comment', {}, { tableComment: { text: 'changed' } as unknown as string }, /table comment \{"text":"changed"\} is not supported/],
    ['a column comment', {}, { tableColumns: [{ ...tableColumns[0], comment: ['changed'] as unknown as string }] }, /column comment \["changed"\] is not supported/],
    ['an added column name', {}, { tableColumns: [...tableColumns, { name: ['added'] as unknown as string, dataType: 'int' }] }, /column name \["added"\] is not supported/],
    ['a renamed column name', { tableColumns: [idColumn, valColumn] }, { tableColumns: [idColumn, { ...valColumn, name: ['value'] as unknown as string }] }, /column name \["value"\] is not supported/],
  ])('fails for %s that is not a string, before any statement runs', async (_label, old, next, refusal) => {
    await expect(manageTable({ ...resourceProperties, ...next }, updateFrom(old))).rejects.toThrow(refusal);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });
});

describe('validation of emitted column values', () => {
  const legacyColumn: Column = {
    id: 'status',
    name: 'status',
    dataType: "varchar(20) DEFAULT 'C:\\temp'",
    encoding: ColumnEncoding.RAW,
  };
  const properties: ResourcePropertiesType = {
    ...resourceProperties,
    tableName: { prefix: 'orders', generateSuffix: 'false' },
    tableColumns: [legacyColumn],
  };
  const updateEvent: AWSLambda.CloudFormationCustomResourceUpdateEvent = {
    ...genericEvent,
    RequestType: 'Update',
    PhysicalResourceId: 'clusterName:databaseName:orders:111111111111',
    OldResourceProperties: properties,
  };

  const inPlaceCases: Array<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, string[]]> = [
    ['table comment', {}, { tableComment: 'changed' }, ["COMMENT ON TABLE orders IS 'changed'"]],
    ['column comment', {}, { tableColumns: [{ ...legacyColumn, comment: 'changed' }] }, ["COMMENT ON COLUMN orders.status IS 'changed'"]],
    ['same-ID column rename', {}, { tableColumns: [{ ...legacyColumn, name: 'state' }] }, ['ALTER TABLE orders RENAME COLUMN status TO state']],
    ['table rename', {}, { tableName: { prefix: 'orders_next', generateSuffix: 'false' } }, ['ALTER TABLE orders RENAME TO orders_next']],
    ['encoding change', {}, { tableColumns: [{ ...legacyColumn, encoding: ColumnEncoding.ZSTD }] }, ['ALTER TABLE orders ALTER COLUMN status ENCODE ZSTD']],
    ['encoding removal', {}, { tableColumns: [{ ...legacyColumn, encoding: undefined }] }, ['ALTER TABLE orders ALTER COLUMN status ENCODE AUTO']],
    ['missing old ID with the same name', { tableColumns: [{ ...legacyColumn, id: undefined }] }, {}, []],
    ['distribution change', { distStyle: TableDistStyle.EVEN }, { distStyle: TableDistStyle.ALL }, ['ALTER TABLE orders ALTER DISTSTYLE ALL']],
    ['distribution key', {}, { tableColumns: [{ ...legacyColumn, distKey: true }] }, ['ALTER TABLE orders ALTER DISTSTYLE KEY DISTKEY status']],
    ['compound sort key', {}, { sortStyle: TableSortStyle.COMPOUND, tableColumns: [{ ...legacyColumn, sortKey: true }] }, ['ALTER TABLE orders ALTER COMPOUND SORTKEY(status)']],
  ];

  test.each(inPlaceCases)('allows %s without emitting the legacy definition', async (_label, oldChanges, newChanges, expectedSql) => {
    await manageTable({ ...properties, ...newChanges }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, ...oldChanges },
    });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
  });

  // Updates of a table whose stored definition an earlier release accepted and the checks now refuse run as
  // declared. An in-place definition change runs no statement, so the column keeps its deployed definition.
  const corrected: Column = { ...legacyColumn, dataType: 'varchar(20)' };
  const retained: Column = { name: 'retained', dataType: 'integer' };
  const sortedLegacyColumns = [{ ...legacyColumn, sortKey: true }];
  const interleaved: ResourcePropertiesType = { ...properties, sortStyle: TableSortStyle.INTERLEAVED, tableColumns: sortedLegacyColumns };
  const compound: ResourcePropertiesType = { ...properties, sortStyle: TableSortStyle.COMPOUND, tableColumns: sortedLegacyColumns };

  test.each<[string, ResourcePropertiesType, ResourcePropertiesType, string[]]>([
    ['the correction alone', properties, { ...properties, tableColumns: [corrected] }, []],
    ['the correction of an INTERLEAVED sort-key column', interleaved, { ...interleaved, tableColumns: [{ ...corrected, sortKey: true }] }, []],
    ['the correction of a COMPOUND sort-key column', compound, { ...compound, tableColumns: [{ ...corrected, sortKey: true }] }, []],
    ['the correction with an added column and a table comment', properties, { ...properties, tableComment: 'changed', tableColumns: [corrected, { name: 'added', dataType: 'integer' }] },
      ['ALTER TABLE orders ADD added integer', "COMMENT ON TABLE orders IS 'changed'"]],
    ['the removal of that column', { ...properties, tableColumns: [legacyColumn, retained] }, { ...properties, tableColumns: [retained] },
      ['ALTER TABLE orders DROP COLUMN status']],
    ['the removal of a column whose stored type starts with a parenthesis', { ...properties, tableColumns: [{ ...legacyColumn, dataType: '(int)' }, retained] }, { ...properties, tableColumns: [retained] },
      ['ALTER TABLE orders DROP COLUMN status']],
    ['the correction with a move of the sort style from INTERLEAVED to COMPOUND', interleaved, { ...interleaved, sortStyle: TableSortStyle.COMPOUND, tableColumns: [{ ...corrected, sortKey: true }] },
      ['ALTER TABLE orders ALTER COMPOUND SORTKEY(status)']],
    ['the correction with a move of the sort style from INTERLEAVED to AUTO', interleaved, { ...interleaved, sortStyle: TableSortStyle.AUTO, tableColumns: [corrected] },
      ['ALTER TABLE orders ALTER SORTKEY AUTO']],
    ['the correction with a move to another cluster', properties, { ...properties, clusterName: 'othercluster', tableColumns: [corrected] },
      ['CREATE TABLE orders (status varchar(20) ENCODE RAW)']],
    ['the correction with a move to another database', properties, { ...properties, databaseName: 'otherdatabase', tableColumns: [corrected] },
      ['CREATE TABLE orders (status varchar(20) ENCODE RAW)']],
    ['the correction with a move to another cluster and an id change of that column', properties, { ...properties, clusterName: 'othercluster', tableColumns: [{ ...corrected, id: 'status2' }] },
      ['CREATE TABLE orders (status varchar(20) ENCODE RAW)']],
  ])('runs the statements of %s for a table whose stored definition is refused', async (_label, stored, next, expectedSql) => {
    await expect(manageTable(next, { ...updateEvent, OldResourceProperties: stored }))
      .resolves.toEqual({ PhysicalResourceId: updateEvent.PhysicalResourceId });

    expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
  });

  // No statement carries an in-place definition change, so it is not checked.
  test('sends no statement for an in-place change of a column to a definition the checks refuse', async () => {
    await expect(manageTable({ ...properties, tableColumns: [{ ...retained, dataType: legacyColumn.dataType }] }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableColumns: [retained] },
    })).resolves.toEqual({ PhysicalResourceId: updateEvent.PhysicalResourceId });

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Undoing these would re-add the column with its refused definition, and they drop a column whose name they keep.
  const other: Column = { id: 'other', name: 'other', dataType: 'integer' };
  test.each<[string, ResourcePropertiesType, ResourcePropertiesType]>([
    ['the correction with an id change of that column', properties, { ...properties, tableColumns: [{ ...corrected, id: 'status2' }] }],
    ['the removal of that column with an id change of another column', { ...properties, tableColumns: [legacyColumn, other] }, { ...properties, tableColumns: [{ ...other, id: 'other2' }] }],
    // The construct uses the name as the id when none is given, so a rename by letter case changes the id too.
    ['the removal of that column with a rename of another column by letter case only', { ...properties, tableColumns: [legacyColumn, other] }, { ...properties, tableColumns: [{ ...other, id: 'Other', name: 'Other' }] }],
  ])('fails %s for a table whose stored definition is refused, before any statement runs', async (_label, stored, next) => {
    await expect(manageTable(next, { ...updateEvent, OldResourceProperties: stored }))
      .rejects.toThrow(droppedNameRefusal('(status|other)'));

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // Names are folded whatever the case setting, so `my V` keeps the name of `my v`.
  test('fails a rename of that column by letter case only on a case-sensitive table, before any statement runs', async () => {
    const stored = { ...properties, caseSensitiveIdentifier: 'true', tableColumns: [{ ...legacyColumn, id: 'my v', name: 'my v' }] };
    const next = { ...properties, caseSensitiveIdentifier: 'true', tableColumns: [{ id: 'my V', name: 'my V', dataType: 'integer' }] };

    await expect(manageTable(next, { ...updateEvent, OldResourceProperties: stored })).rejects.toThrow(droppedNameRefusal('my v'));
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // CloudFormation rolls back by sending the stored properties as the new ones, so these undo steps need the refused
  // definition again.
  test.each<[string, ResourcePropertiesType, ResourcePropertiesType]>([
    ['a removal of that column', { ...properties, tableColumns: [legacyColumn, retained] }, { ...properties, tableColumns: [retained] }],
    ['a move to another cluster', properties, { ...properties, clusterName: 'othercluster', tableColumns: [corrected] }],
    ['a move to another database', properties, { ...properties, databaseName: 'otherdatabase', tableColumns: [corrected] }],
    ['a move of the sort style away from INTERLEAVED', interleaved, { ...interleaved, sortStyle: TableSortStyle.COMPOUND, tableColumns: [{ ...corrected, sortKey: true }] }],
    ['a rename of that column that changes its id', properties, { ...properties, tableColumns: [{ ...corrected, id: 'state', name: 'state' }] }],
    ['a change of the sort keys of an INTERLEAVED table',
      { ...interleaved, tableColumns: [...sortedLegacyColumns, retained] },
      { ...interleaved, tableColumns: [corrected, { ...retained, sortKey: true }] }],
    ['a setting of the distribution style', properties, { ...properties, distStyle: TableDistStyle.EVEN, tableColumns: [corrected] }],
    ['an unsetting of the distribution style', { ...properties, distStyle: TableDistStyle.EVEN }, { ...properties, distStyle: undefined, tableColumns: [corrected] }],
    ['a refused correction with an id change of that column', properties, { ...properties, tableColumns: [{ ...corrected, id: 'status2' }] }],
    ['a refused removal of that column with a rename of another column by letter case only', { ...properties, tableColumns: [legacyColumn, other] }, { ...properties, tableColumns: [{ ...other, id: 'Other', name: 'Other' }] }],
  ])('fails the rollback of %s for a table whose stored definition is refused, before any statement runs', async (_label, stored, deployed) => {
    await expect(manageTable(stored, { ...updateEvent, OldResourceProperties: deployed }))
      .rejects.toThrow(/column data type "varchar\(20\) DEFAULT 'C:\\\\temp'" is not accepted/);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  test.each(['BOGUS', 'PLAIN'])('fails for emitted encoding %j before a queued ADD runs', async (encoding) => {
    const changed = {
      ...properties,
      tableColumns: [
        { ...legacyColumn, encoding: encoding as ColumnEncoding },
        { id: 'added', name: 'added', dataType: 'integer' },
      ],
    };

    await expect(manageTable(changed, updateEvent)).rejects.toThrow(/column encoding/);
    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // The encoding statement matches columns by name. When two columns swap names, it carries the encoding of the
  // column that now has the name, which is unchanged for that column's id, so the statement's own check is what
  // refuses a stored encoding outside the enum.
  test('fails for a stored encoding that a name swap emits for the other column, before any statement runs', async () => {
    const first = { id: 'first', name: 'first', dataType: 'integer', encoding: ColumnEncoding.RAW };
    const second = { id: 'second', name: 'second', dataType: 'integer', encoding: 'BOGUS' as ColumnEncoding };

    await expect(manageTable({
      ...properties,
      tableColumns: [{ ...first, name: 'second' }, { ...second, name: 'first' }],
    }, {
      ...updateEvent,
      OldResourceProperties: { ...properties, tableColumns: [first, second] },
    })).rejects.toThrow(/column encoding "BOGUS" is not supported/);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  // ADD does not emit an added column's encoding or comment, but both are stored, so they are checked as on create.
  test.each<[string, Partial<Column>, RegExp]>([
    ['an encoding outside the enum', { encoding: 'BOGUS' as ColumnEncoding }, /column encoding "BOGUS" is not supported/],
    ['a comment that is not a string', { comment: ['x'] as unknown as string }, /column comment \["x"\] is not supported/],
  ])('fails for an added column with %s, before any statement runs', async (_label, change, refusal) => {
    await expect(manageTable({
      ...properties,
      tableColumns: [...properties.tableColumns, { name: 'added', dataType: 'integer', ...change }],
    }, updateEvent)).rejects.toThrow(refusal);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  const additionCases: Array<[string, boolean, Column, Column, string[]]> = [
    ['new ID with the same name', true, { id: 'old', name: 'value', dataType: 'integer' }, { id: 'new', name: 'value', dataType: 'integer' }, ['ALTER TABLE orders DROP COLUMN value', 'ALTER TABLE orders ADD value integer']],
    ['rename without IDs enabled', false, { id: 'same', name: 'value', dataType: 'integer' }, { id: 'same', name: 'renamed', dataType: 'integer' }, ['ALTER TABLE orders DROP COLUMN value', 'ALTER TABLE orders ADD renamed integer']],
    ['rename with a missing old ID', true, { name: 'value', dataType: 'integer' }, { id: 'new', name: 'renamed', dataType: 'integer' }, ['ALTER TABLE orders DROP COLUMN value', 'ALTER TABLE orders ADD renamed integer']],
  ];

  describe.each(additionCases)('ADD selected by %s', (_label, useColumnIds, oldColumn, newColumn, expectedSql) => {
    test('emits the selected definition even when its dataType equals the old one', async () => {
      await manageTable({ ...properties, useColumnIds, tableColumns: [newColumn] }, {
        ...updateEvent,
        OldResourceProperties: { ...properties, useColumnIds, tableColumns: [oldColumn] },
      });

      expect(mockExecuteStatement.mock.calls.map(([input]) => input.Sql)).toEqual(expectedSql);
    });

    test.each(['int, int', "varchar(20) DEFAULT 'C:\\temp'"])('fails for emitted definition %j even when it equals the old one', async (dataType) => {
      await expect(manageTable({
        ...properties, useColumnIds, tableColumns: [{ ...newColumn, dataType }],
      }, {
        ...updateEvent,
        OldResourceProperties: { ...properties, useColumnIds, tableColumns: [{ ...oldColumn, dataType }] },
      })).rejects.toThrow(/column data type/);
      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });
  });

  test('fails for a mixed invalid addition before any removal, valid addition or comment runs', async () => {
    await expect(manageTable({
      ...properties,
      tableComment: 'changed',
      tableColumns: [{ name: 'added', dataType: 'integer' }, { name: 'invalid', dataType: 'int, int' }],
    }, updateEvent)).rejects.toThrow(/column data type/);

    expect(mockExecuteStatement).not.toHaveBeenCalled();
  });

  const replacementCases: Array<[string, Partial<ResourcePropertiesType>, Partial<ResourcePropertiesType>, Partial<Column>]> = [
    ['cluster change', {}, { clusterName: 'othercluster' }, {}],
    ['database change', {}, { databaseName: 'otherdatabase' }, {}],
    ['distribution style added', {}, { distStyle: TableDistStyle.EVEN }, {}],
    ['distribution style removed', { distStyle: TableDistStyle.EVEN }, { distStyle: undefined }, {}],
    ['interleaved style', {}, { sortStyle: TableSortStyle.INTERLEAVED }, {}],
    ['interleaved keys changed', { sortStyle: TableSortStyle.INTERLEAVED }, { sortStyle: TableSortStyle.INTERLEAVED }, { sortKey: true }],
  ];

  describe.each(replacementCases)('Create reached by %s', (_label, oldChanges, newChanges, columnChanges) => {
    test.each<[string, Column, RegExp]>([
      ['quoted default', legacyColumn, /column data type/],
      ['malformed definition', { ...legacyColumn, dataType: 'int, int' }, /column data type/],
      ['invalid encoding', { ...legacyColumn, dataType: 'integer', encoding: 'BOGUS' as ColumnEncoding }, /column encoding/],
    ])('fails for an unchanged %s before replacement SQL', async (_kind, column, expectedError) => {
      await expect(manageTable({
        ...properties, ...newChanges, tableColumns: [{ ...column, ...columnChanges }],
      }, {
        ...updateEvent,
        OldResourceProperties: { ...properties, ...oldChanges, tableColumns: [column] },
      })).rejects.toThrow(expectedError);

      expect(mockExecuteStatement).not.toHaveBeenCalled();
    });
  });
});
