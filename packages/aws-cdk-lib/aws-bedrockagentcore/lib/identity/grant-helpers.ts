/**
 *  Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
 *
 *  Licensed under the Apache License, Version 2.0 (the "License"). You may not use this file except in compliance
 *  with the License. A copy of the License is located at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  or in the 'license' file accompanying this file. This file is distributed on an 'AS IS' BASIS, WITHOUT WARRANTIES
 *  OR CONDITIONS OF ANY KIND, express or implied. See the License for the specific language governing permissions
 *  and limitations under the License.
 */

import type { IConstruct } from 'constructs';
import * as iam from '../../../aws-iam';
import { ArnFormat, Fn, Stack, Token } from '../../../core';

/**
 * Parent/collection resource ARN segments for Token Vault credential providers.
 *
 * Bedrock AgentCore uses a hierarchical authorization model where Get/List actions
 * require IAM permission on the parent and collection resources in addition to the
 * specific resource instance. For example, GetApiKeyCredentialProvider needs:
 *   - token-vault/default                             (vault)
 *   - token-vault/default/apikeycredentialprovider    (collection)
 *   - token-vault/default/apikeycredentialprovider/*  (instance)
 *
 * @internal
 */
export const TOKEN_VAULT_API_KEY_PARENT_RESOURCES = [
  'token-vault/default',
  'token-vault/default/apikeycredentialprovider',
] as const;

/**
 * @internal
 */
export const TOKEN_VAULT_OAUTH2_PARENT_RESOURCES = [
  'token-vault/default',
  'token-vault/default/oauth2credentialprovider',
] as const;

/**
 * @internal
 */
export const WORKLOAD_IDENTITY_PARENT_RESOURCES = [
  'workload-identity-directory/default',
  'workload-identity-directory/default/workload-identity',
] as const;

/**
 * Workload identity resource ARN segments required by data-plane actions
 * (GetResourceApiKey, GetResourceOauth2Token, CompleteResourceTokenAuth).
 *
 * These actions require both the workload identity directory and a wildcard
 * over workload identities because the specific identity is created dynamically
 * by the gateway/service at runtime.
 *
 * @internal
 */
export const WORKLOAD_IDENTITY_USE_RESOURCES = [
  'workload-identity-directory/default',
  'workload-identity-directory/default/workload-identity/*',
] as const;

/**
 * Build the full set of resource ARNs for an identity grant: the instance ARN
 * plus all parent/collection ARNs that the service's authorization model requires.
 *
 * @internal
 */
export function buildIdentityResourceArns(
  scope: IConstruct,
  instanceArn: string,
  parentResources: readonly string[],
): string[] {
  const stack = Stack.of(scope);
  const parentArns = parentResources.map(resource =>
    stack.formatArn({
      service: 'bedrock-agentcore',
      resource,
      arnFormat: ArnFormat.NO_RESOURCE_NAME,
    }),
  );
  return [instanceArn, ...parentArns];
}

/**
 * Grant read and list permissions on a specific identity resource, including
 * parent/collection ARNs required by the Bedrock AgentCore authorization model.
 *
 * @internal
 */
export function grantReadWithList(
  scope: IConstruct,
  grantee: iam.IGrantable,
  resourceArn: string,
  resourceReadActions: string[],
  listActions: string[],
  parentResources: readonly string[],
): iam.Grant {
  return iam.Grant.addToPrincipal({
    grantee,
    actions: [...resourceReadActions, ...listActions],
    resourceArns: buildIdentityResourceArns(scope, resourceArn, parentResources),
  });
}

/**
 * Kind of Token Vault credential provider, selecting the Secrets Manager name
 * segment that AgentCore uses for the backing secret.
 *
 * @internal
 */
export type CredentialSecretKind = 'apikey' | 'oauth2';

/**
 * Read the provider name from a Token Vault credential provider ARN.
 *
 * The ARN has the form
 *   arn:<partition>:bedrock-agentcore:<region>:<account>:token-vault/default/<type>/<name>
 * so the name is the fourth `/` segment of the sixth `:` field. For a literal ARN this
 * returns the name as a plain string. For a deploy-time token it returns
 * `Fn::Select`/`Fn::Split`, which CloudFormation evaluates when it deploys the stack.
 *
 * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/scope-credential-provider-access.html
 * @internal
 */
export function providerNameFromArn(providerArn: string): string {
  return Fn.select(3, Fn.split('/', Fn.select(5, Fn.split(':', providerArn))));
}

/**
 * Build the Secrets Manager ARN for the service-managed secret that backs a
 * Token Vault credential provider.
 *
 * AgentCore stores each provider's credential in Secrets Manager under a name
 * that starts with the provider name, followed by generated characters:
 *   bedrock-agentcore-identity!default/apikey/<providerName>-*   (API key)
 *   bedrock-agentcore-identity!default/oauth2/<providerName>-*   (OAuth2)
 * This is the resource pattern the AgentCore documentation gives for these
 * secrets. It also matches the secret of a provider whose name starts with
 * `<providerName>-` in the same account and Region.
 *
 * The provider name is safe to place in an IAM Resource because it is a plain
 * string: a synth-time literal from `Names.uniqueResourceName`, an explicit name,
 * or at worst a deploy-time string token — any of which resolves to a string in
 * the ARN. This is unlike the CFN secret-ARN attribute, which is not a plain
 * string and so cannot be inlined (see `grantCredentialSecret`).
 *
 * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/harness-security.html
 * @internal
 */
export function credentialSecretArn(
  scope: IConstruct,
  kind: CredentialSecretKind,
  providerName: string,
): string {
  return Stack.of(scope).formatArn({
    service: 'secretsmanager',
    resource: 'secret',
    resourceName: `bedrock-agentcore-identity!default/${kind}/${providerName}-*`,
    arnFormat: ArnFormat.COLON_RESOURCE_NAME,
  });
}

/**
 * Grants Secrets Manager actions on the credential secret when an ARN is available
 * (e.g. not omitted on import). Used for both read (GetSecretValue) and write
 * (PutSecretValue) grants.
 *
 * The CFN attribute for the secret ARN (e.g. `attrApiKeySecretArn`) is not a plain
 * string, so the Token cannot be placed directly in an IAM Resource field. In that
 * case the grant uses `scopedSecretArn`, the `<providerName>-*` pattern from
 * `credentialSecretArn`. When a literal ARN is supplied (e.g. via
 * `fromApiKeyCredentialProviderAttributes`) the grant uses it directly.
 *
 * @internal
 */
export function grantCredentialSecret(
  grantee: iam.IGrantable,
  secretArn: string | undefined,
  secretActions: string[],
  scopedSecretArn: string,
): iam.Grant | undefined {
  if (secretArn == null || secretArn === '') {
    return undefined;
  }
  return iam.Grant.addToPrincipal({
    grantee,
    actions: secretActions,
    resourceArns: [Token.isUnresolved(secretArn) ? scopedSecretArn : secretArn],
  });
}
