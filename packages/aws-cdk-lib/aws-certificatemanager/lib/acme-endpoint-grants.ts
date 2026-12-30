import type { IAcmeEndpointRef } from './certificatemanager.generated';
import * as iam from '../../aws-iam';
import { Stack } from '../../core';

/**
 * Collection of grant methods for an ACME endpoint
 */
export class AcmeEndpointGrants {
  /**
   * Create grants for the given ACME endpoint.
   */
  public static fromAcmeEndpoint(endpoint: IAcmeEndpointRef): AcmeEndpointGrants {
    return new AcmeEndpointGrants(endpoint);
  }

  private constructor(private readonly endpoint: IAcmeEndpointRef) {}

  /**
   * Grant the permissions of an external account binding role for this endpoint.
   *
   * ACM assumes the role of an external account binding to issue, tag and
   * revoke ACME certificates. The permissions only apply in sessions that ACM
   * establishes for this endpoint, because ACM tags each session with the
   * endpoint ARN, and only to certificates that are issued through ACME. Other
   * principals, for example a Lambda execution role, cannot use them.
   *
   * `AcmeExternalAccountBinding` grants these permissions to its role, so call
   * this only for a role that you associate with a binding in another way.
   *
   * @see https://docs.aws.amazon.com/acm/latest/userguide/security-iam-acme.html
   */
  public externalAccountBindingRole(grantee: iam.IGrantable): iam.Grant {
    const conditions = {
      StringEquals: {
        'acm:CertificateKeyPairOrigin': 'ACME',
        'aws:PrincipalTag/acme-endpoint-arn': this.endpoint.acmeEndpointRef.acmeEndpointArn,
      },
    };
    // The certificate does not exist yet when it is requested, so issuance cannot be scoped to a certificate ARN
    const issue = iam.Grant.addToPrincipal({
      grantee,
      actions: ['acm:RequestCertificate'],
      resourceArns: ['*'],
      conditions,
    });
    // Revocation does not carry acm:DomainNames or acm:KeyAlgorithm, so it must stay in its own statement.
    // Tagging is needed when the endpoint applies certificate tags.
    const tagAndRevoke = iam.Grant.addToPrincipal({
      grantee,
      actions: ['acm:AddTagsToCertificate', 'acm:RevokeCertificate'],
      resourceArns: [Stack.of(this.endpoint).formatArn({
        service: 'acm',
        resource: 'certificate',
        resourceName: '*',
        region: this.endpoint.env.region,
        account: this.endpoint.env.account,
      })],
      conditions,
    });
    return issue.combine(tagAndRevoke);
  }
}
