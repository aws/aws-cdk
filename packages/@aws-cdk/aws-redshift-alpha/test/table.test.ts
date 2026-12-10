import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';

import { REDSHIFT_COLUMN_ID } from 'aws-cdk-lib/cx-api';
import * as redshift from '../lib';
import { validateColumnDefinition } from '../lib/private/database-query-provider/validate';

function errorMessage(action: () => void): string {
  try {
    action();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected an error');
}

describe('cluster table', () => {
  const tableName = 'tableName';
  const tableColumns: redshift.Column[] = [
    { name: 'col1', dataType: 'varchar(4)' },
    { name: 'col2', dataType: 'float' },
  ];

  let stack: cdk.Stack;
  let vpc: ec2.Vpc;
  let cluster: redshift.ICluster;
  let databaseOptions: redshift.DatabaseOptions;

  beforeEach(() => {
    stack = new cdk.Stack();
    vpc = new ec2.Vpc(stack, 'VPC');
    cluster = new redshift.Cluster(stack, 'Cluster', {
      vpc: vpc,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PUBLIC,
      },
      masterUser: {
        masterUsername: 'admin',
      },
      publiclyAccessible: true,
    });
    databaseOptions = {
      cluster: cluster,
      databaseName: 'databaseName',
    };
  });

  it('creates using custom resource', () => {
    new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableColumns,
    });

    Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
      tableName: {
        prefix: 'Table',
        generateSuffix: 'true',
      },
      tableColumns,
    });
  });

  it('tableName property is pulled from custom resource', () => {
    const table = new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableColumns,
    });

    expect(stack.resolve(table.tableName)).toStrictEqual({
      Ref: 'Table7ABB320E',
    });
  });

  it('uses table name when provided', () => {
    new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableName,
      tableColumns,
    });

    Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
      tableName: {
        prefix: tableName,
        generateSuffix: 'false',
      },
    });
  });

  it('can import from name and columns', () => {
    const table = redshift.Table.fromTableAttributes(stack, 'Table', {
      tableName,
      tableColumns,
      cluster,
      databaseName: 'databaseName',
    });

    expect(table.tableName).toBe(tableName);
    expect(table.tableColumns).toStrictEqual(tableColumns);
    expect(table.cluster).toBe(cluster);
    expect(table.databaseName).toBe('databaseName');
  });

  it('grant adds privileges to user', () => {
    const user = redshift.User.fromUserAttributes(stack, 'User', {
      ...databaseOptions,
      username: 'username',
      password: cdk.SecretValue.unsafePlainText('INSECURE_NOT_FOR_PRODUCTION'),
    });
    const table = redshift.Table.fromTableAttributes(stack, 'Table', {
      tableName,
      tableColumns,
      cluster,
      databaseName: 'databaseName',
    });

    table.grant(user, redshift.TableAction.INSERT);

    Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
      handler: 'user-table-privileges',
    });
  });

  it('retains table on deletion by default', () => {
    new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableColumns,
    });

    Template.fromStack(stack).hasResource('Custom::RedshiftDatabaseQuery', {
      Properties: {
        handler: 'table',
      },
      DeletionPolicy: 'Retain',
    });
  });

  it('destroys table on deletion if requested', () => {
    const table = new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableColumns,
    });

    table.applyRemovalPolicy(cdk.RemovalPolicy.DESTROY);

    Template.fromStack(stack).hasResource('Custom::RedshiftDatabaseQuery', {
      Properties: {
        handler: 'table',
      },
      DeletionPolicy: 'Delete',
    });
  });

  describe('columnId', () => {
    it('throws if column ids are not unique', async () => {
      const updatedTableColumns: redshift.Column[] = [
        { id: 'col1', name: 'col1', dataType: 'varchar(4)' },
        { id: 'col1', name: 'col2', dataType: 'float' },
      ];

      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: updatedTableColumns,
      }),
      ).toThrow("Column id 'col1' is not unique.");
    });

    it('populates column id if no id provided', () => {
      const updatedTableColumns: redshift.Column[] = [
        { id: 'col1', name: 'col1', dataType: 'varchar(4)' },
        { name: 'col2', dataType: 'float' },
      ];

      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: updatedTableColumns,
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [
          { id: 'col1', name: 'col1', dataType: 'varchar(4)' },
          { id: 'col2', name: 'col2', dataType: 'float' },
        ],
      });
    });
  });

  describe('@aws-cdk/aws-redshift:columnId', () => {
    it('uses column ids if feature flag provided', () => {
      const app = new cdk.App({ context: { [REDSHIFT_COLUMN_ID]: true } });
      const newStack = new cdk.Stack(app, 'NewStack');
      vpc = new ec2.Vpc(newStack, 'VPC');
      cluster = new redshift.Cluster(newStack, 'Cluster', {
        vpc: vpc,
        vpcSubnets: {
          subnetType: ec2.SubnetType.PUBLIC,
        },
        masterUser: {
          masterUsername: 'admin',
        },
        publiclyAccessible: true,
      });
      databaseOptions = {
        cluster: cluster,
        databaseName: 'databaseName',
      };

      new redshift.Table(newStack, 'Table', {
        ...databaseOptions,
        tableColumns,
      });

      Template.fromStack(newStack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        useColumnIds: true,
      });
    });

    it('does not use column ids if feature flag not provided', () => {
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns,
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        useColumnIds: false,
      });
    });
  });

  describe('distKey and distStyle', () => {
    it('throws if more than one distKeys are configured', () => {
      const updatedTableColumns: redshift.Column[] = [
        ...tableColumns,
        { name: 'col3', dataType: 'varchar(4)', distKey: true },
        { name: 'col4', dataType: 'float', distKey: true },
      ];

      expect(
        () => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns: updatedTableColumns,
        }),
      ).toThrow(/Only one column can be configured as distKey./);
    });

    it('throws if distStyle other than KEY is configured with configured distKey column', () => {
      const updatedTableColumns: redshift.Column[] = [
        ...tableColumns,
        { name: 'col3', dataType: 'varchar(4)', distKey: true },
      ];

      expect(
        () => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns: updatedTableColumns,
          distStyle: redshift.TableDistStyle.EVEN,
        }),
      ).toThrow(`Only 'TableDistStyle.KEY' can be configured when distKey is also configured. Found ${redshift.TableDistStyle.EVEN}`);
    });

    it('throws if KEY distStyle is configired with no distKey column', () => {
      expect(
        () => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns,
          distStyle: redshift.TableDistStyle.KEY,
        }),
      ).toThrow('distStyle of "TableDistStyle.KEY" can only be configured when distKey is also configured.');
    });
  });

  describe('sortKeys and sortStyle', () => {
    it('configures default sortStyle based on sortKeys if no sortStyle is passed: AUTO', () => {
      // GIVEN
      const tableColumnsWithoutSortKey = tableColumns;

      // WHEN
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: tableColumnsWithoutSortKey,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        sortStyle: redshift.TableSortStyle.AUTO,
      });
    });

    it('configures default sortStyle based on sortKeys if no sortStyle is passed: COMPOUND', () => {
      // GIVEN
      const tableColumnsWithSortKey: redshift.Column[] = [
        ...tableColumns,
        { name: 'col3', dataType: 'varchar(4)', sortKey: true },
      ];

      // WHEN
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: tableColumnsWithSortKey,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        sortStyle: redshift.TableSortStyle.COMPOUND,
      });
    });

    it('throws if sortStlye other than AUTO is passed with no configured sortKeys', () => {
      expect(
        () => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns,
          sortStyle: redshift.TableSortStyle.COMPOUND,
        }),
      ).toThrow(`sortStyle of '${redshift.TableSortStyle.COMPOUND}' can only be configured when sortKey is also configured.`);
    });

    it('throws if sortStlye of AUTO is passed with some configured sortKeys', () => {
      // GIVEN
      const tableColumnsWithSortKey: redshift.Column[] = [
        ...tableColumns,
        { name: 'col3', dataType: 'varchar(4)', sortKey: true },
      ];

      // THEN
      expect(
        () => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns: tableColumnsWithSortKey,
          sortStyle: redshift.TableSortStyle.AUTO,
        }),
      ).toThrow(`sortStyle of '${redshift.TableSortStyle.AUTO}' cannot be configured when sortKey is also configured.`);
    });
  });

  describe('timeout', () => {
    test('specify timeout', () => {
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns,
        timeout: cdk.Duration.minutes(5),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
        Timeout: 300,
        Role: { 'Fn::GetAtt': ['QueryRedshiftDatabase3de5bea727da479686625efb56431b5fServiceRole0A90D717', 'Arn'] },
        Handler: 'index.handler',
        Code: {
          S3Bucket: { 'Fn::Sub': 'cdk-hnb659fds-assets-${AWS::AccountId}-${AWS::Region}' },
        },
      });
    });

    test('throw error for timeout being too short', () => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns,
        timeout: cdk.Duration.millis(999),
      })).toThrow('The timeout for the handler must be BETWEEN 1 second and 15 minutes, got 999 milliseconds.');
    });

    test('throw error for timeout being too long', () => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns,
        timeout: cdk.Duration.minutes(16),
      })).toThrow('The timeout for the handler must be between 1 second and 15 minutes, got 960 seconds.');
    });
  });

  describe('case-sensitive identifiers', () => {
    const clusterWith = (parameterGroup?: redshift.IClusterParameterGroup): redshift.Cluster => new redshift.Cluster(stack, 'CaseCluster', {
      vpc,
      masterUser: { masterUsername: 'admin' },
      parameterGroup,
    });
    const parametersOf = (parameters: { [name: string]: string }) => new redshift.ClusterParameterGroup(stack, 'CaseParameters', { parameters });

    test('marks the table case-sensitive when its cluster parameter group enables them', () => {
      new redshift.Table(stack, 'Table', {
        cluster: clusterWith(parametersOf({ enable_case_sensitive_identifier: 'true' })),
        databaseName: 'databaseName',
        tableColumns,
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        handler: 'table',
        caseSensitiveIdentifier: 'true',
      });
    });

    test('marks the table case-sensitive when its cluster enables them after the table is created', () => {
      const caseCluster = clusterWith();
      new redshift.Table(stack, 'Table', { cluster: caseCluster, databaseName: 'databaseName', tableColumns });

      caseCluster.addToParameterGroup('enable_case_sensitive_identifier', 'true');

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        handler: 'table',
        caseSensitiveIdentifier: 'true',
      });
    });

    test.each<[string, () => redshift.DatabaseOptions]>([
      ['without a parameter group', () => databaseOptions],
      ['when its parameter group leaves the setting out', () => ({
        cluster: clusterWith(parametersOf({ enable_user_activity_logging: 'true' })),
        databaseName: 'databaseName',
      })],
      ['when its parameter group disables them', () => ({
        cluster: clusterWith(parametersOf({ enable_case_sensitive_identifier: 'false' })),
        databaseName: 'databaseName',
      })],
      ['when the setting is unresolved', () => ({
        cluster: clusterWith(parametersOf({
          enable_case_sensitive_identifier: new cdk.CfnParameter(stack, 'CaseSensitive', { type: 'String' }).valueAsString,
        })),
        databaseName: 'databaseName',
      })],
      ['when its parameter group is imported', () => ({
        cluster: clusterWith(redshift.ClusterParameterGroup.fromClusterParameterGroupName(stack, 'ImportedParameters', 'case-sensitive')),
        databaseName: 'databaseName',
      })],
      ['when the cluster is imported', () => ({
        cluster: redshift.Cluster.fromClusterAttributes(stack, 'ImportedCluster', {
          clusterName: 'imported-cluster',
          clusterEndpointAddress: 'imported-cluster.abcdefghijk.xx-west-1.redshift.amazonaws.com',
          clusterEndpointPort: 5439,
        }),
        adminUser: secretsmanager.Secret.fromSecretNameV2(stack, 'ImportedAdmin', 'imported-admin'),
        databaseName: 'databaseName',
      })],
    ])('leaves the table case-insensitive %s', (_label, options) => {
      new redshift.Table(stack, 'Table', { ...options(), tableColumns });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        handler: 'table',
        caseSensitiveIdentifier: Match.absent(),
      });
    });
  });

  describe('column definitions', () => {
    test.each([
      'varchar(20) NOT NULL',
      'decimal(10,2)',
      'bigint IDENTITY(1,1)',
      'int REFERENCES other(id)',
      'int REFERENCES "order-details"(id)',
      'int REFERENCES "default"(id)',
      'int GENERATED BY DEFAULT AS IDENTITY(1,1)',
    ])('accepts data type %j', (dataType) => {
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType }],
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [{ name: 'status', dataType }],
      });
    });

    test.each([
      "varchar(20) DEFAULT 'none'",
      'int REFERENCES "t(id)',
      'int DEFAULT 2*3',
      'int\nNOT NULL',
      'int, int',
      'varchar(10',
    ])('fails for data type %j, naming the column', (dataType) => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'id', dataType: 'integer' }, { name: 'status', dataType }],
      })).toThrow(`column "status" data type ${JSON.stringify(dataType)} is not accepted: `);
    });

    test.each<[string, () => string]>([
      ['string', () => "it's"],
      ['parameter', () => new cdk.CfnParameter(stack, 'ColumnDefault', { type: 'String' }).valueAsString],
    ])('passes a literal default from a %s to the query provider as a plain string', (_label, defaultValue) => {
      const value = defaultValue();
      const column = { name: 'status', dataType: 'varchar(20)', defaultValue: redshift.ColumnDefault.literal(value) };
      const table = new redshift.Table(stack, 'Table', { ...databaseOptions, tableColumns: [column] });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [Match.objectEquals({ id: 'status', name: 'status', dataType: 'varchar(20)', defaultValue: stack.resolve(value) })],
      });
      expect(table.tableColumns[0].defaultValue).toBe(column.defaultValue);
    });

    test.each<[string, () => string]>([
      ['a number', () => '5'],
      ['a function', () => 'getdate()'],
      ['a parameter', () => new cdk.CfnParameter(stack, 'ColumnDefault', { type: 'String' }).valueAsString],
    ])('passes an unquoted default from %s to the query provider as a plain string', (_label, defaultValue) => {
      const value = defaultValue();
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: 'varchar(20)', defaultValue: redshift.ColumnDefault.unquoted(value) }],
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [Match.objectEquals({ id: 'status', name: 'status', dataType: 'varchar(20)', defaultUnquoted: stack.resolve(value) })],
      });
    });

    test.each(["to_char('x')", 'f("x")', '-1', '1 + 1', 'a$1', 'getdate(', 'a, b', 'x\ny', '(5)'])('fails for unquoted default %j, naming the column', (value) => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: 'int', defaultValue: redshift.ColumnDefault.unquoted(value) }],
      })).toThrow(`column "status" default ${JSON.stringify(value)} is not accepted: use a keyword, function or number`);
    });

    test('fails for an unquoted default of a column whose data type is a token', () => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: cdk.Lazy.string({ produce: () => 'int' }), defaultValue: redshift.ColumnDefault.unquoted('a$1') }],
      })).toThrow('column "status" default "a$1" is not accepted: use a keyword, function or number');
    });

    // An untyped caller can pass a factory anything; only a string reaches the query provider.
    test.each<[string, () => redshift.ColumnDefault]>([
      ['literal', () => redshift.ColumnDefault.literal(undefined as unknown as string)],
      ['unquoted', () => redshift.ColumnDefault.unquoted(5 as unknown as string)],
    ])('fails for a default from ColumnDefault.%s that holds no string, naming the column', (_label, defaultValue) => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: 'int', defaultValue: defaultValue() }],
      })).toThrow('column "status" default value is not a string; pass one to ColumnDefault.literal(...) or ColumnDefault.unquoted(...)');
    });

    test('isColumnDefault recognizes a default by its brand, not its class', () => {
      const fromAnotherCopy = { _literal: 'x' };
      Object.defineProperty(fromAnotherCopy, Symbol.for('@aws-cdk/aws-redshift-alpha.ColumnDefault'), { value: true });

      expect(redshift.ColumnDefault.isColumnDefault(redshift.ColumnDefault.literal('x'))).toBe(true);
      expect(redshift.ColumnDefault.isColumnDefault(redshift.ColumnDefault.unquoted('5'))).toBe(true);
      expect(redshift.ColumnDefault.isColumnDefault(fromAnotherCopy)).toBe(true);
      for (const other of [undefined, null, 'x', 5, {}]) {
        expect(redshift.ColumnDefault.isColumnDefault(other)).toBe(false);
      }
    });

    test('accepts a default made by another copy of the package', () => {
      const fromAnotherCopy = { _literal: 'none' };
      Object.defineProperty(fromAnotherCopy, Symbol.for('@aws-cdk/aws-redshift-alpha.ColumnDefault'), { value: true });
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: 'varchar(20)', defaultValue: fromAnotherCopy as unknown as redshift.ColumnDefault }],
      });

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [{ name: 'status', dataType: 'varchar(20)', defaultValue: 'none' }],
      });
    });

    // An untyped caller can pass anything; only a ColumnDefault reaches the query provider.
    test.each<[string, unknown]>([
      ['a string', "it's"],
      ['a number', 5],
      ['null', null],
    ])('fails for a default value that is %s, naming the column', (_label, defaultValue) => {
      expect(() => new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: 'varchar(20)', defaultValue: defaultValue as redshift.ColumnDefault }],
      })).toThrow('column "status" default value is not a ColumnDefault; use ColumnDefault.literal(...) or ColumnDefault.unquoted(...)');
    });

    // A default is declared only in defaultValue; the word inside a double-quoted name or after BY does not count.
    test.each(['int DEFAULT 5', 'timestamp default getdate()', 'int REFERENCES "t" DEFAULT 5'])(
      'fails for data type %j, which declares a DEFAULT', (dataType) => {
        expect(() => new redshift.Table(stack, 'Table', {
          ...databaseOptions,
          tableColumns: [{ name: 'status', dataType }],
        })).toThrow(`column "status" data type ${JSON.stringify(dataType)} declares a DEFAULT; set it with defaultValue, as ColumnDefault.literal(...) or ColumnDefault.unquoted(...)`);
      });

    test('renders a column pushed after construction, with its default as a plain string', () => {
      const table = new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'id', dataType: 'integer' }],
      });
      table.tableColumns.push(
        { name: 'status', dataType: 'varchar(20)', defaultValue: redshift.ColumnDefault.literal('none') },
        { name: 'created', dataType: 'timestamp', defaultValue: redshift.ColumnDefault.unquoted('getdate()') },
      );

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: [
          Match.objectEquals({ id: 'id', name: 'id', dataType: 'integer' }),
          Match.objectEquals({ name: 'status', dataType: 'varchar(20)', defaultValue: 'none' }),
          Match.objectEquals({ name: 'created', dataType: 'timestamp', defaultUnquoted: 'getdate()' }),
        ],
      });
    });

    test.each<[string, redshift.Column[]]>([
      ['no columns', []],
      ['only columns pushed after construction', [{ name: 'status', dataType: 'varchar(20)' }]],
    ])('renders a table created without columns that has %s', (_label, pushed) => {
      const table = new redshift.Table(stack, 'Table', { ...databaseOptions, tableColumns: [] });
      table.tableColumns.push(...pushed);

      Template.fromStack(stack).hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        tableColumns: pushed.map(column => Match.objectEquals(column)),
      });
    });

    test.each<[string, redshift.Column, string]>([
      ['a data type that is not accepted', { name: 'status', dataType: 'int, int' }, 'column "status" data type "int, int" is not accepted: '],
      ['a data type that declares a DEFAULT', { name: 'status', dataType: 'int DEFAULT 5' }, 'column "status" data type "int DEFAULT 5" declares a DEFAULT'],
      ['a default that is not a ColumnDefault', { name: 'status', dataType: 'int', defaultValue: '5' as unknown as redshift.ColumnDefault }, 'column "status" default value is not a ColumnDefault'],
      ['a default that holds no string', { name: 'status', dataType: 'int', defaultValue: redshift.ColumnDefault.unquoted(5 as unknown as string) }, 'column "status" default value is not a string'],
      ['an unquoted default that is not accepted', { name: 'status', dataType: 'int', defaultValue: redshift.ColumnDefault.unquoted('a$1') }, 'column "status" default "a$1" is not accepted: '],
      ['a null default', { name: 'status', dataType: 'int', defaultValue: null as unknown as redshift.ColumnDefault }, 'column "status" default value is not a ColumnDefault'],
    ])('fails at synthesis for a column pushed after construction with %s', (_label, column, message) => {
      const table = new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'id', dataType: 'integer' }],
      });
      table.tableColumns.push(column);

      expect(() => Template.fromStack(stack)).toThrow(`Validation failed with the following errors:\n  [Default/Table] ${message}`);
    });

    test('fails at synthesis with a message for each column pushed after construction that is not accepted', () => {
      const table = new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'id', dataType: 'integer' }],
      });
      table.tableColumns.push({ name: 'one', dataType: 'int, int' }, { name: 'two', dataType: 'int DEFAULT 5' });

      const message = errorMessage(() => Template.fromStack(stack));
      expect(message).toContain('[Default/Table] column "one" data type "int, int" is not accepted: ');
      expect(message).toContain('[Default/Table] column "two" data type "int DEFAULT 5" declares a DEFAULT');
    });

    test('keeps a literal default on a table from its attributes', () => {
      const columns = [{ name: 'status', dataType: 'varchar(20)', defaultValue: redshift.ColumnDefault.literal('none') }];
      const table = redshift.Table.fromTableAttributes(stack, 'Imported', { ...databaseOptions, tableName: 'orders', tableColumns: columns });

      expect(table.tableColumns).toEqual(columns);
    });

    // The construct applies the query provider's rule, so its error gives the same accepted form.
    test('fails with the accepted form that the query provider gives', () => {
      const dataType = "varchar(20) DEFAULT 'none'";
      const providerMessage = errorMessage(() => validateColumnDefinition(dataType));
      const defineTable = (id: string) => () => new redshift.Table(stack, id, {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType }],
      });

      expect(defineTable('Table')).toThrow(providerMessage.replace('column data type', 'column "status" data type'));
      expect(defineTable('OtherTable')).toThrow('is not accepted: use a type name and keyword attributes of ASCII letters, digits, _, spaces, dots, parentheses, commas and double-quoted names, such as varchar(20) NOT NULL; put a default in defaultValue');
    });

    test.each<[string, () => string]>([
      ['parameter', () => new cdk.CfnParameter(stack, 'DataType', { type: 'String' }).valueAsString],
      ['parameter inside a definition', () => `varchar(${new cdk.CfnParameter(stack, 'Length', { type: 'String' }).valueAsString})`],
      ['lazy value', () => cdk.Lazy.string({ produce: () => 'int DEFAULT 5' })],
    ])('accepts a data type from a %s, which the query provider checks at deployment', (_label, dataType) => {
      new redshift.Table(stack, 'Table', {
        ...databaseOptions,
        tableColumns: [{ name: 'status', dataType: dataType() }],
      });

      Template.fromStack(stack).resourceCountIs('Custom::RedshiftDatabaseQuery', 1);
    });
  });

  test.each(['', '.orders', 'dev..orders', 'analytics.'])('fails empty table name components in %j', (name) => {
    expect(() => new redshift.Table(stack, 'Table', {
      ...databaseOptions,
      tableColumns,
      tableName: name,
    })).toThrow(`table name ${JSON.stringify(name)} must not contain empty components`);
  });

  describe.each(['created', 'imported'])('%s table names', (kind) => {
    test.each([
      ['unqualified', (): string => 'orders', 'orders'],
      ['qualified', (): string => 'analytics.orders', 'analytics.orders'],
      ['public schema', (): string => 'public.orders', 'public.orders'],
      ['quoted components', (): string => 'sales team.order log', 'sales team.order log'],
      ['lazy', (): string => cdk.Lazy.string({ produce: (): string => 'analytics.orders' }), 'analytics.orders'],
      ['export', (): string => cdk.Fn.importValue('ExportedTableName'), { 'Fn::ImportValue': 'ExportedTableName' }],
      ['parameter', (): string => new cdk.CfnParameter(stack, 'TableNameParam', { type: 'String' }).valueAsString, { Ref: 'TableNameParam' }],
    ] as const)('preserves a %s name through table grants', (_label, name, expectedName) => {
      const props = { ...databaseOptions, tableColumns, tableName: name() };
      const table = kind === 'created'
        ? new redshift.Table(stack, 'Table', props)
        : redshift.Table.fromTableAttributes(stack, 'Table', props);
      const user = redshift.User.fromUserAttributes(stack, 'User', {
        ...databaseOptions,
        username: 'alice',
        password: cdk.SecretValue.unsafePlainText('INSECURE_NOT_FOR_PRODUCTION'),
      });

      table.grant(user, redshift.TableAction.SELECT);

      const template = Template.fromStack(stack);
      template.resourceCountIs('Custom::RedshiftDatabaseQuery', kind === 'created' ? 2 : 1);
      if (kind === 'created') {
        template.hasResourceProperties('Custom::RedshiftDatabaseQuery', {
          handler: 'table',
          tableName: { prefix: expectedName, generateSuffix: 'false' },
        });
      }
      template.hasResourceProperties('Custom::RedshiftDatabaseQuery', {
        handler: 'user-table-privileges',
        tablePrivileges: [{ tableId: 'Table', tableName: expectedName, actions: ['SELECT'] }],
      });
    });
  });
});
