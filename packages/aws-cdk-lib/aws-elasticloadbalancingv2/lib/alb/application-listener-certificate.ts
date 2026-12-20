import { Construct } from 'constructs';
import { ValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/private/literal-string';
import type { aws_elasticloadbalancingv2 as elbv2 } from '../../../interfaces';
import { CfnListenerCertificate } from '../elasticloadbalancingv2.generated';
import type { IListenerCertificate } from '../shared/listener-certificate';

/**
 * Properties for adding a set of certificates to a listener
 */
export interface ApplicationListenerCertificateProps {
  /**
   * The listener to attach the rule to
   */
  readonly listener: elbv2.IListenerRef;

  /**
   * Certificates to attach
   *
   * Duplicates are not allowed.
   *
   * @default - this property is required
   */
  readonly certificates?: IListenerCertificate[];
}

/**
 * Add certificates to a listener
 */
export class ApplicationListenerCertificate extends Construct {
  constructor(scope: Construct, id: string, props: ApplicationListenerCertificateProps) {
    super(scope, id);

    if (!props.certificates) {
      throw new ValidationError(lit`IsRequiredLeastCertificatearnsCertificates`, '\'certificates\' is required', this);
    }

    const certificates = props.certificates.map(c => ({ certificateArn: c.certificateArn }));

    new CfnListenerCertificate(this, 'Resource', {
      listenerArn: props.listener.listenerRef.listenerArn,
      certificates,
    });
  }
}
