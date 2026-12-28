import type { Construct } from 'constructs';
import type { IAcmeEndpointRef } from './certificatemanager.generated';
import * as events from '../../aws-events';

/**
 * EventBridge rules for certificates that an ACME endpoint issues
 *
 * ACM sends certificate events to the default event bus of the account that
 * owns the certificate. For certificates issued through ACME, the events carry
 * the ARN of the issuing endpoint in `detail.AcmeEndpointArn`, so these rules
 * only match certificates of this endpoint.
 *
 * @see https://docs.aws.amazon.com/acm/latest/userguide/supported-events.html
 */
export class AcmeEndpointEvents {
  /**
   * Create event rule factories for the given ACME endpoint.
   */
  public static fromAcmeEndpoint(endpoint: IAcmeEndpointRef): AcmeEndpointEvents {
    return new AcmeEndpointEvents(endpoint);
  }

  private constructor(private readonly endpoint: IAcmeEndpointRef) {}

  /**
   * Define an EventBridge rule that matches every ACM event for certificates issued through this endpoint.
   */
  public onEvent(id: string, options: events.OnEventOptions = {}): events.Rule {
    const rule = new events.Rule(this.scope(), id, options);
    rule.addTarget(options.target);
    rule.addEventPattern({
      source: ['aws.acm'],
      detail: {
        AcmeEndpointArn: [this.endpoint.acmeEndpointRef.acmeEndpointArn],
      },
    });
    return rule;
  }

  /**
   * Define an EventBridge rule that matches when a certificate issued through this endpoint is available.
   *
   * ACM sends the `ACM Certificate Available` event when it issues or renews a certificate.
   */
  public onCertificateAvailable(id: string, options: events.OnEventOptions = {}): events.Rule {
    return this.onDetailType(id, 'ACM Certificate Available', options);
  }

  /**
   * Define an EventBridge rule that matches when a certificate issued through this endpoint approaches expiration.
   *
   * ACM sends the `ACM Certificate Approaching Expiration` event daily,
   * starting a configurable number of days before the certificate expires.
   */
  public onCertificateApproachingExpiration(id: string, options: events.OnEventOptions = {}): events.Rule {
    return this.onDetailType(id, 'ACM Certificate Approaching Expiration', options);
  }

  /**
   * Define an EventBridge rule that matches when a certificate issued through this endpoint expires.
   */
  public onCertificateExpired(id: string, options: events.OnEventOptions = {}): events.Rule {
    return this.onDetailType(id, 'ACM Certificate Expired', options);
  }

  /**
   * Define an EventBridge rule that matches when a certificate issued through this endpoint is revoked.
   */
  public onCertificateRevoked(id: string, options: events.OnEventOptions = {}): events.Rule {
    return this.onDetailType(id, 'ACM Certificate Revoked', options);
  }

  private onDetailType(id: string, detailType: string, options: events.OnEventOptions): events.Rule {
    const rule = this.onEvent(id, options);
    rule.addEventPattern({ detailType: [detailType] });
    return rule;
  }

  private scope(): Construct {
    return this.endpoint as unknown as Construct;
  }
}
