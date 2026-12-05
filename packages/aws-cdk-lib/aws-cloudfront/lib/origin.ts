import type { Construct } from 'constructs';
import type { CfnDistribution } from './cloudfront.generated';
import type { Duration } from '../../core';
import { Token, UnscopedValidationError, ValidationError, withResolved } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * The selection criteria for the origin group.
 */
export enum OriginSelectionCriteria {
  /**
   * Default selection behavior.
   */
  DEFAULT='default',

  /**
   * Selection based on media quality.
   *
   * This option is only valid for AWS Elemental MediaPackage v2 Origins.
   */
  MEDIA_QUALITY_BASED='media-quality-based',
}

/**
 * The IP address type for the origin.
 * Determines whether CloudFront uses IPv4, IPv6, or both when connecting to the origin.
 */
export enum OriginIpAddressType {
  /**
   * Use only IPv4 addresses
   */
  IPV4 = 'ipv4',

  /**
   * Use only IPv6 addresses
   */
  IPV6 = 'ipv6',

  /**
   * Use both IPv4 and IPv6 addresses
   */
  DUALSTACK = 'dualstack',
}

/**
 * The HTTP version that CloudFront uses to connect to a custom origin or a VPC origin.
 *
 * This is separate from `HttpVersion`, which applies to viewer connections.
 *
 * @see https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_CustomOriginConfig.html
 */
export enum OriginHttpVersion {
  /**
   * CloudFront connects to the origin with HTTP/1.1.
   */
  HTTP1_1 = 'http1.1',

  /**
   * CloudFront tries HTTP/2 with the origin and falls back to HTTP/1.1 if the origin does not support it.
   *
   * CloudFront uses HTTP/2 only over TLS 1.2 or later.
   */
  HTTP2 = 'http2',
}

/**
 * The failover configuration used for Origin Groups,
 * returned in `OriginBindConfig.failoverConfig`.
 */
export interface OriginFailoverConfig {
  /** The origin to use as the fallback origin. */
  readonly failoverOrigin: IOrigin;

  /**
   * The HTTP status codes of the response that trigger querying the failover Origin.
   *
   * @default - 500, 502, 503 and 504
   */
  readonly statusCodes?: number[];
}

/** The struct returned from `IOrigin.bind`. */
export interface OriginBindConfig {
  /**
   * The CloudFormation OriginProperty configuration for this Origin.
   *
   * @default - nothing is returned
   */
  readonly originProperty?: CfnDistribution.OriginProperty;

  /**
   * The failover configuration for this Origin.
   *
   * @default - nothing is returned
   */
  readonly failoverConfig?: OriginFailoverConfig;

  /**
   * The selection criteria for how your origins are selected.
   *
   * @see https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/high_availability_origin_failover.html#concept_origin_groups.creating
   *
   * @default - OriginSelectionCriteria.DEFAULT
   */
  readonly selectionCriteria?: OriginSelectionCriteria;
}

/**
 * Represents the concept of a CloudFront Origin.
 * You provide one or more origins when creating a Distribution.
 */
export interface IOrigin {
  /**
   * The method called when a given Origin is added
   * (for the first time) to a Distribution.
   */
  bind(scope: Construct, options: OriginBindOptions): OriginBindConfig;
}

/**
 * Options to define an Origin.
 */
export interface OriginOptions {
  /**
   * The number of seconds that CloudFront waits when trying to establish a connection to the origin.
   * Valid values are 1-10 seconds, inclusive.
   *
   * @default Duration.seconds(10)
   */
  readonly connectionTimeout?: Duration;

  /**
   * The number of times that CloudFront attempts to connect to the origin; valid values are 1, 2, or 3 attempts.
   *
   * @default 3
   */
  readonly connectionAttempts?: number;

  /**
   * A list of HTTP header names and values that CloudFront adds to requests it sends to the origin.
   *
   * @default {}
   */
  readonly customHeaders?: Record<string, string>;

  /**
   * When you enable Origin Shield in the AWS Region that has the lowest latency to your origin, you can get better network performance
   *
   * @see https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/origin-shield.html
   *
   * @default - origin shield not enabled
   */
  readonly originShieldRegion?: string;

  /**
   * Origin Shield is enabled by setting originShieldRegion to a valid region, after this to disable Origin Shield again you must set this flag to false.
   *
   * @default - true
   */
  readonly originShieldEnabled?: boolean;

  /**
   * A unique identifier for the origin. This value must be unique within the distribution.
   *
   * @default - an originid will be generated for you
   */
  readonly originId?: string;

  /**
   * The unique identifier of an origin access control for this origin.
   *
   * @default - no origin access control
   */
  readonly originAccessControlId?: string;

  /**
   * The time that a request from CloudFront to the origin can stay open and wait for a response.
   *
   * If the complete response isn't received from the origin by this time, CloudFront ends the connection.
   *
   * Valid values are 1-3600 seconds, inclusive.
   *
   * @default undefined -  AWS CloudFront default is not enforcing a maximum value
   * @see https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html#response-completion-timeout
   */
  readonly responseCompletionTimeout?: Duration;
}

/**
 * Properties to define an Origin.
 */
export interface OriginProps extends OriginOptions {
  /**
   * An optional path that CloudFront appends to the origin domain name when CloudFront requests content from the origin.
   * Must begin, but not end, with '/' (e.g., '/production/images').
   *
   * @default '/'
   */
  readonly originPath?: string;
}

/**
 * Options passed to Origin.bind().
 */
export interface OriginBindOptions {
  /**
   * The identifier of this Origin,
   * as assigned by the Distribution this Origin has been used added to.
   */
  readonly originId: string;

  /**
   * The identifier of the Distribution this Origin is used for.
   * This is used to grant origin access permissions to the distribution for origin access control.
   *
   * @default - no distribution id
   */
  readonly distributionId?: string;
}

/**
 * Represents a distribution origin, that describes the Amazon S3 bucket, HTTP server (for example, a web server),
 * Amazon MediaStore, or other server from which CloudFront gets your files.
 */
export abstract class OriginBase implements IOrigin {
  private readonly domainName: string;
  private readonly originPath?: string;
  private readonly connectionTimeout?: Duration;
  private readonly connectionAttempts?: number;
  private readonly customHeaders?: Record<string, string>;
  private readonly originShieldRegion?: string;
  private readonly originShieldEnabled: boolean;
  private readonly originId?: string;
  private readonly originAccessControlId?: string;
  private readonly responseCompletionTimeout?: Duration;

  protected constructor(domainName: string, props: OriginProps = {}) {
    validateIntInRangeOrUndefined('connectionTimeout', 1, 10, props.connectionTimeout?.toSeconds());
    validateIntInRangeOrUndefined('connectionAttempts', 1, 3, props.connectionAttempts, false);
    validateIntInRangeOrUndefined('responseCompletionTimeout', 1, 3600, props.responseCompletionTimeout?.toSeconds());
    validateCustomHeaders(props.customHeaders);

    this.domainName = domainName;
    this.originPath = this.validateOriginPath(props.originPath);
    this.connectionTimeout = props.connectionTimeout;
    this.connectionAttempts = props.connectionAttempts;
    this.customHeaders = props.customHeaders;
    this.originShieldRegion = props.originShieldRegion;
    this.originId = props.originId;
    this.originShieldEnabled = props.originShieldEnabled ?? true;
    this.originAccessControlId = props.originAccessControlId;
    this.responseCompletionTimeout = props.responseCompletionTimeout;
  }

  /**
   * Validates that responseCompletionTimeout is greater than or equal to readTimeout
   * when both are specified. This method should be called by subclasses that support readTimeout.
   */
  protected validateResponseCompletionTimeoutWithReadTimeout(
    responseCompletionTimeout?: Duration,
    readTimeout?: Duration,
  ): void {
    withResolved(responseCompletionTimeout, readTimeout, () => {
      if (responseCompletionTimeout && readTimeout) {
        const responseCompletionSec = responseCompletionTimeout.toSeconds();
        const readTimeoutSec = readTimeout.toSeconds();

        if (responseCompletionSec < readTimeoutSec) {
          throw new UnscopedValidationError(
            lit`ResponseCompletionTimeoutMustBeGreaterThanReadTimeout`,
            `responseCompletionTimeout must be equal to or greater than readTimeout (${readTimeoutSec}s), got: ${responseCompletionSec}s.`,
          );
        }
      }
    });
  }

  /**
   * Binds the origin to the associated Distribution. Can be used to grant permissions, create dependent resources, etc.
   */
  public bind(scope: Construct, options: OriginBindOptions): OriginBindConfig {
    const s3OriginConfig = this.renderS3OriginConfig();
    const customOriginConfig = this.renderCustomOriginConfig();
    const vpcOriginConfig = this.renderVpcOriginConfig();

    if (!s3OriginConfig && !customOriginConfig && !vpcOriginConfig) {
      throw new ValidationError(lit`SubclassMustOverrideAndProvideOriginConfig`, 'Subclass must override and provide either s3OriginConfig, customOriginConfig or vpcOriginConfig', scope);
    }

    return {
      originProperty: {
        domainName: this.domainName,
        id: this.originId ?? options.originId,
        originPath: this.originPath,
        connectionAttempts: this.connectionAttempts,
        connectionTimeout: this.connectionTimeout?.toSeconds(),
        originCustomHeaders: this.renderCustomHeaders(),
        s3OriginConfig,
        customOriginConfig,
        vpcOriginConfig,
        originShield: this.renderOriginShield(this.originShieldEnabled, this.originShieldRegion),
        originAccessControlId: this.originAccessControlId,
        responseCompletionTimeout: this.responseCompletionTimeout?.toSeconds(),
      },
    };
  }

  // Overridden by sub-classes to provide S3 origin config.
  protected renderS3OriginConfig(): CfnDistribution.S3OriginConfigProperty | undefined {
    return undefined;
  }

  // Overridden by sub-classes to provide custom origin config.
  protected renderCustomOriginConfig(): CfnDistribution.CustomOriginConfigProperty | undefined {
    return undefined;
  }

  // Overridden by sub-classes to provide VPC origin config.
  protected renderVpcOriginConfig(): CfnDistribution.VpcOriginConfigProperty | undefined {
    return undefined;
  }

  private renderCustomHeaders(): CfnDistribution.OriginCustomHeaderProperty[] | undefined {
    if (!this.customHeaders || Object.entries(this.customHeaders).length === 0) { return undefined; }
    return Object.entries(this.customHeaders).map(([headerName, headerValue]) => {
      return { headerName, headerValue };
    });
  }

  /**
   * If the path is defined, it must start with a '/' and not end with a '/'.
   * This method takes in the originPath, and returns it back (if undefined) or adds/removes the '/' as appropriate.
   */
  private validateOriginPath(originPath?: string): string | undefined {
    if (Token.isUnresolved(originPath)) { return originPath; }
    if (originPath === undefined) { return undefined; }
    let path = originPath;
    if (!path.startsWith('/')) { path = '/' + path; }
    if (path.endsWith('/')) { path = path.slice(0, -1); }
    return path;
  }

  /**
   * Takes origin shield region and converts to CfnDistribution.OriginShieldProperty
   */
  private renderOriginShield(originShieldEnabled: boolean, originShieldRegion?: string): CfnDistribution.OriginShieldProperty | undefined {
    if (!originShieldEnabled) {
      return { enabled: false };
    }
    return originShieldRegion ? { enabled: true, originShieldRegion } : undefined;
  }
}

/**
 * Throws an error if a value is defined and not an integer or not in a range.
 */
function validateIntInRangeOrUndefined(name: string, min: number, max: number, value?: number, isDuration: boolean = true) {
  if (value === undefined) { return; }
  if (!Number.isInteger(value) || value < min || value > max) {
    const seconds = isDuration ? ' seconds' : '';
    throw new UnscopedValidationError(lit`ValueMustBeBetweenInclusiveRange`, `${name}: Must be an int between ${min} and ${max}${seconds} (inclusive); received ${value}.`);
  }
}

/**
 * Throws an error if custom header assignment is prohibited by CloudFront.
 * @link: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/add-origin-custom-headers.html#add-origin-custom-headers-denylist
 */
function validateCustomHeaders(customHeaders?: Record<string, string>) {
  if (!customHeaders || Object.entries(customHeaders).length === 0) { return; }
  const customHeaderKeys = Object.keys(customHeaders);
  const prohibitedHeaderKeys = [
    'Cache-Control', 'Connection', 'Content-Length', 'Cookie', 'Host', 'If-Match', 'If-Modified-Since', 'If-None-Match', 'If-Range', 'If-Unmodified-Since',
    'Max-Forwards', 'Pragma', 'Proxy-Authorization', 'Proxy-Connection', 'Range', 'Request-Range', 'TE', 'Trailer', 'Transfer-Encoding', 'Upgrade', 'Via',
    'X-Real-Ip',
  ];
  const prohibitedHeaderKeyPrefixes = [
    'X-Amz-', 'X-Edge-',
  ];

  const prohibitedHeadersKeysMatches = customHeaderKeys.filter(customKey => {
    return prohibitedHeaderKeys.map((prohibitedKey) => prohibitedKey.toLowerCase()).includes(customKey.toLowerCase());
  });
  const prohibitedHeaderPrefixMatches = customHeaderKeys.filter(customKey => {
    return prohibitedHeaderKeyPrefixes.some(prohibitedKeyPrefix => customKey.toLowerCase().startsWith(prohibitedKeyPrefix.toLowerCase()));
  });

  if (prohibitedHeadersKeysMatches.length !== 0) {
    throw new UnscopedValidationError(lit`ProhibitedCustomOriginHeaders`, `The following headers cannot be configured as custom origin headers: ${prohibitedHeadersKeysMatches.join(', ')}`);
  }
  if (prohibitedHeaderPrefixMatches.length !== 0) {
    throw new UnscopedValidationError(lit`ProhibitedCustomOriginHeaderPrefixes`, `The following headers cannot be used as prefixes for custom origin headers: ${prohibitedHeaderPrefixMatches.join(', ')}`);
  }
}
