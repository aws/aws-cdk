import { EOL } from 'os';
import * as appscaling from 'aws-cdk-lib/aws-applicationautoscaling';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as sagemaker from 'aws-cdk-lib/aws-sagemaker';
import { CfnEndpoint } from 'aws-cdk-lib/aws-sagemaker';
import * as cdk from 'aws-cdk-lib/core';
import { memoizedGetter } from 'aws-cdk-lib/core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from 'aws-cdk-lib/core/lib/metadata-resource';
import { propertyInjectable } from 'aws-cdk-lib/core/lib/prop-injectable';
import type { Construct } from 'constructs';
import type { IEndpointConfig, InstanceProductionVariant } from './endpoint-config';
import { EndpointConfig } from './endpoint-config';
import type { InstanceType } from './instance-type';
import { sameEnv } from './private/util';
import { ScalableInstanceCount } from './scalable-instance-count';

/*
 * Amazon SageMaker automatic scaling doesn't support automatic scaling for burstable instances such
 * as T2, because they already allow for increased capacity under increased workloads.
 * https://docs.aws.amazon.com/sagemaker/latest/dg/endpoint-auto-scaling-add-console.html
 */
const BURSTABLE_INSTANCE_TYPE_PREFIXES = Object.entries(ec2.InstanceClass)
  .filter(([name, _]) => name.startsWith('T'))
  .map(([_, prefix]) => `ml.${prefix}.`);

// IEndpoint is stabilized so that it can be used in aws-apigateway SagemakerIntegration
// Exposing it again here so that there is no breakage to aws-sagemaker-alpha
/**
 * The Interface for a SageMaker Endpoint resource.
 */
export interface IEndpoint extends sagemaker.IEndpoint {}

/**
 * Represents the features common to all production variant types (e.g., instance, serverless) that
 * have been associated with an endpoint.
 */
interface IEndpointProductionVariant {
  /**
   * The name of the production variant.
   */
  readonly variantName: string;
  /**
   * Return the given named metric for Endpoint
   *
   * @default - sum over 5 minutes
   */
  metric(namespace: string, metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric;
}

/**
 * Represents an instance production variant that has been associated with an endpoint.
 */
export interface IEndpointInstanceProductionVariant extends IEndpointProductionVariant {
  /**
   * Metric for the number of invocations
   *
   * @default - sum over 5 minutes
   */
  metricInvocations(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the number of invocations per instance
   *
   * @default - sum over 5 minutes
   */
  metricInvocationsPerInstance(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for model latency
   *
   * @default - average over 5 minutes
   */
  metricModelLatency(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for overhead latency
   *
   * @default - average over 5 minutes
   */
  metricOverheadLatency(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for the number of invocations by HTTP response code
   *
   * @default - sum over 5 minutes
   */
  metricInvocationResponseCode(responseCode: InvocationHttpResponseCode, props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for disk utilization
   *
   * @default - average over 5 minutes
   */
  metricDiskUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for CPU utilization
   *
   * @default - average over 5 minutes
   */
  metricCpuUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for memory utilization
   *
   * @default - average over 5 minutes
   */
  metricMemoryUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for GPU utilization
   *
   * @default - average over 5 minutes
   */
  metricGpuUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Metric for GPU memory utilization
   *
   * @default - average over 5 minutes
   */
  metricGpuMemoryUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric;

  /**
   * Enable autoscaling for SageMaker Endpoint production variant
   *
   * @param scalingProps - EnableScalingProps
   */
  autoScaleInstanceCount(scalingProps: appscaling.EnableScalingProps): ScalableInstanceCount;
}

class EndpointInstanceProductionVariant implements IEndpointInstanceProductionVariant {
  public readonly variantName: string;
  private readonly endpoint: Endpoint;
  private readonly initialInstanceCount: number;
  private readonly instanceType: InstanceType;
  private scalableInstanceCount?: ScalableInstanceCount;

  constructor(endpoint: Endpoint, variant: InstanceProductionVariant) {
    this.initialInstanceCount = variant.initialInstanceCount;
    this.instanceType = variant.instanceType;
    this.variantName = variant.variantName;
    this.endpoint = endpoint;
  }

  public metric(
    namespace: string,
    metricName: string,
    props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return new cloudwatch.Metric({
      namespace,
      metricName,
      dimensionsMap: {
        EndpointName: this.endpoint.endpointName,
        VariantName: this.variantName,
      },
      statistic: 'Sum',
      ...props,
    });
  }

  public metricInvocations(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('AWS/SageMaker', 'Invocations', props);
  }

  public metricInvocationsPerInstance(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('AWS/SageMaker', 'InvocationsPerInstance', props);
  }

  public metricModelLatency(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('AWS/SageMaker', 'ModelLatency', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricOverheadLatency(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('AWS/SageMaker', 'OverheadLatency', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricInvocationResponseCode(
    responseCode: InvocationHttpResponseCode,
    props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('AWS/SageMaker', responseCode, props);
  }

  public metricDiskUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('/aws/sagemaker/Endpoints', 'DiskUtilization', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricCpuUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('/aws/sagemaker/Endpoints', 'CPUUtilization', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricMemoryUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('/aws/sagemaker/Endpoints', 'MemoryUtilization', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricGpuUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('/aws/sagemaker/Endpoints', 'GPUUtilization', {
      statistic: 'Average',
      ...props,
    });
  }

  public metricGpuMemoryUtilization(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('/aws/sagemaker/Endpoints', 'GPUMemoryUtilization', {
      statistic: 'Average',
      ...props,
    });
  }

  public autoScaleInstanceCount(scalingProps: appscaling.EnableScalingProps): ScalableInstanceCount {
    const errors: string[] = [];
    if (scalingProps.minCapacity && scalingProps.minCapacity > this.initialInstanceCount) {
      errors.push(`minCapacity cannot be greater than initial instance count: ${this.initialInstanceCount}`);
    }
    if (scalingProps.maxCapacity && scalingProps.maxCapacity < this.initialInstanceCount) {
      errors.push(`maxCapacity cannot be less than initial instance count: ${this.initialInstanceCount}`);
    }
    if (BURSTABLE_INSTANCE_TYPE_PREFIXES.some(prefix => this.instanceType.toString().startsWith(prefix))) {
      errors.push(`AutoScaling not supported for burstable instance types like ${this.instanceType}`);
    }
    if (this.scalableInstanceCount) {
      errors.push('AutoScaling of task count already enabled for this service');
    }

    if (errors.length > 0) {
      throw new Error(`Invalid Application Auto Scaling configuration: ${errors.join(EOL)}`);
    }

    return this.scalableInstanceCount = new ScalableInstanceCount(this.endpoint, 'InstanceCount', {
      serviceNamespace: appscaling.ServiceNamespace.SAGEMAKER,
      resourceId: `endpoint/${this.endpoint.endpointName}/variant/${this.variantName}`,
      dimension: 'sagemaker:variant:DesiredInstanceCount',
      role: this.makeScalingRole(),
      minCapacity: scalingProps.minCapacity || this.initialInstanceCount,
      maxCapacity: scalingProps.maxCapacity || this.initialInstanceCount,
    });
  }

  /**
   * Return the service linked role which will automatically be created by Application Auto Scaling
   * for scaling purposes.
   *
   * @see https://docs.aws.amazon.com/autoscaling/application/userguide/application-auto-scaling-service-linked-roles.html
   */
  private makeScalingRole(): iam.IRole {
    // Use a Service Linked Role.
    return iam.Role.fromRoleArn(this.endpoint, 'ScalingRole', cdk.Stack.of(this.endpoint).formatArn({
      service: 'iam',
      region: '',
      resource: 'role/aws-service-role/sagemaker.application-autoscaling.amazonaws.com',
      resourceName: 'AWSServiceRoleForApplicationAutoScaling_SageMakerEndpoint',
    }));
  }
}

/**
 * Represents an Endpoint resource defined outside this stack.
 */
export interface EndpointAttributes {
  /**
   * The ARN of this endpoint.
   */
  readonly endpointArn: string;
}

abstract class EndpointBase extends cdk.Resource implements IEndpoint {
  /**
   * The ARN of the endpoint.
   *
   * @attribute
   */
  public abstract readonly endpointArn: string;

  /**
   * The name of the endpoint.
   *
   * @attribute
   */
  public abstract readonly endpointName: string;

  /**
   * Permits an IAM principal to invoke this endpoint
   * [disable-awslint:no-grants]
   * @param grantee - The principal to grant access to
   */
  public grantInvoke(grantee: iam.IGrantable) {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: ['sagemaker:InvokeEndpoint'],
      resourceArns: [this.endpointArn],
    });
  }

  public get endpointRef(): sagemaker.EndpointReference {
    return {
      endpointArn: this.endpointArn,
    };
  }
}

/**
 * Construction properties for a SageMaker Endpoint.
 */
export interface EndpointProps {
  /**
   * Name of the endpoint.
   *
   * @default - AWS CloudFormation generates a unique physical ID and uses that ID for the
   * endpoint's name.
   */
  readonly endpointName?: string;

  /**
   * The endpoint configuration to use for this endpoint.
   */
  readonly endpointConfig: IEndpointConfig;
}

/**
 * HTTP response codes for Endpoint invocations
 */
export enum InvocationHttpResponseCode {
  /**
   * 4xx response codes from Endpoint invocations
   */
  INVOCATION_4XX_ERRORS = 'Invocation4XXErrors',

  /**
   * 5xx response codes from Endpoint invocations
   */
  INVOCATION_5XX_ERRORS = 'Invocation5XXErrors',
}

/**
 * Defines a SageMaker endpoint.
 */
@propertyInjectable
export class Endpoint extends EndpointBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = '@aws-cdk.aws-sagemaker-alpha.Endpoint';

  /**
   * Imports an Endpoint defined either outside the CDK or in a different CDK stack.
   * @param scope - the Construct scope.
   * @param id - the resource id.
   * @param endpointArn - the ARN of the endpoint.
   */
  public static fromEndpointArn(scope: Construct, id: string, endpointArn: string): IEndpoint {
    return Endpoint.fromEndpointAttributes(scope, id, { endpointArn });
  }

  /**
   * Imports an Endpoint defined either outside the CDK or in a different CDK stack.
   * @param scope - the Construct scope.
   * @param id - the resource id.
   * @param endpointName - the name of the endpoint.
   */
  public static fromEndpointName(scope: Construct, id: string, endpointName: string): IEndpoint {
    const endpointArn = cdk.Stack.of(scope).formatArn({
      service: 'sagemaker',
      resource: 'endpoint',
      resourceName: endpointName,
    });
    return Endpoint.fromEndpointAttributes(scope, id, { endpointArn });
  }

  /**
   * Imports an Endpoint defined either outside the CDK or in a different CDK stack.
   * @param scope - the Construct scope.
   * @param id - the resource id.
   * @param attrs - the attributes of the endpoint to import.
   */
  public static fromEndpointAttributes(scope: Construct, id: string, attrs: EndpointAttributes): IEndpoint {
    const endpointArn = attrs.endpointArn;
    const endpointName = cdk.Stack.of(scope).splitArn(endpointArn, cdk.ArnFormat.SLASH_RESOURCE_NAME).resourceName!;

    class Import extends EndpointBase {
      public readonly endpointArn = endpointArn;
      public readonly endpointName = endpointName;

      constructor(s: Construct, i: string) {
        super(s, i, {
          environmentFromArn: endpointArn,
        });
      }
    }

    return new Import(scope, id);
  }

  private readonly endpointConfig: IEndpointConfig;
  private resource: CfnEndpoint;

  constructor(scope: Construct, id: string, props: EndpointProps) {
    super(scope, id, {
      physicalName: props.endpointName,
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.validateEnvironmentCompatibility(props.endpointConfig);
    this.endpointConfig = props.endpointConfig;

    // create the endpoint resource
    this.resource = new CfnEndpoint(this, 'Endpoint', {
      endpointConfigName: props.endpointConfig.endpointConfigName,
      endpointName: this.physicalName,
    });
  }

  /**
   * The name of the endpoint.
   *
   * @attribute
   */
  @memoizedGetter
  public get endpointName(): string {
    return this.getResourceNameAttribute(this.resource.attrEndpointName);
  }

  /**
   * The ARN of the endpoint.
   *
   * @attribute
   */
  @memoizedGetter
  public get endpointArn(): string {
    return this.getResourceArnAttribute(this.resource.ref, {
      service: 'sagemaker',
      resource: 'endpoint',
      resourceName: this.physicalName,
    });
  }

  private validateEnvironmentCompatibility(endpointConfig: IEndpointConfig): void {
    if (!sameEnv(endpointConfig.env.account, this.env.account)) {
      throw new Error(`Cannot use endpoint configuration in account ${endpointConfig.env.account} for endpoint in account ${this.env.account}`);
    } else if (!sameEnv(endpointConfig.env.region, this.env.region)) {
      throw new Error(`Cannot use endpoint configuration in region ${endpointConfig.env.region} for endpoint in region ${this.env.region}`);
    }
  }

  /**
   * Get instance production variants associated with endpoint.
   */
  public get instanceProductionVariants(): IEndpointInstanceProductionVariant[] {
    if (this.endpointConfig instanceof EndpointConfig) {
      return this.endpointConfig._instanceProductionVariants.map(v => new EndpointInstanceProductionVariant(this, v));
    }

    throw new Error('Production variant lookup is not supported for an imported IEndpointConfig');
  }

  /**
   * Find instance production variant based on variant name
   * @param name - Variant name from production variant
   */
  @MethodMetadata()
  public findInstanceProductionVariant(name: string): IEndpointInstanceProductionVariant {
    if (this.endpointConfig instanceof EndpointConfig) {
      const variant = this.endpointConfig._findInstanceProductionVariant(name);
      return new EndpointInstanceProductionVariant(this, variant);
    }

    throw new Error('Production variant lookup is not supported for an imported IEndpointConfig');
  }
}
