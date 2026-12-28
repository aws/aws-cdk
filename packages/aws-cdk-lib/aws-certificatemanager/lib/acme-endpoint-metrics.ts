import type { IAcmeEndpointRef } from './certificatemanager.generated';
import * as cloudwatch from '../../aws-cloudwatch';
import { Duration, ValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * CloudWatch metrics for an ACME endpoint
 */
export class AcmeEndpointMetrics {
  /**
   * Create metrics for the given ACME endpoint.
   */
  public static fromAcmeEndpoint(endpoint: IAcmeEndpointRef): AcmeEndpointMetrics {
    return new AcmeEndpointMetrics(endpoint);
  }

  private constructor(private readonly endpoint: IAcmeEndpointRef) {}

  /**
   * Return the given named metric for this ACME endpoint.
   *
   * The metric always uses the `AcmeEndpointArn` dimension of this endpoint,
   * setting `dimensionsMap` in `props` throws an error.
   *
   * @default - sum over 5 minutes
   */
  public metric(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    if (props?.dimensionsMap !== undefined) {
      throw new ValidationError(lit`AcmeEndpointMetricDimensionsMap`, `dimensionsMap cannot be set for ACME endpoint metrics, which always use the AcmeEndpointArn dimension, got ${JSON.stringify(props.dimensionsMap)}`, this.endpoint);
    }
    return new cloudwatch.Metric({
      namespace: 'AWS/CertificateManager',
      metricName,
      statistic: cloudwatch.Stats.SUM,
      period: Duration.minutes(5),
      ...props,
      dimensionsMap: { AcmeEndpointArn: this.endpoint.acmeEndpointRef.acmeEndpointArn },
    });
  }

  /**
   * The number of certificates successfully issued through this endpoint.
   *
   * @default - sum over 5 minutes
   */
  public metricCertificateIssuanceSuccess(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('CertificateIssuanceSuccess', props);
  }

  /**
   * The number of failed certificate issuance attempts through this endpoint.
   *
   * @default - sum over 5 minutes
   */
  public metricCertificateIssuanceFailed(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metric('CertificateIssuanceFailed', props);
  }
}
