import type { Construct } from 'constructs';
import * as cdk from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import type { IdentityCenterInstance, IdentityProvider } from '../identity-provider';

/**
 * Checks that a domain lists `IdentityProvider.IDC` when it has an Identity Center instance, and the reverse.
 *
 * A literal IDC without an instance throws. An instance with no IDC adds a warning, unless a provider is a token,
 * which might resolve to IDC.
 */
export function validateIdentityCenterConfiguration(
  scope: Construct,
  identityProviders: IdentityProvider[],
  identityCenterInstance: IdentityCenterInstance | undefined,
): void {
  const values = identityProviders.map((provider) => provider.value);
  const hasIdc = values.includes('IDC');
  const hasToken = values.some((value) => cdk.Token.isUnresolved(value));
  if (hasIdc && identityCenterInstance === undefined) {
    throw new cdk.ValidationError(
      lit`IdentityCenterInstanceRequired`,
      `identityCenterInstance is required when identityProviders includes IdentityProvider.IDC, got identityProviders ${JSON.stringify(values)} and no identityCenterInstance; set identityCenterInstance or remove IdentityProvider.IDC`,
      scope,
    );
  }
  if (!hasIdc && !hasToken && identityCenterInstance !== undefined) {
    cdk.Annotations.of(scope).addWarningV2(
      'aws-cdk-lib/aws-cloudwatch:identityCenterInstanceWithoutIdc',
      `identityCenterInstance is only valid when identityProviders includes IdentityProvider.IDC, got identityProviders ${JSON.stringify(values)}; add IdentityProvider.IDC or remove identityCenterInstance`,
    );
  }
}
