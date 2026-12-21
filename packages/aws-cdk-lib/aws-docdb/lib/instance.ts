import type { Construct } from 'constructs';
import type { IDatabaseCluster } from './cluster-ref';
import { CfnDBInstance } from './docdb.generated';
import { Endpoint } from './endpoint';
import * as ec2 from '../../aws-ec2';
import type { CaCertificate } from '../../aws-rds';
import { ArnFormat } from '../../core';
import * as cdk from '../../core';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';
import type { IDBClusterRef, IDBInstanceRef, DBInstanceReference } from '../../interfaces/generated/aws-docdb-interfaces.generated';

/**
 * A database instance
 */
export interface IDatabaseInstance extends cdk.IResource, IDBInstanceRef {
  /**
   * The instance identifier.
   */
  readonly instanceIdentifier: string;

  /**
   * The instance arn.
   */
  readonly instanceArn: string;

  /**
   * The instance endpoint address.
   *
   * @attribute Endpoint
   */
  readonly dbInstanceEndpointAddress: string;

  /**
   * The instance endpoint port.
   *
   * @attribute Port
   */
  readonly dbInstanceEndpointPort: string;

  /**
   * The instance endpoint.
   */
  readonly instanceEndpoint: Endpoint;
}

/**
 * Properties that describe an existing instance
 */
export interface DatabaseInstanceAttributes {
  /**
   * The instance identifier.
   */
  readonly instanceIdentifier: string;

  /**
   * The endpoint address.
   */
  readonly instanceEndpointAddress: string;

  /**
   * The database port.
   */
  readonly port: number;
}

/**
 * A new or imported database instance.
 */
abstract class DatabaseInstanceBase extends cdk.Resource implements IDatabaseInstance {
  /**
   * Import an existing database instance.
   */
  public static fromDatabaseInstanceAttributes(scope: Construct, id: string, attrs: DatabaseInstanceAttributes): IDatabaseInstance {
    class Import extends DatabaseInstanceBase implements IDatabaseInstance {
      public readonly defaultPort = ec2.Port.tcp(attrs.port);
      public readonly instanceIdentifier = attrs.instanceIdentifier;
      public readonly dbInstanceEndpointAddress = attrs.instanceEndpointAddress;
      public readonly dbInstanceEndpointPort = attrs.port.toString();
      public readonly instanceEndpoint = new Endpoint(attrs.instanceEndpointAddress, attrs.port);
    }

    return new Import(scope, id);
  }

  public abstract readonly instanceIdentifier: string;
  public abstract readonly dbInstanceEndpointAddress: string;
  public abstract readonly dbInstanceEndpointPort: string;
  public abstract readonly instanceEndpoint: Endpoint;

  /**
   * The instance arn.
   */
  public get instanceArn(): string {
    return cdk.Stack.of(this).formatArn({
      service: 'rds',
      resource: 'db',
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
      resourceName: this.instanceIdentifier,
    });
  }

  /**
   * A reference to this instance.
   */
  public get dbInstanceRef(): DBInstanceReference {
    return {
      dbInstanceIdentifier: this.instanceIdentifier,
    };
  }
}

/**
 * Construction properties for a DatabaseInstanceNew
 */
export interface DatabaseInstanceProps {
  /**
   * The DocumentDB database cluster the instance should launch into.
   */
  readonly cluster: IDBClusterRef;

  /**
   * The name of the compute and memory capacity classes.
   */
  readonly instanceType: ec2.InstanceType;

  /**
   * The name of the Availability Zone where the DB instance will be located.
   *
   * @default - no preference
   */
  readonly availabilityZone?: string;

  /**
   * A name for the DB instance. If you specify a name, AWS CloudFormation
   * converts it to lowercase.
   *
   * @default - a CloudFormation generated name
   */
  readonly dbInstanceName?: string;

  /**
   * Indicates that minor engine upgrades are applied automatically to the
   * DB instance during the maintenance window.
   *
   * @default true
   */
  readonly autoMinorVersionUpgrade?: boolean;

  /**
   * The weekly time range (in UTC) during which system maintenance can occur.
   *
   * Format: `ddd:hh24:mi-ddd:hh24:mi`
   * Constraint: Minimum 30-minute window
   *
   * @default - a 30-minute window selected at random from an 8-hour block of
   * time for each AWS Region, occurring on a random day of the week. To see
   * the time blocks available, see https://docs.aws.amazon.com/documentdb/latest/developerguide/db-instance-maintain.html#maintenance-window
   */
  readonly preferredMaintenanceWindow?: string;

  /**
   * The CloudFormation policy to apply when the instance is removed from the
   * stack or replaced during an update.
   *
   * @default RemovalPolicy.Retain
   */
  readonly removalPolicy?: cdk.RemovalPolicy;

  /**
   * A value that indicates whether to enable Performance Insights for the DB Instance.
   *
   * @default - false
   */
  readonly enablePerformanceInsights?: boolean;

  /**
   * The identifier of the CA certificate for this DB instance.
   *
   * Specifying or updating this property triggers a reboot.
   *
   * @see https://docs.aws.amazon.com/documentdb/latest/developerguide/ca_cert_rotation.html
   *
   * @default - DocumentDB will choose a certificate authority
   */
  readonly caCertificate?: CaCertificate;
}

/**
 * A database instance
 *
 * @resource AWS::DocDB::DBInstance
 */
@propertyInjectable
export class DatabaseInstance extends DatabaseInstanceBase implements IDatabaseInstance {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-docdb.DatabaseInstance';

  /**
   * The instance's database cluster (private storage)
   */
  private readonly _cluster: IDBClusterRef;

  public readonly instanceIdentifier: string;

  public readonly dbInstanceEndpointAddress: string;

  public readonly dbInstanceEndpointPort: string;

  public readonly instanceEndpoint: Endpoint;

  /**
   * The instance's database cluster
   */
  public get cluster(): IDatabaseCluster {
    return toIDatabaseCluster(this._cluster);
  }

  constructor(scope: Construct, id: string, props: DatabaseInstanceProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    // `DBClusterReference.dbClusterId` is being renamed to `dbClusterIdentifier` (see
    // `DatabaseClusterBase.dbClusterRef`). Accept either until @aws-cdk/aws-service-spec is upgraded.
    const clusterRef: { readonly dbClusterId?: string; readonly dbClusterIdentifier?: string } = props.cluster.dbClusterRef;
    const dbClusterIdentifier = clusterRef.dbClusterIdentifier ?? clusterRef.dbClusterId;
    if (!dbClusterIdentifier) {
      throw new cdk.ValidationError(lit`ClusterRefMissingIdentifier`, 'Cluster reference does not contain a cluster identifier', this);
    }

    const instance = new CfnDBInstance(this, 'Resource', {
      dbClusterIdentifier,
      dbInstanceClass: `db.${props.instanceType}`,
      autoMinorVersionUpgrade: props.autoMinorVersionUpgrade ?? true,
      availabilityZone: props.availabilityZone,
      caCertificateIdentifier: props.caCertificate ? props.caCertificate.toString() : undefined,
      dbInstanceIdentifier: props.dbInstanceName,
      preferredMaintenanceWindow: props.preferredMaintenanceWindow,
      enablePerformanceInsights: props.enablePerformanceInsights,
    });

    this._cluster = props.cluster;
    this.instanceIdentifier = instance.ref;
    this.dbInstanceEndpointAddress = instance.attrEndpoint;
    this.dbInstanceEndpointPort = instance.attrPort;

    // create a number token that represents the port of the instance
    const portAttribute = cdk.Token.asNumber(instance.attrPort);
    this.instanceEndpoint = new Endpoint(instance.attrEndpoint, portAttribute);

    instance.applyRemovalPolicy(props.removalPolicy, {
      applyToUpdateReplacePolicy: true,
    });
  }
}

function toIDatabaseCluster(cluster: IDBClusterRef): IDatabaseCluster {
  if (!('clusterIdentifier' in cluster) || !('connections' in cluster)) {
    throw new cdk.UnscopedValidationError(lit`ClusterMustImplementIDatabaseCluster`, `'cluster' instance should implement IDatabaseCluster, but doesn't: ${cluster.constructor.name}`);
  }
  return cluster as IDatabaseCluster;
}
