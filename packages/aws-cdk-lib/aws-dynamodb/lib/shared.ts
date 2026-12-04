import type { Construct, IConstruct } from 'constructs';
import type { GlobalSecondaryIndexProps } from './table';
import type * as cloudwatch from '../../aws-cloudwatch';
import type * as iam from '../../aws-iam';
import type * as kms from '../../aws-kms';
import { ValidationError, type IResource } from '../../core';
import { lit } from '../../core/lib/private/literal-string';
import type { ITableRef } from '../../interfaces/generated/aws-dynamodb-interfaces.generated';

/**
 * Supported DynamoDB table operations.
 */
export enum Operation {

  /** GetItem */
  GET_ITEM = 'GetItem',

  /** BatchGetItem */
  BATCH_GET_ITEM = 'BatchGetItem',

  /** Scan */
  SCAN = 'Scan',

  /** Query */
  QUERY = 'Query',

  /** GetRecords */
  GET_RECORDS = 'GetRecords',

  /** PutItem */
  PUT_ITEM = 'PutItem',

  /** DeleteItem */
  DELETE_ITEM = 'DeleteItem',

  /** UpdateItem */
  UPDATE_ITEM = 'UpdateItem',

  /** BatchWriteItem */
  BATCH_WRITE_ITEM = 'BatchWriteItem',

  /** TransactWriteItems */
  TRANSACT_WRITE_ITEMS = 'TransactWriteItems',

  /** TransactGetItems */
  TRANSACT_GET_ITEMS = 'TransactGetItems',

  /** ExecuteTransaction */
  EXECUTE_TRANSACTION = 'ExecuteTransaction',

  /** BatchExecuteStatement */
  BATCH_EXECUTE_STATEMENT = 'BatchExecuteStatement',

  /** ExecuteStatement */
  EXECUTE_STATEMENT = 'ExecuteStatement',
}

/**
 * Options for configuring a system errors metric that considers multiple operations.
 */
export interface SystemErrorsForOperationsMetricOptions extends cloudwatch.MetricOptions {

  /**
   * The operations to apply the metric to.
   *
   * @default - All operations available by DynamoDB tables will be considered.
   */
  readonly operations?: Operation[];
}

/**
 * Options for configuring metrics that considers multiple operations.
 */
export interface OperationsMetricOptions extends SystemErrorsForOperationsMetricOptions {}

/**
 * Represents an attribute for describing the key schema for the table
 * and indexes.
 */
export interface Attribute {
  /**
   * The name of an attribute.
   */
  readonly name: string;

  /**
   * The data type of an attribute.
   */
  readonly type: AttributeType;
}

/**
 * Reference to WarmThroughput for a DynamoDB table
 */
export interface WarmThroughput {
  /**
   * Configures the number of read units per second a table will be able to handle instantly
   * @default - no readUnitsPerSecond configured
   */
  readonly readUnitsPerSecond?: number;
  /**
   * Configures the number of write units per second a table will be able to handle instantly
   * @default - no writeUnitsPerSecond configured
   */
  readonly writeUnitsPerSecond?: number;
}

/**
 * Reference to PointInTimeRecovey Specification
 * for continuous backups
 */
export interface PointInTimeRecoverySpecification {
  /**
   * Indicates whether point in time recovery is enabled (true) or disabled (false) on the table.
   * @default false
   */
  readonly pointInTimeRecoveryEnabled: boolean;
  /**
   * The number of preceding days for which continuous backups are taken and maintained.
   * Your table data is only recoverable to any point-in-time from within the configured recovery period.
   * If no value is provided, the value will default to 35.
   * @default 35
   */
  readonly recoveryPeriodInDays?: number;
}

/**
 * Data types for attributes within a table
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.NamingRulesDataTypes.html#HowItWorks.DataTypes
 */
export enum AttributeType {
  /**
   * Up to 400KiB of binary data (which must be encoded as base64 before sending to DynamoDB)
   */
  BINARY = 'B',

  /**
   * Numeric values made of up to 38 digits (positive, negative or zero)
   */
  NUMBER = 'N',

  /**
   * Up to 400KiB of UTF-8 encoded text
   */
  STRING = 'S',
}

/**
 * DynamoDB's Read/Write capacity modes.
 */
export enum BillingMode {
  /**
   * Pay only for what you use. You don't configure Read/Write capacity units.
   */
  PAY_PER_REQUEST = 'PAY_PER_REQUEST',

  /**
   * Explicitly specified Read/Write capacity units.
   */
  PROVISIONED = 'PROVISIONED',
}

/**
 * DynamoDB's Contributor Insights Mode
 * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-dynamodb-table-contributorinsightsspecification.html
 */
export enum ContributorInsightsMode {
  /**
   * Emits metrics for all read and write requests, whether successful or throttled.
   */
  ACCESSED_AND_THROTTLED_KEYS = 'ACCESSED_AND_THROTTLED_KEYS',

  /**
   * Emits metrics for read and write requests that were throttled.
   */
  THROTTLED_KEYS = 'THROTTLED_KEYS',
}

/**
 * The replication mode for global table settings across multiple accounts.
 *
 * Note: In a multi-account global table, you cannot make changes to a synchronized setting using CDK.
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/V2globaltables_MA_HowItWorks.html
 */
export enum GlobalTableSettingsReplicationMode {
  /**
   * All synchronizable settings are replicated across all replicas.
   *
   * Synchronizable settings include: billing mode, provisioned throughput, auto-scaling,
   * on-demand throughput, warm throughput, TTL, streams view type, and GSIs.
   *
   * Note: Some settings are always synchronized (key schema, LSIs) and some are never
   * synchronized (table class, SSE, deletion protection, PITR, tags, resource policy, CCI).
   */
  ALL = 'ENABLED',
}

/**
 * Reference to ContributorInsightsSpecification
 */
export interface ContributorInsightsSpecification {
  /**
   * Indicates whether contributor insights is enabled.
   * @default false
   */
  readonly enabled: boolean;
  /**
   * Indicates the type of metrics captured by contributor insights.
   * @default ACCESSED_AND_THROTTLED_KEYS
   */
  readonly mode?: ContributorInsightsMode;
}

/**
 * The set of attributes that are projected into the index
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Projection.html
 */
export enum ProjectionType {
  /**
   * Only the index and primary keys are projected into the index.
   */
  KEYS_ONLY = 'KEYS_ONLY',

  /**
   * Only the specified table attributes are projected into the index. The list
   * of projected attributes is in `nonKeyAttributes`.
   */
  INCLUDE = 'INCLUDE',

  /**
   * All of the table attributes are projected into the index.
   */
  ALL = 'ALL',
}

/**
 * DynamoDB's table class.
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.TableClasses.html
 */
export enum TableClass {
  /**
   * Default table class for DynamoDB.
   */
  STANDARD = 'STANDARD',

  /**
   * Table class for DynamoDB that reduces storage costs compared to existing DynamoDB
   * standard tables.
   */
  STANDARD_INFREQUENT_ACCESS = 'STANDARD_INFREQUENT_ACCESS',
}

/**
 * Global table multi-region consistency mode.
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/V2globaltables_HowItWorks.html#V2globaltables_HowItWorks.consistency-modes-mrsc
 */
export enum MultiRegionConsistency {
  /**
   * Default consistency mode for Global Tables.
   * Multi-region eventual consistency.
   */
  EVENTUAL = 'EVENTUAL',
  /**
   * Multi-region strong consistency.
   */
  STRONG = 'STRONG',
}

/**
 * What kind of server-side encryption to apply to this table.
 */
export enum TableEncryption {
  /**
   * Server-side KMS encryption with a master key owned by AWS.
   */
  DEFAULT = 'AWS_OWNED',

  /**
   * Server-side KMS encryption with a customer master key managed by customer.
   * If `encryptionKey` is specified, this key will be used, otherwise, one will be defined.
   *
   * > **NOTE**: if `encryptionKey` is not specified and the `Table` construct creates
   * > a KMS key for you, the key will be created with default permissions. If you are using
   * > CDKv2, these permissions will be sufficient to enable the key for use with DynamoDB tables.
   * > If you are using CDKv1, make sure the feature flag `@aws-cdk/aws-kms:defaultKeyPolicies`
   * > is set to `true` in your `cdk.json`.
   */
  CUSTOMER_MANAGED = 'CUSTOMER_MANAGED',

  /**
   * Server-side KMS encryption with a master key managed by AWS.
   */
  AWS_MANAGED = 'AWS_MANAGED',
}

/**
 * When an item in the table is modified, StreamViewType determines what information
 * is written to the stream for this table.
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_StreamSpecification.html
 */
export enum StreamViewType {
  /**
   * The entire item, as it appears after it was modified, is written to the stream.
   */
  NEW_IMAGE = 'NEW_IMAGE',

  /**
   * The entire item, as it appeared before it was modified, is written to the stream.
   */
  OLD_IMAGE = 'OLD_IMAGE',

  /**
   * Both the new and the old item images of the item are written to the stream.
   */
  NEW_AND_OLD_IMAGES = 'NEW_AND_OLD_IMAGES',

  /**
   * Only the key attributes of the modified item are written to the stream.
   */
  KEYS_ONLY = 'KEYS_ONLY',
}

/**
 * Properties for a secondary index
 */
export interface SecondaryIndexProps {
  /**
   * The name of the secondary index.
   */
  readonly indexName: string;

  /**
   * The set of attributes that are projected into the secondary index.
   * @default ALL
   */
  readonly projectionType?: ProjectionType;

  /**
   * The non-key attributes that are projected into the secondary index.
   * @default - No additional attributes
   */
  readonly nonKeyAttributes?: string[];
}

/**
 * The distance function used to perform vector similarity search on a vector index.
 *
 * To use a distance function that this class does not list, use
 * `VectorDistanceFunction.of()`.
 */
export class VectorDistanceFunction {
  /**
   * Cosine similarity.
   */
  public static readonly COSINE = new VectorDistanceFunction('COSINE');

  /**
   * Dot product.
   */
  public static readonly DOT_PRODUCT = new VectorDistanceFunction('DOT_PRODUCT');

  /**
   * Euclidean distance.
   */
  public static readonly EUCLIDEAN = new VectorDistanceFunction('EUCLIDEAN');

  /**
   * A distance function by its DynamoDB name, for example `COSINE`.
   *
   * @param value the value of the `DistanceFunction` property of the vector index
   */
  public static of(value: string): VectorDistanceFunction {
    return new VectorDistanceFunction(value);
  }

  /**
   * The value of the `DistanceFunction` property of the vector index, for example `COSINE`.
   */
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}

/**
 * The role an attribute plays within a vector index search schema.
 *
 * To use an element type that this class does not list, use
 * `SearchSchemaElementType.of()`.
 */
export class SearchSchemaElementType {
  /**
   * The attribute partitions the vector index. At most one HASH element is allowed.
   * When a HASH element is declared, queries against the index must provide a
   * search condition expression targeting it.
   */
  public static readonly HASH = new SearchSchemaElementType('HASH');

  /**
   * The attribute can be used as an inline filter when querying the vector index.
   * A search schema can contain at most 18 INLINE_FILTER elements.
   */
  public static readonly INLINE_FILTER = new SearchSchemaElementType('INLINE_FILTER');

  /**
   * A search schema element type by its DynamoDB name, for example `HASH`.
   *
   * @param value the value of the `SearchSchemaElementType` property of the search schema element
   */
  public static of(value: string): SearchSchemaElementType {
    return new SearchSchemaElementType(value);
  }

  /**
   * The value of the `SearchSchemaElementType` property of the search schema element, for example `HASH`.
   */
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}

/**
 * An element of a vector index search schema.
 *
 * A search schema defines the partitioning (HASH) and any additional inline
 * filters that are applied when performing a vector similarity search.
 */
export interface SearchSchemaElement {
  /**
   * The attribute (name and data type) participating in the search schema.
   *
   * The attribute type is used to generate the table's attribute definitions.
   */
  readonly attribute: Attribute;

  /**
   * The role this attribute plays in the search schema.
   */
  readonly type: SearchSchemaElementType;
}

/**
 * Properties for a vector index.
 *
 * Vector indexes enable similarity search over embedding attributes and can
 * only be used with tables in `PAY_PER_REQUEST` (on-demand) billing mode.
 *
 * You cannot change a vector index after you create it, because CloudFormation
 * does not support updates to vector index properties. To change a vector
 * index, add a new vector index with a different `indexName` and deploy. To
 * change `dimensions`, also store the new vectors in a different
 * `vectorAttribute`, because vector indexes that reference the same attribute
 * must all use the same number of dimensions. When your application searches
 * the new index, remove the old vector index in a later deployment. A single
 * stack update can add or remove only one index, either a global secondary
 * index or a vector index.
 */
export interface VectorIndexProps {
  /**
   * The name of the vector index.
   *
   * Index names must be unique across all global secondary indexes, local
   * secondary indexes, and vector indexes on the table. You cannot change
   * this value after you create the index.
   */
  readonly indexName: string;

  /**
   * The name of the attribute that contains the vector embedding.
   *
   * This attribute has an implicit type of List (`L`) and does not need to be
   * declared in the table's attribute definitions. You cannot change this
   * value after you create the index.
   */
  readonly vectorAttribute: string;

  /**
   * The number of dimensions of each vector stored in the index.
   *
   * Must be between 1 and 4096. All vector indexes on the same
   * `vectorAttribute` must use the same dimensions. You cannot change this
   * value after you create the index.
   */
  readonly dimensions: number;

  /**
   * The distance function used to perform vector similarity search.
   *
   * You cannot change this value after you create the index.
   */
  readonly distanceFunction: VectorDistanceFunction;

  /**
   * The search schema defining partitioning (HASH) and inline filters.
   *
   * A search schema can contain at most one HASH element and at most 18
   * INLINE_FILTER elements. You cannot change this value after you create the
   * index.
   *
   * Every attribute in the search schema must also be declared in the table's
   * attribute definitions, as the key attributes of a global secondary index
   * are. For each element whose attribute the table does not define yet, the
   * table adds an attribute definition with the name and type of the element's
   * `attribute`. It throws if the table already defines that attribute name
   * with another type.
   *
   * @default - no search schema
   */
  readonly searchSchema?: SearchSchemaElement[];

  /**
   * The set of attributes that are projected into the vector index.
   *
   * The vector attribute and search schema attributes are always included.
   * With `KEYS_ONLY` or `INCLUDE`, the vector attribute and each
   * INLINE_FILTER attribute count toward the limit of 100 projected attributes
   * in all indexes of the table, together with the `nonKeyAttributes` of the
   * table's indexes. An attribute that several indexes project counts once for
   * each of them. You cannot change this value after you create the index.
   *
   * @default ALL
   */
  readonly projectionType?: ProjectionType;

  /**
   * The non-key attributes that are projected into the vector index.
   *
   * You cannot change this value after you create the index.
   *
   * @default - no additional attributes
   */
  readonly nonKeyAttributes?: string[];
}

/**
 * Properties for a local secondary index
 */
export interface LocalSecondaryIndexProps extends SecondaryIndexProps {
  /**
   * The attribute of a sort key for the local secondary index.
   */
  readonly sortKey: Attribute;
}

/**
 * An interface that represents a DynamoDB Table - either created with the CDK, or an existing one.
 */
export interface ITable extends IResource, ITableRef {
  /**
   * Arn of the dynamodb table.
   *
   * @attribute
   */
  readonly tableArn: string;

  /**
   * Table name of the dynamodb table.
   *
   * @attribute
   */
  readonly tableName: string;

  /**
   * ARN of the table's stream, if there is one.
   *
   * @attribute
   */
  readonly tableStreamArn?: string;

  /**
   *
   * Optional KMS encryption key associated with this table.
   */
  readonly encryptionKey?: kms.IKey;

  /**
   * Adds an IAM policy statement associated with this table to an IAM
   * principal's policy.
   *
   * If `encryptionKey` is present, appropriate grants to the key needs to be added
   * separately using the `table.encryptionKey.grant*` methods.
   *
   * @param grantee The principal (no-op if undefined)
   * @param actions The set of actions to allow (i.e. "dynamodb:PutItem", "dynamodb:GetItem", ...)
   */
  grant(grantee: iam.IGrantable, ...actions: string[]): iam.Grant;

  /**
   * Adds an IAM policy statement associated with this table's stream to an
   * IAM principal's policy.
   *
   * If `encryptionKey` is present, appropriate grants to the key needs to be added
   * separately using the `table.encryptionKey.grant*` methods.
   *
   * @param grantee The principal (no-op if undefined)
   * @param actions The set of actions to allow (i.e. "dynamodb:DescribeStream", "dynamodb:GetRecords", ...)
   */
  grantStream(grantee: iam.IGrantable, ...actions: string[]): iam.Grant;

  /**
   * Permits an IAM principal all data read operations from this table:
   * BatchGetItem, GetRecords, GetShardIterator, Query, GetItem, Scan.
   *
   * Appropriate grants will also be added to the customer-managed KMS key
   * if one was configured.
   *
   * @param grantee The principal to grant access to
   */
  grantReadData(grantee: iam.IGrantable): iam.Grant;

  /**
   * Permits an IAM Principal to list streams attached to current dynamodb table.
   *
   * @param grantee The principal (no-op if undefined)
   */
  grantTableListStreams(grantee: iam.IGrantable): iam.Grant;

  /**
   * Permits an IAM principal all stream data read operations for this
   * table's stream:
   * DescribeStream, GetRecords, GetShardIterator, ListStreams.
   *
   * Appropriate grants will also be added to the customer-managed KMS key
   * if one was configured.
   *
   * @param grantee The principal to grant access to
   */
  grantStreamRead(grantee: iam.IGrantable): iam.Grant;

  /**
   * Permits an IAM principal all data write operations to this table:
   * BatchWriteItem, PutItem, UpdateItem, DeleteItem.
   *
   * Appropriate grants will also be added to the customer-managed KMS key
   * if one was configured.
   *
   * @param grantee The principal to grant access to
   */
  grantWriteData(grantee: iam.IGrantable): iam.Grant;

  /**
   * Permits an IAM principal to all data read/write operations to this table.
   * BatchGetItem, GetRecords, GetShardIterator, Query, GetItem, Scan,
   * BatchWriteItem, PutItem, UpdateItem, DeleteItem
   *
   * Appropriate grants will also be added to the customer-managed KMS key
   * if one was configured.
   *
   * @param grantee The principal to grant access to
   */
  grantReadWriteData(grantee: iam.IGrantable): iam.Grant;

  /**
   * Permits all DynamoDB operations ("dynamodb:*") to an IAM principal.
   *
   * Appropriate grants will also be added to the customer-managed KMS key
   * if one was configured.
   *
   * @param grantee The principal to grant access to
   */
  grantFullAccess(grantee: iam.IGrantable): iam.Grant;

  /**
   * Metric for the number of Errors executing all Lambdas
   */
  metric(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the consumed read capacity units
   *
   * @param props properties of a metric
   */
  metricConsumedReadCapacityUnits(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the consumed write capacity units
   *
   * @param props properties of a metric
   */
  metricConsumedWriteCapacityUnits(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the system errors
   *
   * @param props properties of a metric
   *
   * @deprecated use `metricSystemErrorsForOperations`
   */
  metricSystemErrors(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the system errors this table
   *
   * @param props properties of a metric
   *
   */
  metricSystemErrorsForOperations(props?: SystemErrorsForOperationsMetricOptions): cloudwatch.IMetric;

  /**
   * Metric for the user errors
   *
   * @param props properties of a metric
   */
  metricUserErrors(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the conditional check failed requests
   *
   * @param props properties of a metric
   */
  metricConditionalCheckFailedRequests(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for throttled requests
   *
   * @param props properties of a metric
   *
   * @deprecated use `metricThrottledRequestsForOperations`
   */
  metricThrottledRequests(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for throttled requests
   *
   * @param props properties of a metric
   *
   */
  metricThrottledRequestsForOperations(props?: OperationsMetricOptions): cloudwatch.IMetric;

  /**
   * Metric for the successful request latency
   *
   * @param props properties of a metric
   *
   */
  metricSuccessfulRequestLatency(props?: cloudwatch.MetricOptions): cloudwatch.Metric;
}

export function validateContributorInsights(
  contributorInsights: boolean | undefined,
  contributorInsightsSpecification: ContributorInsightsSpecification | undefined,
  deprecatedPropertyName: string,
  construct: Construct,
): ContributorInsightsSpecification | undefined {
  if (contributorInsightsSpecification !== undefined && contributorInsights !== undefined) {
    throw new ValidationError(lit`ContributorInsightsConflict`, `\`contributorInsightsSpecification\` and \`${deprecatedPropertyName}\` are set. Use \`contributorInsightsSpecification\` only.`, construct);
  }

  return contributorInsightsSpecification ??
    (contributorInsights !== undefined ? { enabled: contributorInsights } : undefined);
}

/**
 * A description of a key schema of an LSI, GSI or Table
 */
export interface KeySchema {
  /**
   * Partition key definition
   *
   * This array has at least one, but potentially multiple entries.  Together,
   * they form the partition key.
   */
  readonly partitionKeys: Attribute[];

  /**
   * Sort key definition
   *
   * This array has zero or more entries. Together, they form the sort key.
   */
  readonly sortKeys: Attribute[];
}

/**
 * A key schema that combines the legacy properties (singular keys) with the modern properties (multi-attribute keys)
 *
 * Picking from an existing type is an easy way to get these without having to copy/paste them all, but we could
 * have also done the copy/pasting. This type is never exported.
 */
type CompatibleKeySchema = Pick<GlobalSecondaryIndexProps, 'partitionKey' | 'partitionKeys' | 'sortKey' | 'sortKeys'>;

/**
 * Parse a backwards compatible key schema to a strictly multi-attribute key schema, and validate the contents
 */
export function parseKeySchema(schema: CompatibleKeySchema, scope: IConstruct): KeySchema {
  if ((schema.partitionKey === undefined) === (schema.partitionKeys === undefined)) {
    throw new ValidationError(lit`ExactlyOnePartitionKey`, 'Exactly one of \'partitionKey\', \'partitionKeys\' must be specified', scope);
  }
  if ((schema.sortKey !== undefined) && (schema.sortKeys !== undefined)) {
    throw new ValidationError(lit`AtMostOneSortKey`, 'At most one of \'sortKey\', \'sortKeys\' may be specified', scope);
  }

  const partitionKeys = schema.partitionKeys ?? (schema.partitionKey ? [schema.partitionKey] : []);
  const sortKeys = schema.sortKeys ?? (schema.sortKey ? [schema.sortKey] : []);

  if (partitionKeys.length === 0) {
    throw new ValidationError(lit`PartitionKeysRequired`, '\'partitionKeys\' must contain at least one element', scope);
  }

  if (partitionKeys.length > 4) {
    throw new ValidationError(lit`MaxPartitionKeysExceeded`, 'Maximum of 4 partition keys allowed', scope);
  }
  if (sortKeys.length > 4) {
    throw new ValidationError(lit`MaxSortKeysExceeded`, 'Maximum of 4 sort keys allowed', scope);
  }

  return { partitionKeys, sortKeys };
}
