import * as cdk from '../../../core';
import type { IDomainForOrganizationRef, IDomainRef, ISpaceRef } from '../cloudwatch.generated';
import { CfnDomain, CfnDomainForOrganization, CfnSpace } from '../cloudwatch.generated';

/**
 * The ID of a domain: `domainId` of an L2 domain or import, `attrDomainId` of a `CfnDomain`, otherwise parsed from the ARN.
 */
export function domainIdFromRef(ref: IDomainRef): string {
  if (CfnDomain.isCfnDomain(ref)) {
    return ref.attrDomainId;
  }
  return stringMember(ref, 'domainId') ?? resourceNameOf(ref.domainRef.domainArn);
}

/**
 * The ID of an organization domain, resolved like `domainIdFromRef`.
 */
export function domainForOrganizationIdFromRef(ref: IDomainForOrganizationRef): string {
  if (CfnDomainForOrganization.isCfnDomainForOrganization(ref)) {
    return ref.attrDomainId;
  }
  return stringMember(ref, 'domainForOrganizationId') ?? resourceNameOf(ref.domainForOrganizationRef.domainForOrganizationArn);
}

/**
 * The ID of a space: `spaceId` of an L2 space or import, `attrSpaceId` of a `CfnSpace`, otherwise parsed from the ARN.
 */
export function spaceIdFromRef(ref: ISpaceRef): string {
  if (CfnSpace.isCfnSpace(ref)) {
    return ref.attrSpaceId;
  }
  return stringMember(ref, 'spaceId') ?? resourceNameOf(ref.spaceRef.spaceArn);
}

/**
 * The ID of the domain that contains a space, or undefined when the reference does not know it.
 *
 * A space ARN does not carry the domain ID.
 */
export function domainIdOfSpace(ref: ISpaceRef): string | undefined {
  if (CfnSpace.isCfnSpace(ref)) {
    return ref.domainId;
  }
  return stringMember(ref, 'domainId');
}

function stringMember(ref: object, member: string): string | undefined {
  const value = (ref as Record<string, unknown>)[member];
  return typeof value === 'string' ? value : undefined;
}

function resourceNameOf(arn: string): string {
  return cdk.Arn.split(arn, cdk.ArnFormat.SLASH_RESOURCE_NAME).resourceName!;
}
