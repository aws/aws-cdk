import { Arn, ArnFormat, Aws } from 'aws-cdk-lib';
import type { IGrantable } from 'aws-cdk-lib/aws-iam';
import { Grant } from 'aws-cdk-lib/aws-iam';
import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { BedrockFoundationModel, IBedrockInvokable } from '../models';
import type { IInferenceProfile } from './inference-profile';
import { InferenceProfileType } from './inference-profile';

/**
 * Geographic regions supported for cross-region inference profiles.
 * These regions help distribute traffic across multiple AWS regions for better
 * throughput and resilience during peak demands.
 */
export enum CrossRegionInferenceProfileRegion {
  /**
   * Global cross-region Inference Identifier.
   * Routes requests to any supported commercial AWS Region.
   */
  GLOBAL = 'global',
  /**
   * Cross-region Inference Identifier for the European area.
   * According to the model chosen, this might include:
   * - Frankfurt (`eu-central-1`)
   * - Ireland (`eu-west-1`)
   * - Paris (`eu-west-3`)
   * - London (`eu-west-2`)
   * - Stockholm (`eu-north-1`)
   * - Milan (`eu-south-1`)
   * - Spain (`eu-south-2`)
   * - Zurich (`eu-central-2`)
   */
  EU = 'eu',
  /**
   * Cross-region Inference Identifier for the United States area.
   * According to the model chosen, this might include:
   * - N. Virginia (`us-east-1`)
   * - Ohio (`us-east-2`)
   * - Oregon (`us-west-2`)
   */
  US = 'us',
  /**
   * Cross-region Inference Identifier for the US GovCloud area.
   * According to the model chosen, this might include:
   * - GovCloud US-East (`us-gov-east-1`)
   * - GovCloud US-West (`us-gov-west-1`)
   */
  US_GOV = 'us-gov',
  /**
   * Cross-region Inference Identifier for the Asia-Pacific area.
   * According to the model chosen, this might include:
   * - Tokyo (`ap-northeast-1`)
   * - Seoul (`ap-northeast-2`)
   * - Osaka (`ap-northeast-3`)
   * - Mumbai (`ap-south-1`)
   * - Hyderabad (`ap-south-2`)
   * - Singapore (`ap-southeast-1`)
   * - Sydney (`ap-southeast-2`)
   * - Jakarta (`ap-southeast-3`)
   * - Melbourne (`ap-southeast-4`)
   * - Malaysia (`ap-southeast-5`)
   * - Thailand (`ap-southeast-7`)
   * - Taipei (`ap-east-2`)
   * - Middle East (UAE) (`me-central-1`)
   */
  APAC = 'apac',
  /**
   * Cross-region Inference Identifier for the Japan area.
   * According to the model chosen, this might include:
   * - Tokyo (`ap-northeast-1`)
   * - Osaka (`ap-northeast-3`)
   */
  JP = 'jp',
  /**
   * Cross-region Inference Identifier for the Australia area.
   * According to the model chosen, this might include:
   * - Sydney (`ap-southeast-2`)
   * - Melbourne (`ap-southeast-4`)
   */
  AU = 'au',
}

/**
 * Mapping of AWS regions to their corresponding geographic areas for cross-region inference.
 * This mapping is used to determine which cross-region inference profile to use based on the current region in prompt router.
 */
export const REGION_TO_GEO_AREA: { [key: string]: CrossRegionInferenceProfileRegion } = {
  // US Regions
  'us-east-1': CrossRegionInferenceProfileRegion.US, // N. Virginia
  'us-east-2': CrossRegionInferenceProfileRegion.US, // Ohio
  'us-west-2': CrossRegionInferenceProfileRegion.US, // Oregon

  // EU Regions
  'eu-central-1': CrossRegionInferenceProfileRegion.EU, // Frankfurt
  'eu-west-1': CrossRegionInferenceProfileRegion.EU, // Ireland
  'eu-west-3': CrossRegionInferenceProfileRegion.EU, // Paris

  // APAC Regions
  'ap-northeast-1': CrossRegionInferenceProfileRegion.APAC, // Tokyo
  'ap-northeast-2': CrossRegionInferenceProfileRegion.APAC, // Seoul
  'ap-south-1': CrossRegionInferenceProfileRegion.APAC, // Mumbai
  'ap-southeast-1': CrossRegionInferenceProfileRegion.APAC, // Singapore
  'ap-southeast-2': CrossRegionInferenceProfileRegion.APAC, // Sydney
};

/******************************************************************************
 *                        PROPS FOR NEW CONSTRUCT
 *****************************************************************************/
/**
 * Properties for creating a Cross-Region Inference Profile.
 */
export interface CrossRegionInferenceProfileProps {
  /**
   * The geographic region where the traffic is going to be distributed. Routing
   * factors in user traffic, demand and utilization of resources.
   */
  readonly geoRegion: CrossRegionInferenceProfileRegion;
  /**
   * A foundation model supporting cross-region inference.
   * The model must have cross-region support enabled.
   * @see https://docs.aws.amazon.com/bedrock/latest/userguide/cross-region-inference-support.html
   */
  readonly model: BedrockFoundationModel;
}

/******************************************************************************
 *                        NEW CONSTRUCT DEFINITION
 *****************************************************************************/
/**
 * Cross-region inference enables you to seamlessly manage unplanned traffic
 * bursts by utilizing compute across different AWS Regions. With cross-region
 * inference, you can distribute traffic across multiple AWS Regions, enabling
 * higher throughput and enhanced resilience during periods of peak demands.
 *
 * This construct represents a system-defined inference profile that routes
 * requests across multiple regions based on availability and demand.
 *
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/cross-region-inference.html
 */
export class CrossRegionInferenceProfile implements IBedrockInvokable, IInferenceProfile {
  /**
   * Creates a Cross-Region Inference Profile from the provided configuration.
   *
   * @param config - Configuration for the cross-region inference profile
   * @returns A new CrossRegionInferenceProfile instance
   * @throws ValidationError if the model doesn't support cross-region inference
   */
  public static fromConfig(config: CrossRegionInferenceProfileProps): CrossRegionInferenceProfile {
    return new CrossRegionInferenceProfile(config);
  }

  /**
   * The unique identifier of the inference profile.
   * Format: `{geoRegion}.{modelId}`
   */
  public readonly inferenceProfileId: string;

  /**
   * The ARN of the inference profile.
   * @attribute
   */
  public readonly inferenceProfileArn: string;

  /**
   * The type of inference profile. Always SYSTEM_DEFINED for cross-region profiles.
   */
  public readonly type: InferenceProfileType;

  /**
   * The underlying foundation model supporting cross-region inference.
   */
  public readonly inferenceProfileModel: BedrockFoundationModel;

  /**
   * The ARN used for invoking this inference profile.
   * This equals to the inferenceProfileArn property, useful for implementing IBedrockInvokable interface.
   */
  public readonly invokableArn: string;

  private constructor(props: CrossRegionInferenceProfileProps) {
    // Validate required properties
    if (!props.geoRegion) {
      throw new UnscopedValidationError(lit`GeoRegionRequired`, 'geoRegion is required');
    }

    if (!props.model) {
      throw new UnscopedValidationError(lit`ModelRequired`, 'model is required');
    }

    // Validate that the model supports cross-region inference
    if (!props.model.supportsCrossRegion) {
      throw new UnscopedValidationError(lit`ModelNotSupportedForCrossRegion`, `Model ${props.model.modelId} does not support cross-region inference`);
    }

    this.type = InferenceProfileType.SYSTEM_DEFINED;
    this.inferenceProfileModel = props.model;
    this.inferenceProfileId = `${props.geoRegion}.${props.model.modelId}`;
    this.inferenceProfileArn = Arn.format({
      partition: Aws.PARTITION,
      service: 'bedrock',
      account: Aws.ACCOUNT_ID,
      region: Aws.REGION,
      resource: 'inference-profile',
      resourceName: this.inferenceProfileId,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });
    this.invokableArn = this.inferenceProfileArn;
  }

  /**
   * Gives the appropriate policies to invoke and use the Foundation Model.
   * For cross-region inference profiles, this method grants permissions to:
   * - Invoke the model in all regions where the inference profile can route requests
   * - Use the inference profile itself
   * [disable-awslint:no-grants]
   *
   * @param grantee - The IAM principal to grant permissions to
   * @returns An IAM Grant object representing the granted permissions
   */
  public grantInvoke(grantee: IGrantable): Grant {
    // For cross-region inference profiles, we need to provide permissions to invoke the model in all regions
    // where the inference profile can route requests
    this.inferenceProfileModel.grantInvokeAllRegions(grantee);

    // And we need to provide permissions to invoke the inference profile itself
    return this.grantProfileUsage(grantee);
  }

  /**
   * Grants permissions to use this cross-region inference profile, including
   * invoking the underlying foundation model across destination regions.
   *
   * This is an intentional contract clarification: using a cross-region inference
   * profile at runtime requires IAM permissions on both the profile resource and
   * the foundation model resource in destination regions. Without the foundation-model
   * grant, requests routed to other regions will fail with AccessDeniedException.
   *
   * This method generates **two** IAM policy statements:
   *
   * 1. `bedrock:GetInferenceProfile` + `bedrock:InvokeModel*` on the inference-profile
   *    ARN in the source region (where you deploy).
   *
   * 2. `bedrock:InvokeModel*` on the foundation-model ARN with a wildcard region (`*`),
   *    scoped by a `bedrock:InferenceProfileArn` condition. The wildcard is necessary
   *    because destination regions depend on the model and source region combination
   *    and cannot be determined at CDK synthesis time. The condition key ensures the
   *    grantee can only invoke the model through this specific inference profile,
   *    not directly.
   *
   * @see https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html#geographic-cris-iam-setup
   * [disable-awslint:no-grants]
   *
   * @param grantee - The IAM principal to grant permissions to
   * @returns The Grant for the foundation-model statement. Both statements are
   *   added to the principal's policy regardless — the return value is primarily
   *   for dependency tracking (consistent with grantInvoke pattern).
   */
  public grantProfileUsage(grantee: IGrantable): Grant {
    // Statement 1: Grant access to the inference profile in the source region.
    // Note: we discard this Grant return value (same pattern as grantInvoke above).
    // Both statements are added to the principal's policy regardless of which Grant is returned.
    Grant.addToPrincipal({
      grantee: grantee,
      actions: ['bedrock:GetInferenceProfile', 'bedrock:InvokeModel*'],
      resourceArns: [this.inferenceProfileArn],
    });

    // Statement 2: Grant access to the foundation model in all destination regions.
    // Cross-region inference profiles route requests to destination regions dynamically.
    // IAM checks bedrock:InvokeModel on the foundation-model ARN in the destination region.
    // We use a wildcard region to cover all possible destinations, scoped by
    // the bedrock:InferenceProfileArn condition to enforce least-privilege.
    const foundationModelArn = Arn.format({
      partition: Aws.PARTITION,
      service: 'bedrock',
      region: '*',
      account: '',
      resource: 'foundation-model',
      resourceName: this.inferenceProfileModel.modelId,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });

    return Grant.addToPrincipal({
      grantee: grantee,
      actions: ['bedrock:InvokeModel*'],
      resourceArns: [foundationModelArn],
      conditions: {
        StringEquals: {
          'bedrock:InferenceProfileArn': this.inferenceProfileArn,
        },
      },
    });
  }
}
