import { Match, Template } from '../../assertions';
import * as ec2 from '../../aws-ec2';
import { AccountPrincipal, Role } from '../../aws-iam';
import { Key } from '../../aws-kms';
import * as secretsmanager from '../../aws-secretsmanager';
import * as cdk from '../../core';
import * as cxapi from '../../cx-api';
import * as rds from '../lib';
import { acknowledgeTestValidationRules } from './util';

let stack: cdk.Stack;
let vpc: ec2.IVpc;

let importedDbProxy: rds.IDatabaseProxy;

describe('proxy', () => {
  beforeEach(() => {
    stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    vpc = new ec2.Vpc(stack, 'VPC');
  });

  test('create a DB proxy from an instance', () => {
    // GIVEN
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_5_7,
      }),
      vpc,
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      secrets: [instance.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      Auth: [
        {
          AuthScheme: 'SECRETS',
          IAMAuth: 'DISABLED',
          SecretArn: {
            Ref: 'InstanceSecretAttachment83BEE581',
          },
        },
      ],
      DBProxyName: 'Proxy',
      EngineFamily: 'MYSQL',
      RequireTLS: true,
      RoleArn: {
        'Fn::GetAtt': [
          'ProxyIAMRole2FE8AB0F',
          'Arn',
        ],
      },
      VpcSubnetIds: [
        {
          Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
        },
        {
          Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxyTargetGroup', {
      DBProxyName: {
        Ref: 'ProxyCB0DFB71',
      },
      ConnectionPoolConfigurationInfo: {},
      DBInstanceIdentifiers: [
        {
          Ref: 'InstanceC1063A87',
        },
      ],
      TargetGroupName: 'default',
    });
  });

  test('create a DB proxy for a MariaDB instance', () => {
    // GIVEN
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mariaDb({
        version: rds.MariaDbEngineVersion.VER_10_6_16,
      }),
      vpc,
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      secrets: [instance.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      Auth: [
        {
          AuthScheme: 'SECRETS',
          IAMAuth: 'DISABLED',
          SecretArn: {
            Ref: 'InstanceSecretAttachment83BEE581',
          },
        },
      ],
      DBProxyName: 'Proxy',
      EngineFamily: 'MYSQL',
      RequireTLS: true,
      RoleArn: {
        'Fn::GetAtt': [
          'ProxyIAMRole2FE8AB0F',
          'Arn',
        ],
      },
      VpcSubnetIds: [
        {
          Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
        },
        {
          Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxyTargetGroup', {
      DBProxyName: {
        Ref: 'ProxyCB0DFB71',
      },
      ConnectionPoolConfigurationInfo: {},
      DBInstanceIdentifiers: [
        {
          Ref: 'InstanceC1063A87',
        },
      ],
      TargetGroupName: 'default',
    });
  });

  test('create a DB proxy from a cluster', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({
        version: rds.AuroraPostgresEngineVersion.VER_10_7,
      }),
      instanceProps: { vpc },
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      secrets: [cluster.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      Auth: [
        {
          AuthScheme: 'SECRETS',
          IAMAuth: 'DISABLED',
          SecretArn: {
            Ref: 'DatabaseSecretAttachmentE5D1B020',
          },
        },
      ],
      DBProxyName: 'Proxy',
      EngineFamily: 'POSTGRESQL',
      RequireTLS: true,
      RoleArn: {
        'Fn::GetAtt': [
          'ProxyIAMRole2FE8AB0F',
          'Arn',
        ],
      },
      VpcSubnetIds: [
        {
          Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
        },
        {
          Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
        },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxyTargetGroup', {
      DBProxyName: {
        Ref: 'ProxyCB0DFB71',
      },
      ConnectionPoolConfigurationInfo: {},
      DBClusterIdentifiers: [
        {
          Ref: 'DatabaseB269D8BB',
        },
      ],
      DBInstanceIdentifiers: Match.absent(),
      TargetGroupName: 'default',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      IpProtocol: 'tcp',
      Description: 'Allow connections to the database Cluster from the Proxy',
      FromPort: {
        'Fn::GetAtt': ['DatabaseB269D8BB', 'Endpoint.Port'],
      },
      GroupId: {
        'Fn::GetAtt': ['DatabaseSecurityGroup5C91FDCB', 'GroupId'],
      },
      SourceSecurityGroupId: {
        'Fn::GetAtt': ['ProxyProxySecurityGroupC42FC3CE', 'GroupId'],
      },
      ToPort: {
        'Fn::GetAtt': ['DatabaseB269D8BB', 'Endpoint.Port'],
      },
    });
  });

  test('throws when defaultAuthScheme is NONE and no secrets are provided', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({ version: rds.AuroraPostgresEngineVersion.VER_10_7 }),
      instanceProps: { vpc },
    });

    // WHEN
    expect(() => {
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromCluster(cluster),
        secrets: [], // No secret
        vpc,
        defaultAuthScheme: rds.DefaultAuthScheme.NONE,
      });
    }).toThrow('One or more secrets are required when defaultAuthScheme is not specified or is NONE.');
  });

  test('throws when defaultAuthScheme is undefined and no secrets are provided', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({ version: rds.AuroraPostgresEngineVersion.VER_10_7 }),
      instanceProps: { vpc },
    });

    // WHEN
    expect(() => {
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromCluster(cluster),
        secrets: [], // No secret
        vpc,
        // defaultAuthScheme is not specified (undefined)
      });
    }).toThrow('One or more secrets are required when defaultAuthScheme is not specified or is NONE.');
  });

  test('fails when trying to create a proxy for a target without an engine', () => {
    const importedCluster = rds.DatabaseCluster.fromDatabaseClusterAttributes(stack, 'Cluster', {
      clusterIdentifier: 'my-cluster',
    });

    expect(() => {
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromCluster(importedCluster),
        vpc,
        secrets: [new secretsmanager.Secret(stack, 'Secret')],
      });
    }).toThrow(/Could not determine engine for proxy target 'Default\/Cluster'\. Please provide it explicitly when importing the resource/);
  });

  test("fails when trying to create a proxy for a target with an engine that doesn't have engineFamily", () => {
    const importedInstance = rds.DatabaseInstance.fromDatabaseInstanceAttributes(stack, 'Cluster', {
      instanceIdentifier: 'my-instance',
      instanceEndpointAddress: 'instance-address',
      port: 5432,
      securityGroups: [],
      engine: rds.DatabaseInstanceEngine.oracleEe({
        version: rds.OracleEngineVersion.VER_21,
      }),
    });

    expect(() => {
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(importedInstance),
        vpc,
        secrets: [new secretsmanager.Secret(stack, 'Secret')],
      });
    }).toThrow(/RDS proxies require an engine family to be specified on the database cluster or instance. No family specified for engine 'oracle-ee-21'/);
  });

  test('correctly creates a proxy for an imported Cluster if its engine is known', () => {
    const importedCluster = rds.DatabaseCluster.fromDatabaseClusterAttributes(stack, 'Cluster', {
      clusterIdentifier: 'my-cluster',
      engine: rds.DatabaseClusterEngine.auroraPostgres({
        version: rds.AuroraPostgresEngineVersion.VER_9_6_11,
      }),
      port: 5432,
    });

    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(importedCluster),
      vpc,
      secrets: [new secretsmanager.Secret(stack, 'Secret')],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      EngineFamily: 'POSTGRESQL',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxyTargetGroup', {
      DBClusterIdentifiers: [
        'my-cluster',
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'SecurityGroup for Database Proxy',
      VpcId: { Ref: 'VPCB9E5F0B4' },
    });
  });

  describe('imported Proxies', () => {
    beforeEach(() => {
      importedDbProxy = rds.DatabaseProxy.fromDatabaseProxyAttributes(stack, 'Proxy', {
        dbProxyName: 'my-proxy',
        dbProxyArn: 'arn:aws:rds:us-east-1:123456789012:db-proxy:prx-1234abcd',
        endpoint: 'my-endpoint',
        securityGroups: [],
      });
    });

    test('grant rds-db:connect in grantConnect() with a dbUser explicitly passed', () => {
      // WHEN
      const role = new Role(stack, 'DBProxyRole', {
        assumedBy: new AccountPrincipal(stack.account),
      });
      const databaseUser = 'test';
      importedDbProxy.grantConnect(role, databaseUser);

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [{
            Effect: 'Allow',
            Action: 'rds-db:connect',
            Resource: {
              'Fn::Join': ['', [
                'arn:',
                { Ref: 'AWS::Partition' },
                ':rds-db:',
                { Ref: 'AWS::Region' },
                ':',
                { Ref: 'AWS::AccountId' },
                ':dbuser:prx-1234abcd/test',
              ]],
            },
          }],
          Version: '2012-10-17',
        },
      });
    });

    test('throws when grantConnect() is used without a dbUser', () => {
      // WHEN
      const role = new Role(stack, 'DBProxyRole', {
        assumedBy: new AccountPrincipal(stack.account),
      });

      // THEN
      expect(() => {
        importedDbProxy.grantConnect(role);
      }).toThrow(/For imported Database Proxies, the dbUser is required in grantConnect/);
    });
  });

  test('new Proxy with a single Secret can use grantConnect() without a dbUser passed', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      instanceProps: { vpc },
    });

    const proxy = new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      secrets: [cluster.secret!],
      vpc,
    });

    // WHEN
    const role = new Role(stack, 'DBProxyRole', {
      assumedBy: new AccountPrincipal(stack.account),
    });
    proxy.grantConnect(role);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{
          Effect: 'Allow',
          Action: 'rds-db:connect',
          Resource: {
            'Fn::Join': ['', [
              'arn:',
              { Ref: 'AWS::Partition' },
              ':rds-db:',
              { Ref: 'AWS::Region' },
              ':',
              { Ref: 'AWS::AccountId' },
              ':dbuser:',
              {
                'Fn::Select': [
                  6,
                  {
                    'Fn::Split': [
                      ':',
                      { 'Fn::GetAtt': ['ProxyCB0DFB71', 'DBProxyArn'] },
                    ],
                  },
                ],
              },
              '/{{resolve:secretsmanager:',
              { Ref: 'DatabaseSecretAttachmentE5D1B020' },
              ':SecretString:username::}}',
            ]],
          },
        }],
        Version: '2012-10-17',
      },
    });
  });

  test('new Proxy with multiple Secrets cannot use grantConnect() without a dbUser passed', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      instanceProps: { vpc },
    });

    const proxy = new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      secrets: [
        cluster.secret!,
        new secretsmanager.Secret(stack, 'ProxySecret'),
      ],
      vpc,
    });

    // WHEN
    const role = new Role(stack, 'DBProxyRole', {
      assumedBy: new AccountPrincipal(stack.account),
    });

    // THEN
    expect(() => {
      proxy.grantConnect(role);
    }).toThrow(/When the Proxy contains multiple Secrets, you must pass a dbUser explicitly to grantConnect/);
  });

  test('throws when grantConnect() is used without dbUser on Proxy with no secrets', () => {
    // GIVEN
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16_3,
      }),
      vpc,
      iamAuthentication: true,
    });

    const proxy = new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      vpc,
      defaultAuthScheme: rds.DefaultAuthScheme.IAM_AUTH,
    });

    // WHEN
    const role = new Role(stack, 'DBProxyRole', {
      assumedBy: new AccountPrincipal(stack.account),
    });

    // THEN
    expect(() => {
      proxy.grantConnect(role);
    }).toThrow(/When using IAM authentication without secrets, you must specify a dbUser parameter in grantConnect/);
  });

  test('new Proxy with no secrets can use grantConnect() with a dbUser specified', () => {
    // GIVEN
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16_3,
      }),
      vpc,
      iamAuthentication: true,
    });

    const proxy = new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      vpc,
      defaultAuthScheme: rds.DefaultAuthScheme.IAM_AUTH,
      // No secrets provided
    });

    // WHEN
    const role = new Role(stack, 'DBProxyRole', {
      assumedBy: new AccountPrincipal(stack.account),
    });
    const databaseUser = 'testuser';
    proxy.grantConnect(role, databaseUser);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{
          Effect: 'Allow',
          Action: 'rds-db:connect',
          Resource: {
            'Fn::Join': ['', [
              'arn:',
              { Ref: 'AWS::Partition' },
              ':rds-db:',
              { Ref: 'AWS::Region' },
              ':',
              { Ref: 'AWS::AccountId' },
              ':dbuser:',
              {
                'Fn::Select': [
                  6,
                  {
                    'Fn::Split': [
                      ':',
                      { 'Fn::GetAtt': ['ProxyCB0DFB71', 'DBProxyArn'] },
                    ],
                  },
                ],
              },
              '/testuser',
            ]],
          },
        }],
        Version: '2012-10-17',
      },
    });
  });

  test('new Proxy with kms encrypted Secrets has permissions to kms:Decrypt that secret using its key', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'Database', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      instanceProps: { vpc },
    });

    const kmsKey = new Key(stack, 'Key');

    const kmsEncryptedSecret = new secretsmanager.Secret(stack, 'Secret', { encryptionKey: kmsKey });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      vpc,
      secrets: [kmsEncryptedSecret],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'],
            Effect: 'Allow',
            Resource: {
              Ref: 'SecretA720EF05',
            },
          },
          {
            Action: 'kms:Decrypt',
            Effect: 'Allow',
            Resource: {
              'Fn::GetAtt': [
                'Key961B73FD',
                'Arn',
              ],
            },
          },
        ],
      },
      Roles: [{ Ref: 'ProxyIAMRole2FE8AB0F' }],
    });
  });

  test('DBProxyTargetGroup should have dependency on the proxy targets', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'cluster', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      instanceProps: {
        vpc,
      },
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      secrets: [cluster.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'proxy3A1DA9C7',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterInstance183584D40',
        'clusterInstance23D1AD8B2',
        'cluster611F8AFF',
      ],
    });
  });

  test('Correct dependencies are created when multiple DatabaseProxy are created with addProxy', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'cluster', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      instanceProps: {
        vpc,
      },
    });

    // WHEN
    cluster.addProxy('Proxy', {
      vpc,
      secrets: [cluster.secret!],
    });
    cluster.addProxy('Proxy2', {
      vpc,
      secrets: [cluster.secret!],
    });

    // THEN
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'clusterProxy22303E35D',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterInstance183584D40',
        'clusterInstance23D1AD8B2',
        'cluster611F8AFF',
      ],
    });
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'clusterProxyC4BEF551',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterInstance183584D40',
        'clusterInstance23D1AD8B2',
        'cluster611F8AFF',
      ],
    });
  });

  test('DBProxyTargetGroup should have dependency on the proxy targets when using cluster with writer and readers properties', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'cluster', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      vpc,
      writer: rds.ClusterInstance.provisioned('writer'),
      readers: [rds.ClusterInstance.provisioned('reader')],
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'proxy', {
      proxyTarget: rds.ProxyTarget.fromCluster(cluster),
      secrets: [cluster.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'proxy3A1DA9C7',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterreaderE226030A',
        'cluster611F8AFF',
        'clusterwriter3FDF01F3',
      ],
    });
  });

  test('Correct dependencies are created when multiple DatabaseProxy are created with addProxy for cluster with writer and readers properties', () => {
    // GIVEN
    const cluster = new rds.DatabaseCluster(stack, 'cluster', {
      engine: rds.DatabaseClusterEngine.AURORA_MYSQL,
      vpc,
      writer: rds.ClusterInstance.provisioned('writer'),
      readers: [rds.ClusterInstance.provisioned('reader')],
    });

    // WHEN
    cluster.addProxy('Proxy', {
      vpc,
      secrets: [cluster.secret!],
    });
    cluster.addProxy('Proxy2', {
      vpc,
      secrets: [cluster.secret!],
    });

    // THEN
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'clusterProxy22303E35D',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterreaderE226030A',
        'cluster611F8AFF',
        'clusterwriter3FDF01F3',
      ],
    });
    Template.fromStack(stack).hasResource('AWS::RDS::DBProxyTargetGroup', {
      Properties: {
        DBProxyName: {
          Ref: 'clusterProxyC4BEF551',
        },
        TargetGroupName: 'default',
      },
      DependsOn: [
        'clusterreaderE226030A',
        'cluster611F8AFF',
        'clusterwriter3FDF01F3',
      ],
    });
  });

  describe('clientPasswordAuthType', () => {
    test('create a DB proxy with specified client password authentication type', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.mysql({
          version: rds.MysqlEngineVersion.VER_5_7,
        }),
        vpc,
      });

      // WHEN
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(instance),
        secrets: [instance.secret!],
        vpc,
        clientPasswordAuthType: rds.ClientPasswordAuthType.MYSQL_NATIVE_PASSWORD,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
        Auth: [
          {
            AuthScheme: 'SECRETS',
            IAMAuth: 'DISABLED',
            ClientPasswordAuthType: 'MYSQL_NATIVE_PASSWORD',
            SecretArn: {
              Ref: 'InstanceSecretAttachment83BEE581',
            },
          },
        ],
        DBProxyName: 'Proxy',
        EngineFamily: 'MYSQL',
        RequireTLS: true,
        RoleArn: {
          'Fn::GetAtt': [
            'ProxyIAMRole2FE8AB0F',
            'Arn',
          ],
        },
        VpcSubnetIds: [
          {
            Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
          },
          {
            Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
          },
        ],
      });
    });

    test('MYSQL_NATIVE_PASSWORD clientPasswordAuthType requires MYSQL engine family', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.postgres({
          version: rds.PostgresEngineVersion.VER_11,
        }),
        vpc,
      });

      // WHEN
      // THEN
      expect(() => {
        new rds.DatabaseProxy(stack, 'Proxy', {
          proxyTarget: rds.ProxyTarget.fromInstance(instance),
          secrets: [instance.secret!],
          vpc,
          clientPasswordAuthType: rds.ClientPasswordAuthType.MYSQL_NATIVE_PASSWORD,
        });
      }).toThrow(/MYSQL_NATIVE_PASSWORD client password authentication type requires MYSQL engineFamily, got POSTGRESQL/);
    });

    test('POSTGRES_SCRAM_SHA_256 clientPasswordAuthType requires POSTGRESQL engine family', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.mysql({
          version: rds.MysqlEngineVersion.VER_5_7,
        }),
        vpc,
      });

      // WHEN
      // THEN
      expect(() => {
        new rds.DatabaseProxy(stack, 'Proxy', {
          proxyTarget: rds.ProxyTarget.fromInstance(instance),
          secrets: [instance.secret!],
          vpc,
          clientPasswordAuthType: rds.ClientPasswordAuthType.POSTGRES_SCRAM_SHA_256,
        });
      }).toThrow(/POSTGRES_SCRAM_SHA_256 client password authentication type requires POSTGRESQL engineFamily, got MYSQL/);
    });

    test('POSTGRES_MD5 clientPasswordAuthType requires POSTGRESQL engine family', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.mysql({
          version: rds.MysqlEngineVersion.VER_5_7,
        }),
        vpc,
      });

      // WHEN
      // THEN
      expect(() => {
        new rds.DatabaseProxy(stack, 'Proxy', {
          proxyTarget: rds.ProxyTarget.fromInstance(instance),
          secrets: [instance.secret!],
          vpc,
          clientPasswordAuthType: rds.ClientPasswordAuthType.POSTGRES_MD5,
        });
      }).toThrow(/POSTGRES_MD5 client password authentication type requires POSTGRESQL engineFamily, got MYSQL/);
    });

    test('SQL_SERVER_AUTHENTICATION clientPasswordAuthType requires SQLSERVER engine family', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.mysql({
          version: rds.MysqlEngineVersion.VER_5_7,
        }),
        vpc,
      });

      // WHEN
      // THEN
      expect(() => {
        new rds.DatabaseProxy(stack, 'Proxy', {
          proxyTarget: rds.ProxyTarget.fromInstance(instance),
          secrets: [instance.secret!],
          vpc,
          clientPasswordAuthType: rds.ClientPasswordAuthType.SQL_SERVER_AUTHENTICATION,
        });
      }).toThrow(/SQL_SERVER_AUTHENTICATION client password authentication type requires SQLSERVER engineFamily, got MYSQL/);
    });
  });

  describe('defaultAuthScheme', () => {
    test('create a DB proxy with IAM_AUTH default authentication scheme', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.postgres({
          version: rds.PostgresEngineVersion.VER_16_3,
        }),
        vpc,
        iamAuthentication: true,
      });

      // WHEN
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(instance),
        vpc,
        defaultAuthScheme: rds.DefaultAuthScheme.IAM_AUTH,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
        DBProxyName: 'Proxy',
        EngineFamily: 'POSTGRESQL',
        RequireTLS: true,
        DefaultAuthScheme: 'IAM_AUTH',
        RoleArn: {
          'Fn::GetAtt': [
            'ProxyIAMRole2FE8AB0F',
            'Arn',
          ],
        },
        VpcSubnetIds: [
          {
            Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
          },
          {
            Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
          },
        ],
      });
    });

    test('create a DB proxy with NONE default authentication scheme and secrets', () => {
      // GIVEN
      const instance = new rds.DatabaseInstance(stack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.postgres({
          version: rds.PostgresEngineVersion.VER_16_3,
        }),
        vpc,
      });

      // WHEN
      new rds.DatabaseProxy(stack, 'Proxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(instance),
        secrets: [instance.secret!],
        vpc,
        defaultAuthScheme: rds.DefaultAuthScheme.NONE,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
        Auth: [
          {
            AuthScheme: 'SECRETS',
            IAMAuth: 'DISABLED',
            SecretArn: {
              Ref: 'InstanceSecretAttachment83BEE581',
            },
          },
        ],
        DBProxyName: 'Proxy',
        EngineFamily: 'POSTGRESQL',
        RequireTLS: true,
        DefaultAuthScheme: 'NONE',
        RoleArn: {
          'Fn::GetAtt': [
            'ProxyIAMRole2FE8AB0F',
            'Arn',
          ],
        },
        VpcSubnetIds: [
          {
            Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
          },
          {
            Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
          },
        ],
      });
    });
  });

  test('add additional proxy endpoint', () => {
    // GIVEN
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_5_7,
      }),
      vpc,
    });

    const dbProxy = new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      secrets: [instance.secret!],
      vpc,
    });

    // WHEN
    dbProxy.addEndpoint('ProxyEndpoint', {
      vpc,
      targetRole: rds.ProxyEndpointTargetRole.READ_ONLY,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxyEndpoint', {
      DBProxyName: {
        Ref: 'ProxyCB0DFB71',
      },
    });
  });
});

describe('feature flag @aws-cdk/aws-rds:databaseProxyUniqueResourceName', () => {
  test('create a DB proxy from an instance with a unique resource name', () => {
    // GIVEN
    stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    stack.node.setContext(cxapi.DATABASE_PROXY_UNIQUE_RESOURCE_NAME, true);
    vpc = new ec2.Vpc(stack, 'VPC');
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_5_7,
      }),
      vpc,
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      secrets: [instance.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      Auth: [
        {
          AuthScheme: 'SECRETS',
          IAMAuth: 'DISABLED',
          SecretArn: {
            Ref: 'InstanceSecretAttachment83BEE581',
          },
        },
      ],
      DBProxyName: 'Proxy',
      EngineFamily: 'MYSQL',
      RequireTLS: true,
      RoleArn: {
        'Fn::GetAtt': [
          'ProxyIAMRole2FE8AB0F',
          'Arn',
        ],
      },
      VpcSubnetIds: [
        {
          Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
        },
        {
          Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
        },
      ],
    });
  });

  test('create a DB proxy from an instance with a proxy name in the constructor', () => {
    // GIVEN
    stack = new cdk.Stack();
    acknowledgeTestValidationRules(stack);
    stack.node.setContext(cxapi.DATABASE_PROXY_UNIQUE_RESOURCE_NAME, true);
    vpc = new ec2.Vpc(stack, 'VPC');
    const instance = new rds.DatabaseInstance(stack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_5_7,
      }),
      vpc,
    });

    // WHEN
    new rds.DatabaseProxy(stack, 'Proxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      dbProxyName: 'my-proxy-name',
      secrets: [instance.secret!],
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::RDS::DBProxy', {
      Auth: [
        {
          AuthScheme: 'SECRETS',
          IAMAuth: 'DISABLED',
          SecretArn: {
            Ref: 'InstanceSecretAttachment83BEE581',
          },
        },
      ],
      DBProxyName: 'my-proxy-name',
      EngineFamily: 'MYSQL',
      RequireTLS: true,
      RoleArn: {
        'Fn::GetAtt': [
          'ProxyIAMRole2FE8AB0F',
          'Arn',
        ],
      },
      VpcSubnetIds: [
        {
          Ref: 'VPCPrivateSubnet1Subnet8BCA10E0',
        },
        {
          Ref: 'VPCPrivateSubnet2SubnetCFCDAA7A',
        },
      ],
    });
  });
});

describe('feature flag @aws-cdk/aws-rds:databaseProxyLowercaseDerivedName', () => {
  test('lowercases auto-derived dbProxyName from mixed-case construct id and preserves dbProxyName Ref', () => {
    const localStack = new cdk.Stack();
    acknowledgeTestValidationRules(localStack);
    localStack.node.setContext(cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME, true);
    const localVpc = new ec2.Vpc(localStack, 'VPC');
    const instance = new rds.DatabaseInstance(localStack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_8_0,
      }),
      vpc: localVpc,
    });

    const proxy = new rds.DatabaseProxy(localStack, 'MyMixedCaseProxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      secrets: [instance.secret!],
      vpc: localVpc,
    });

    const template = Template.fromStack(localStack);
    template.hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: 'mymixedcaseproxy',
    });
    const resolvedRef = localStack.resolve(proxy.dbProxyName);
    template.hasResourceProperties('AWS::RDS::DBProxyTargetGroup', {
      DBProxyName: resolvedRef,
    });
  });

  test('preserves mixed-case derived name when flag is unset or false', () => {
    for (const flagValue of [undefined, false] as const) {
      const localStack = new cdk.Stack();
      acknowledgeTestValidationRules(localStack);
      if (flagValue !== undefined) {
        localStack.node.setContext(cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME, flagValue);
      }
      const localVpc = new ec2.Vpc(localStack, 'VPC');
      const instance = new rds.DatabaseInstance(localStack, 'Instance', {
        engine: rds.DatabaseInstanceEngine.mysql({
          version: rds.MysqlEngineVersion.VER_8_0,
        }),
        vpc: localVpc,
      });

      new rds.DatabaseProxy(localStack, 'MyMixedCaseProxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(instance),
        secrets: [instance.secret!],
        vpc: localVpc,
      });

      Template.fromStack(localStack).hasResourceProperties('AWS::RDS::DBProxy', {
        DBProxyName: 'MyMixedCaseProxy',
      });
    }
  });

  test('leaves explicit dbProxyName untouched even with mixed case when flag is enabled', () => {
    const localStack = new cdk.Stack();
    acknowledgeTestValidationRules(localStack);
    localStack.node.setContext(cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME, true);
    const localVpc = new ec2.Vpc(localStack, 'VPC');
    const instance = new rds.DatabaseInstance(localStack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_8_0,
      }),
      vpc: localVpc,
    });

    new rds.DatabaseProxy(localStack, 'MyMixedCaseProxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      dbProxyName: 'Explicit-MixedCase-Proxy',
      secrets: [instance.secret!],
      vpc: localVpc,
    });

    Template.fromStack(localStack).hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: 'Explicit-MixedCase-Proxy',
    });
  });

  test('lowercases uniqueResourceName including hex hash via addProxy when both proxy flags are enabled', () => {
    const app = new cdk.App({
      context: {
        [cxapi.DATABASE_PROXY_UNIQUE_RESOURCE_NAME]: true,
        [cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME]: true,
      },
    });
    const localStack = new cdk.Stack(app, 'MyAppStack');
    acknowledgeTestValidationRules(localStack);
    const localVpc = new ec2.Vpc(localStack, 'VPC');
    const cluster = new rds.DatabaseCluster(localStack, 'MyDbCluster', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({
        version: rds.AuroraPostgresEngineVersion.VER_16_4,
      }),
      writer: rds.ClusterInstance.provisioned('writer'),
      vpc: localVpc,
    });

    const clusterProxy = cluster.addProxy('MyClusterProxy', {
      secrets: [cluster.secret!],
      vpc: localVpc,
    });
    const expectedName = cdk.Names.uniqueResourceName(clusterProxy, { maxLength: 60 }).toLowerCase();

    expect(expectedName).toMatch(/^myappstackmydbclustermyclusterproxy[0-9a-f]{8}$/);
    Template.fromStack(localStack).hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: expectedName,
    });
  });

  test('lowercases instance.addProxy derived name when flag is enabled', () => {
    const localStack = new cdk.Stack();
    acknowledgeTestValidationRules(localStack);
    localStack.node.setContext(cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME, true);
    const localVpc = new ec2.Vpc(localStack, 'VPC');
    const instance = new rds.DatabaseInstance(localStack, 'MyInstance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_8_0,
      }),
      vpc: localVpc,
    });

    instance.addProxy('InstanceProxy', {
      secrets: [instance.secret!],
      vpc: localVpc,
    });

    Template.fromStack(localStack).hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: 'InstanceProxy'.toLowerCase(),
    });
  });

  test('does not corrupt unresolved tokens in explicit dbProxyName or derived unique name', () => {
    const localStack = new cdk.Stack();
    acknowledgeTestValidationRules(localStack);
    localStack.node.setContext(cxapi.DATABASE_PROXY_UNIQUE_RESOURCE_NAME, true);
    localStack.node.setContext(cxapi.DATABASE_PROXY_LOWERCASE_DERIVED_NAME, true);
    const localVpc = new ec2.Vpc(localStack, 'VPC');
    const instance = new rds.DatabaseInstance(localStack, 'Instance', {
      engine: rds.DatabaseInstanceEngine.mysql({
        version: rds.MysqlEngineVersion.VER_8_0,
      }),
      vpc: localVpc,
    });
    const param = new cdk.CfnParameter(localStack, 'ProxyNameParam', { type: 'String' });
    const tokenizedDerivedName = `DerivedPrefix-${param.valueAsString}`;
    const spy = jest.spyOn(cdk.Names, 'uniqueResourceName').mockReturnValueOnce(tokenizedDerivedName);
    try {
      new rds.DatabaseProxy(localStack, 'DerivedTokenProxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(instance),
        secrets: [instance.secret!],
        vpc: localVpc,
      });
    } finally {
      spy.mockRestore();
    }

    new rds.DatabaseProxy(localStack, 'ExplicitTokenProxy', {
      proxyTarget: rds.ProxyTarget.fromInstance(instance),
      dbProxyName: `ExplicitPrefix-${param.valueAsString}`,
      secrets: [instance.secret!],
      vpc: localVpc,
    });

    const template = Template.fromStack(localStack);
    template.hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: {
        'Fn::Join': ['', ['DerivedPrefix-', { Ref: 'ProxyNameParam' }]],
      },
    });
    template.hasResourceProperties('AWS::RDS::DBProxy', {
      DBProxyName: {
        'Fn::Join': ['', ['ExplicitPrefix-', { Ref: 'ProxyNameParam' }]],
      },
    });
  });
});
