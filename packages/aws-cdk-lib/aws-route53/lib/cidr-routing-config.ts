import { Token, UnscopedValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * Properties for configuring CIDR routing in Route 53 resource record set objects.
 */
export interface CidrRoutingConfigProps {
  /**
   * The CIDR collection ID.
   */
  readonly collectionId: string;

  /**
   * The CIDR collection location name.
   *
   * @default '*'
   */
  readonly locationName?: string;
}

/**
 * Configuration for CIDR routing in Route 53 resource record set objects.
 *
 * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-resource-route53-recordset.html#cfn-route53-recordset-cidrroutingconfig
 */
export class CidrRoutingConfig {
  /**
   * Creates a new instance of CidrRoutingConfig
   */
  public static create(props: CidrRoutingConfigProps): CidrRoutingConfig {
    return new CidrRoutingConfig(props);
  }

  /**
   * Creates a new instance of CidrRoutingConfig for default CIDR record. This method defines the locationName as `*`.
   * @param collectionId - The CIDR collection ID.
   * @returns A new instance of CidrRoutingConfig with the default location name as `*`.
   */
  public static withDefaultLocationName(collectionId: string): CidrRoutingConfig {
    return new CidrRoutingConfig({
      collectionId: collectionId,
      locationName: '*',
    });
  }

  /**
   * The CIDR collection ID.
   */
  readonly collectionId: string;

  /**
   * The CIDR collection location name.
   */
  readonly locationName: string;

  private constructor(props: CidrRoutingConfigProps) {
    // regex from https://docs.aws.amazon.com/Route53/latest/APIReference/API_CidrRoutingConfig.html
    const COLLECTION_ID_REGEX = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
    const LOCATION_NAME_REGEX = /^[0-9A-Za-z_\-\*]{1,16}$/;
    if (!Token.isUnresolved(props.collectionId) && !COLLECTION_ID_REGEX.test(props.collectionId)) {
      throw new UnscopedValidationError(lit`IsRequiredCollectionidRequiredValid`, `collectionId(${props.collectionId}) is required and must be a valid UUID in the format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx(8-4-4-4-12 hexadecimal digits)`);
    }
    if (!Token.isUnresolved(props.locationName) && (!props.locationName || !LOCATION_NAME_REGEX.test(props.locationName))) {
      throw new UnscopedValidationError(lit`IsRequiredLocationnameRequired116`, `locationName(${props.locationName}) is required and must be 1-16 characters long, containing only letters, numbers, underscores, hyphens, or asterisks`);
    }
    this.collectionId = props.collectionId;
    this.locationName = props.locationName ?? '*';
  }
}
