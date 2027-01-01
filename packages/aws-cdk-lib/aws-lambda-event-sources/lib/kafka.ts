import { Construct } from 'constructs';
import type { BaseStreamEventSourceProps } from './stream';
import { StreamEventSource } from './stream';
import type { ISecurityGroup, IVpc, SubnetSelection } from '../../aws-ec2';
import * as iam from '../../aws-iam';
import type { IKey } from '../../aws-kms';
import * as lambda from '../../aws-lambda';
import type { ISchemaRegistry } from '../../aws-lambda/lib/schema-registry';
import type * as secretsmanager from '../../aws-secretsmanager';
import type { Duration } from '../../core';
import { Stack, Names, Annotations, Token, UnscopedValidationError, ValidationError } from '../../core';
import { md5hash } from '../../core/lib/helpers-internal';
import { lit } from '../../core/lib/private/literal-string';

/**
 * Properties for a Kafka event source
 */
export interface KafkaEventSourceProps extends BaseStreamEventSourceProps {
  /**
   * The Kafka topic to subscribe to
   */
  readonly topic: string;
  /**
   * The secret with the Kafka credentials, see https://docs.aws.amazon.com/msk/latest/developerguide/msk-password.html for details
   * This field is required if your Kafka brokers are accessed over the Internet
   *
   * @default none
   */
  readonly secret?: secretsmanager.ISecret;
  /**
   * The identifier for the Kafka consumer group to join. The consumer group ID must be unique among all your Kafka event sources. After creating a Kafka event source mapping with the consumer group ID specified, you cannot update this value.  The value must have a length between 1 and 200 and full the pattern `'[a-zA-Z0-9-\/*:_+=.@-]*'`.
   * When `consumptionMode` is `KafkaConsumptionMode.QUEUE`, this is the name of the share group.
   * @see https://docs.aws.amazon.com/lambda/latest/dg/with-msk.html#services-msk-consumer-group-id
   *
   * @default - none
   */
  readonly consumerGroupId?: string;

  /**
   * Add filter criteria to Event Source
   * @see https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventfiltering.html
   *
   * @default - none
   */
  readonly filters?: Array<{[key: string]: any}>;

  /**
   * Add Customer managed KMS key to encrypt Filter Criteria.
   * @see https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventfiltering.html
   * By default, Lambda will encrypt Filter Criteria using AWS managed keys
   * @see https://docs.aws.amazon.com/kms/latest/developerguide/concepts.html#aws-managed-cmk
   *
   * @default - none
   */
  readonly filterEncryption?: IKey;

  /**
   * Add an on Failure Destination for this Kafka event.
   *
   * Supported destinations:
   * - {@link KafkaDlq} - Send failed records to a Kafka topic
   * - SNS topics - Send failed records to an SNS topic
   * - SQS queues - Send failed records to an SQS queue
   * - S3 buckets - Send failed records to an S3 bucket
   *
   * @default - discarded records are ignored
   */
  readonly onFailure?: lambda.IEventSourceDlq;

  /**
   * The time from which to start reading, in Unix time seconds.
   *
   * @default - no timestamp
   */
  readonly startingPositionTimestamp?: number;

  /**
   * Specific configuration settings for a Kafka schema registry.
   *
   * @default - none
   */
  readonly schemaRegistryConfig?: ISchemaRegistry;

  /**
   * Configuration for logging verbosity from the event source mapping poller
   *
   * @default - No logging
   */
  readonly logLevel?: lambda.EventSourceMappingLogLevel;

  /**
   * Configuration for enhanced monitoring metrics collection
   *
   * @default - Enhanced monitoring is disabled
   */
  readonly metricsConfig?: lambda.MetricsConfig;
  /***
   * If the function returns an error, split the batch in two and retry.
   *
   * @default false
   */
  readonly bisectBatchOnError?: boolean;

  /**
   * The maximum age of a record that Lambda sends to a function for processing.
   *
   * The default value is -1, which sets the maximum age to infinite.
   * When the value is set to infinite, Lambda never discards old records.
   * Record are valid until it expires in the event source.
   *
   * @default -1
   */
  readonly maxRecordAge?: Duration;

  /***
   * Maximum number of retry attempts.
   *
   * Set to -1 for infinite retries (until the record expires in the event source).
   * `-1` isn't supported when `consumptionMode` is `KafkaConsumptionMode.QUEUE`.
   *
   * @default -1 (infinite retries) in stream mode, 0 in queue mode
   */
  readonly retryAttempts?: number;

  /***
   * Allow functions to return partially successful responses for a batch of records.
   *
   * @default false
   */
  readonly reportBatchItemFailures?: boolean;
}

/**
 * Properties for a MSK event source
 */
export interface ManagedKafkaEventSourceProps extends KafkaEventSourceProps {
  /**
   * An MSK cluster construct
   */
  readonly clusterArn: string;
}

/**
 * The authentication method to use with SelfManagedKafkaEventSource
 */
export enum AuthenticationMethod {
  /**
   * SASL_SCRAM_512_AUTH authentication method for your Kafka cluster
   */
  SASL_SCRAM_512_AUTH = 'SASL_SCRAM_512_AUTH',
  /**
   * SASL_SCRAM_256_AUTH authentication method for your Kafka cluster
   */
  SASL_SCRAM_256_AUTH = 'SASL_SCRAM_256_AUTH',
  /**
   * BASIC_AUTH (SASL/PLAIN) authentication method for your Kafka cluster
   */
  BASIC_AUTH = 'BASIC_AUTH',
  /**
   * CLIENT_CERTIFICATE_TLS_AUTH (mTLS) authentication method for your Kafka cluster
   */
  CLIENT_CERTIFICATE_TLS_AUTH = 'CLIENT_CERTIFICATE_TLS_AUTH',
}

/**
 * Properties for a self managed Kafka cluster event source.
 * If your Kafka cluster is only reachable via VPC make sure to configure it.
 */
export interface SelfManagedKafkaEventSourceProps extends KafkaEventSourceProps {
  /**
   * The list of host and port pairs that are the addresses of the Kafka brokers in a "bootstrap" Kafka cluster that
   * a Kafka client connects to initially to bootstrap itself. They are in the format `abc.xyz.com:xxxx`.
   */
  readonly bootstrapServers: string[];

  /**
   * If your Kafka brokers are only reachable via VPC provide the VPC here
   *
   * @default none
   */
  readonly vpc?: IVpc;

  /**
   * If your Kafka brokers are only reachable via VPC, provide the subnets selection here
   *
   * @default - none, required if setting vpc
   */
  readonly vpcSubnets?: SubnetSelection;

  /**
   * If your Kafka brokers are only reachable via VPC, provide the security group here
   *
   * @default - none, required if setting vpc
   */
  readonly securityGroup?: ISecurityGroup;

  /**
   * How Lambda reads records from the Kafka topic.
   *
   * **Queue mode requires Kafka 4.2.0 or later.** `KafkaConsumptionMode.QUEUE` reads the topic as
   * a Kafka share group, so records in a partition can be processed in parallel. In queue mode,
   * `startingPosition`, `startingPositionTimestamp` and `maxBatchingWindow` are not supported, `retryAttempts` must be
   * between 0 and 10000 and defaults to 0 (and, as in stream mode, requires provisioned mode), and
   * `consumerGroupId` is the name of the share group. The consumption mode can't be changed after the event source
   * mapping is created.
   *
   * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-properties-lambda-eventsourcemapping-selfmanagedkafkaeventsourceconfig.html
   *
   * @default - Lambda reads the topic in stream mode (`KafkaConsumptionMode.STREAM`)
   */
  readonly consumptionMode?: lambda.KafkaConsumptionMode;

  /**
   * The authentication method for your Kafka cluster
   *
   * @default AuthenticationMethod.SASL_SCRAM_512_AUTH
   */
  readonly authenticationMethod?: AuthenticationMethod;

  /**
   * The secret with the root CA certificate used by your Kafka brokers for TLS encryption
   * This field is required if your Kafka brokers use certificates signed by a private CA
   *
   * @default - none
   */
  readonly rootCACertificate?: secretsmanager.ISecret;
}

/**
 * Use a MSK cluster as a streaming source for AWS Lambda
 *
 * @example
 * import { ManagedKafkaEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
 * import { StartingPosition, Function } from 'aws-cdk-lib/aws-lambda';
 *
 * // With provisioned pollers and poller group for cost optimization
 * declare const myFunction: Function;
 * myFunction.addEventSource(new ManagedKafkaEventSource({
 *   clusterArn: 'arn:aws:kafka:us-east-1:123456789012:cluster/my-cluster/abcd1234-abcd-cafe-abab-9876543210ab-4',
 *   topic: 'orders-topic',
 *   startingPosition: StartingPosition.LATEST,
 *   provisionedPollerConfig: {
 *     minimumPollers: 2,
 *     maximumPollers: 10,
 *     pollerGroupName: 'shared-kafka-pollers',
 *   },
 * }));
 */
export class ManagedKafkaEventSource extends StreamEventSource {
  // This is to work around JSII inheritance problems
  private innerProps: ManagedKafkaEventSourceProps;
  private _eventSourceMappingId?: string = undefined;
  private _eventSourceMappingArn?: string = undefined;

  constructor(props: ManagedKafkaEventSourceProps) {
    super(props);
    this.innerProps = props;

    if (props.startingPosition === undefined) {
      throw new UnscopedValidationError(lit`StartingPositionRequired`, 'startingPosition must be set for ManagedKafkaEventSource');
    }

    if (props.metricsConfig) {
      if (!props.metricsConfig.metrics || props.metricsConfig.metrics.length === 0) {
        throw new UnscopedValidationError(lit`MetricsconfigContainLeastMetric`, 'MetricsConfig must contain at least one metric type. Specify one or more metrics from lambda.MetricType (EVENT_COUNT, ERROR_COUNT, KAFKA_METRICS)');
      }
    }
  }

  public bind(target: lambda.IFunction) {
    if (this.innerProps.startingPosition === lambda.StartingPosition.AT_TIMESTAMP && !this.innerProps.startingPositionTimestamp) {
      Annotations.of(target).addWarningV2('@aws-cdk/aws-lambda-event-source:needStartingPositionTimestamp', 'startingPositionTimestamp must be provided when startingPosition is AT_TIMESTAMP');
    }

    if (this.innerProps.startingPosition !== lambda.StartingPosition.AT_TIMESTAMP && this.innerProps.startingPositionTimestamp) {
      Annotations.of(target).addWarningV2('@aws-cdk/aws-lambda-event-source:invalidStartingPosition', 'startingPositionTimestamp can only be used when startingPosition is AT_TIMESTAMP');
    }

    const eventSourceMapping = target.addEventSourceMapping(
      `KafkaEventSource:${Names.nodeUniqueId(target.node)}${topicIdComponent(target, this.innerProps.topic)}`,
      this.enrichMappingOptions({
        eventSourceArn: this.innerProps.clusterArn,
        filters: this.innerProps.filters,
        filterEncryption: this.innerProps.filterEncryption,
        startingPosition: this.innerProps.startingPosition,
        startingPositionTimestamp: this.innerProps.startingPositionTimestamp,
        sourceAccessConfigurations: this.sourceAccessConfigurations(),
        kafkaTopic: this.innerProps.topic,
        kafkaConsumerGroupId: this.innerProps.consumerGroupId,
        onFailure: this.innerProps.onFailure,
        supportS3OnFailureDestination: true,
        provisionedPollerConfig: this.innerProps.provisionedPollerConfig,
        schemaRegistryConfig: this.innerProps.schemaRegistryConfig,
        logLevel: this.innerProps.logLevel,
        metricsConfig: this.innerProps.metricsConfig,
        bisectBatchOnError: this.innerProps.bisectBatchOnError,
        retryAttempts: this.innerProps.retryAttempts,
        reportBatchItemFailures: this.innerProps.reportBatchItemFailures,
        maxRecordAge: this.innerProps.maxRecordAge,
      }),
    );

    this._eventSourceMappingId = eventSourceMapping.eventSourceMappingId;
    this._eventSourceMappingArn = eventSourceMapping.eventSourceMappingArn;

    if (this.innerProps.secret !== undefined) {
      this.innerProps.secret.grantRead(target);
    }

    target.addToRolePolicy(new iam.PolicyStatement(
      {
        actions: ['kafka:DescribeCluster', 'kafka:GetBootstrapBrokers', 'kafka:ListScramSecrets'],
        resources: [this.innerProps.clusterArn],
      },
    ));

    target.role?.addManagedPolicy(iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaMSKExecutionRole'));
  }

  private sourceAccessConfigurations() {
    const sourceAccessConfigurations = [];
    if (this.innerProps.secret !== undefined) {
      // "Amazon MSK only supports SCRAM-SHA-512 authentication." from https://docs.aws.amazon.com/msk/latest/developerguide/msk-password.html#msk-password-limitations
      sourceAccessConfigurations.push({
        type: lambda.SourceAccessConfigurationType.SASL_SCRAM_512_AUTH,
        uri: this.innerProps.secret.secretArn,
      });
    }

    return sourceAccessConfigurations.length === 0
      ? undefined
      : sourceAccessConfigurations;
  }

  /**
   * The identifier for this EventSourceMapping
   */
  public get eventSourceMappingId(): string {
    if (!this._eventSourceMappingId) {
      throw new UnscopedValidationError(lit`KafkaEventSourceYetBound`, 'KafkaEventSource is not yet bound to an event source mapping');
    }
    return this._eventSourceMappingId;
  }

  /**
   * The ARN for this EventSourceMapping
   */
  public get eventSourceMappingArn(): string {
    if (!this._eventSourceMappingArn) {
      throw new UnscopedValidationError(lit`KafkaEventSourceYetBound`, 'KafkaEventSource is not yet bound to an event source mapping');
    }
    return this._eventSourceMappingArn;
  }
}

/**
 * Use a self hosted Kafka installation as a streaming source for AWS Lambda.
 *
 * @example
 * import { SelfManagedKafkaEventSource, AuthenticationMethod } from 'aws-cdk-lib/aws-lambda-event-sources';
 * import { StartingPosition, Function } from 'aws-cdk-lib/aws-lambda';
 * import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
 *
 * // With provisioned pollers and poller group for cost optimization
 * declare const myFunction: Function;
 * declare const kafkaCredentials: ISecret;
 * myFunction.addEventSource(new SelfManagedKafkaEventSource({
 *   bootstrapServers: ['kafka-broker1.example.com:9092', 'kafka-broker2.example.com:9092'],
 *   topic: 'events-topic',
 *   secret: kafkaCredentials,
 *   startingPosition: StartingPosition.LATEST,
 *   authenticationMethod: AuthenticationMethod.SASL_SCRAM_512_AUTH,
 *   provisionedPollerConfig: {
 *     minimumPollers: 1,
 *     maximumPollers: 8,
 *     pollerGroupName: 'self-managed-kafka-group', // Group pollers to reduce costs
 *   },
 * }));
 */
export class SelfManagedKafkaEventSource extends StreamEventSource {
  // This is to work around JSII inheritance problems
  private innerProps: SelfManagedKafkaEventSourceProps;

  constructor(props: SelfManagedKafkaEventSourceProps) {
    super(props);
    if (props.vpc) {
      if (!props.securityGroup) {
        throw new UnscopedValidationError(lit`MustBeSecuritygroupProviding`, 'securityGroup must be set when providing vpc');
      }
      if (!props.vpcSubnets) {
        throw new UnscopedValidationError(lit`MustBeVpcsubnetsProviding`, 'vpcSubnets must be set when providing vpc');
      }
    } else if (!props.secret) {
      throw new UnscopedValidationError(lit`MustBeSecretKafkaBrokers`, 'secret must be set if Kafka brokers accessed over Internet');
    }

    if (props.startingPosition === lambda.StartingPosition.AT_TIMESTAMP && !props.startingPositionTimestamp) {
      throw new UnscopedValidationError(lit`StartingPositionTimestampProvidedStarting`, 'startingPositionTimestamp must be provided when startingPosition is AT_TIMESTAMP');
    }

    if (props.startingPosition !== lambda.StartingPosition.AT_TIMESTAMP && props.startingPositionTimestamp) {
      throw new UnscopedValidationError(lit`StartingPositionTimestampStartingPosition`, 'startingPositionTimestamp can only be used when startingPosition is AT_TIMESTAMP');
    }

    // Stream mode (the default) needs a starting position. Queue mode doesn't support one; that,
    // and other queue-mode rules, are validated by EventSourceMapping. Custom modes are not checked.
    const mode = props.consumptionMode?.mode;
    const isStreamMode = mode === undefined || mode === lambda.KafkaConsumptionMode.STREAM.mode;
    if (isStreamMode && props.startingPosition === undefined) {
      throw new UnscopedValidationError(lit`StartingPositionRequired`, 'startingPosition must be set for SelfManagedKafkaEventSource when consumptionMode is STREAM (the default)');
    }

    if (props.metricsConfig) {
      if (!props.metricsConfig.metrics || props.metricsConfig.metrics.length === 0) {
        throw new UnscopedValidationError(lit`MetricsconfigContainLeastMetric`, 'MetricsConfig must contain at least one metric type. Specify one or more metrics from lambda.MetricType (EVENT_COUNT, ERROR_COUNT, KAFKA_METRICS)');
      }
    }

    this.innerProps = props;
  }

  public bind(target: lambda.IFunction) {
    if (!(Construct.isConstruct(target))) { throw new ValidationError(lit`FunctionConstructUnexpectedError`, 'Function is not a construct. Unexpected error.', target); }
    target.addEventSourceMapping(
      this.mappingId(target),
      this.enrichMappingOptions({
        filters: this.innerProps.filters,
        filterEncryption: this.innerProps.filterEncryption,
        kafkaBootstrapServers: this.innerProps.bootstrapServers,
        kafkaTopic: this.innerProps.topic,
        kafkaConsumerGroupId: this.innerProps.consumerGroupId,
        kafkaConsumptionMode: this.innerProps.consumptionMode,
        startingPosition: this.innerProps.startingPosition,
        startingPositionTimestamp: this.innerProps.startingPositionTimestamp,
        sourceAccessConfigurations: this.sourceAccessConfigurations(),
        onFailure: this.innerProps.onFailure,
        supportS3OnFailureDestination: true,
        provisionedPollerConfig: this.innerProps.provisionedPollerConfig,
        schemaRegistryConfig: this.innerProps.schemaRegistryConfig,
        logLevel: this.innerProps.logLevel,
        metricsConfig: this.innerProps.metricsConfig,
        bisectBatchOnError: this.innerProps.bisectBatchOnError,
        retryAttempts: this.innerProps.retryAttempts,
        reportBatchItemFailures: this.innerProps.reportBatchItemFailures,
        maxRecordAge: this.innerProps.maxRecordAge,
      }),
    );

    if (this.innerProps.secret !== undefined) {
      this.innerProps.secret.grantRead(target);
    }
  }

  private mappingId(target: lambda.IFunction) {
    const idHash = md5hash(JSON.stringify(Stack.of(target).resolve(this.innerProps.bootstrapServers)));
    return `KafkaEventSource:${idHash}:${topicIdComponent(target, this.innerProps.topic)}`;
  }

  private sourceAccessConfigurations() {
    let authType;
    switch (this.innerProps.authenticationMethod) {
      case AuthenticationMethod.BASIC_AUTH:
        authType = lambda.SourceAccessConfigurationType.BASIC_AUTH;
        break;
      case AuthenticationMethod.CLIENT_CERTIFICATE_TLS_AUTH:
        authType = lambda.SourceAccessConfigurationType.CLIENT_CERTIFICATE_TLS_AUTH;
        break;
      case AuthenticationMethod.SASL_SCRAM_256_AUTH:
        authType = lambda.SourceAccessConfigurationType.SASL_SCRAM_256_AUTH;
        break;
      case AuthenticationMethod.SASL_SCRAM_512_AUTH:
      default:
        authType = lambda.SourceAccessConfigurationType.SASL_SCRAM_512_AUTH;
        break;
    }

    const sourceAccessConfigurations = [];
    if (this.innerProps.secret !== undefined) {
      sourceAccessConfigurations.push({ type: authType, uri: this.innerProps.secret.secretArn });
    }

    if (this.innerProps.rootCACertificate !== undefined) {
      sourceAccessConfigurations.push({
        type: lambda.SourceAccessConfigurationType.SERVER_ROOT_CA_CERTIFICATE,
        uri: this.innerProps.rootCACertificate.secretArn,
      });
    }

    if (this.innerProps.vpcSubnets !== undefined && this.innerProps.securityGroup !== undefined) {
      sourceAccessConfigurations.push({
        type: lambda.SourceAccessConfigurationType.VPC_SECURITY_GROUP,
        uri: this.innerProps.securityGroup.securityGroupId,
      },
      );
      this.innerProps.vpc?.selectSubnets(this.innerProps.vpcSubnets).subnetIds.forEach((id) => {
        sourceAccessConfigurations.push({ type: lambda.SourceAccessConfigurationType.VPC_SUBNET, uri: id });
      });
    }

    return sourceAccessConfigurations.length === 0
      ? undefined
      : sourceAccessConfigurations;
  }
}

/**
 * Returns the part of the event source mapping ID that identifies the topic.
 *
 * Construct IDs cannot contain unresolved tokens, so a topic name that is only known
 * at deploy time is replaced by a hash of the expression it resolves to. Literal topic
 * names are returned as they are, which keeps existing logical IDs unchanged.
 */
function topicIdComponent(target: lambda.IFunction, topic: string): string {
  return Token.isUnresolved(topic) ? md5hash(JSON.stringify(Stack.of(target).resolve(topic))) : topic;
}
