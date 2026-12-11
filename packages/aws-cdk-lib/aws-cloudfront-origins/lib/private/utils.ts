import type { Construct } from 'constructs';
import * as cloudfront from '../../../aws-cloudfront';
import * as cdk from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';

/**
 * Throws an error if a duration is defined and not an integer number of seconds at or above a minimum.
 *
 * There is deliberately no upper bound. The timeouts validated here are governed by adjustable
 * service quotas (`Response timeout per origin`, `Keep-alive timeout per origin`), so the effective
 * maximum depends on the target account and can only be enforced by the service at deploy time.
 * A hardcoded ceiling rejects values the service would accept.
 *
 * The integer check is a defensive guard. `Duration.toSeconds()` already rejects fractional values,
 * so no input reaches it today.
 */
export function validateMinimumSeconds(name: string, min: number, duration?: cdk.Duration) {
  if (duration === undefined) { return; }
  const value = duration.toSeconds();
  if (!Number.isInteger(value) || value < min) {
    throw new cdk.UnscopedValidationError(lit`InvalidDurationRange`, `${name}: Must be an int ${min} seconds or greater; received ${value}.`);
  }
}

/**
 * Adds a warning when an origin asks for HTTP/2 but its connection settings mean CloudFront will use HTTP/1.1.
 *
 * CloudFront uses HTTP/2 with an origin only over TLS 1.2 or later. The API accepts `http2` together with
 * `http-only` or a TLS policy without TLSv1.2, and CloudFront then connects with HTTP/1.1, so this is a
 * warning rather than an error. Values that are tokens are not checked.
 */
export function warnIfOriginHttp2Unusable(
  scope: Construct,
  originHttpVersion: cloudfront.OriginHttpVersion | undefined,
  protocolPolicy: cloudfront.OriginProtocolPolicy | undefined,
  originSslProtocols: cloudfront.OriginSslPolicy[] | undefined,
) {
  if (originHttpVersion !== cloudfront.OriginHttpVersion.HTTP2) { return; }

  if (protocolPolicy === cloudfront.OriginProtocolPolicy.HTTP_ONLY) {
    cdk.Annotations.of(scope).addWarningV2('@aws-cdk/aws-cloudfront-origins:originHttp2RequiresTls',
      'originHttpVersion is HTTP2 but the origin protocol policy is HTTP_ONLY. CloudFront uses HTTP/2 with an origin only over TLS 1.2 or later, so it will connect to this origin with HTTP/1.1.');
    return;
  }

  if (originSslProtocols !== undefined
    && !cdk.Token.isUnresolved(originSslProtocols)
    && !originSslProtocols.some(p => cdk.Token.isUnresolved(p))
    && !originSslProtocols.includes(cloudfront.OriginSslPolicy.TLS_V1_2)) {
    cdk.Annotations.of(scope).addWarningV2('@aws-cdk/aws-cloudfront-origins:originHttp2RequiresTls12',
      'originHttpVersion is HTTP2 but originSslProtocols does not include TLSv1.2. CloudFront uses HTTP/2 with an origin only over TLS 1.2 or later, so it will connect to this origin with HTTP/1.1.');
  }
}
