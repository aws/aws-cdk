import type { IDomainForOrganizationRef, IDomainRef } from './cloudwatch.generated';
import { domainForOrganizationIdFromRef, domainIdFromRef } from './private/omni-ids';

/**
 * The CloudWatch Omni domain that a space belongs to: an account domain or an organization domain.
 */
export class DomainIdentifier {
  /**
   * An account domain: a `Domain`, a `CfnDomain`, or an imported domain.
   *
   * @param domain - the domain
   */
  public static fromDomain(domain: IDomainRef): DomainIdentifier {
    return new DomainIdentifier(domainIdFromRef(domain));
  }

  /**
   * An organization domain: a `DomainForOrganization`, a `CfnDomainForOrganization`, or a referenced organization domain.
   *
   * @param domain - the organization domain
   */
  public static fromDomainForOrganization(domain: IDomainForOrganizationRef): DomainIdentifier {
    return new DomainIdentifier(domainForOrganizationIdFromRef(domain));
  }

  /**
   * A domain by ID, for example a domain defined in another app or created in the console.
   *
   * @param domainId - the ID of the domain, for example `d-abc456`
   */
  public static fromDomainId(domainId: string): DomainIdentifier {
    return new DomainIdentifier(domainId);
  }

  private constructor(
    /**
     * The ID of the domain, the CloudFormation `DomainId` value.
     */
    public readonly domainId: string,
  ) {}
}
