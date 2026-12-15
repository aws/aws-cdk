/**
 * Probe handler for integ.identity-grants.
 *
 * All three test Lambdas run this handler. The EXPECTED_DENIED environment variable
 * lists the probe categories ('read', 'admin', 'use') that the Lambda's grant should
 * NOT allow. The handler runs every probe and then checks that:
 *   - every probe in an expected-denied category got AccessDenied, and
 *   - no probe in an allowed category got AccessDenied.
 */
import {
  BedrockAgentCoreControlClient,
  GetApiKeyCredentialProviderCommand,
  GetOauth2CredentialProviderCommand,
  GetWorkloadIdentityCommand,
  UpdateApiKeyCredentialProviderCommand,
  UpdateOauth2CredentialProviderCommand,
  UpdateWorkloadIdentityCommand,
} from '@aws-sdk/client-bedrock-agentcore-control';
import {
  BedrockAgentCoreClient,
  GetResourceApiKeyCommand,
  GetWorkloadAccessTokenCommand,
} from '@aws-sdk/client-bedrock-agentcore';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

type Category = 'read' | 'admin' | 'use';

interface ProbeResult {
  category: Category;
  type: string;
  status: 'succeeded' | 'authorized_non_access_error';
  error?: string;
}

interface DeniedProbe {
  category: Category;
  type: string;
}

/** Returns the last `/` segment of an ARN's resource part, which is the resource name. */
function nameFromArn(arn: string | undefined): string {
  const resource = (arn ?? '').split(':')[5] ?? '';
  const segments = resource.split('/');
  const name = segments[segments.length - 1];
  if (!name) {
    throw new Error(`Unable to parse resource name from ARN: ${arn}`);
  }
  return name;
}

function isAccessDenied(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  const httpStatus = typeof error === 'object' && error !== null && '$metadata' in error
    ? (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    : 0;
  return httpStatus === 403
    || name.includes('AccessDenied')
    || name.includes('Unauthorized')
    || name.includes('Forbidden')
    || message.includes('AccessDenied')
    || message.includes('not authorized')
    || message.includes('Not authorized');
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export async function handler() {
  try {
    const controlClient = new BedrockAgentCoreControlClient({});
    const runtimeClient = new BedrockAgentCoreClient({});

    const apiKeyName = nameFromArn(process.env.API_KEY_PROVIDER_ARN);
    const oauthName = nameFromArn(process.env.OAUTH_PROVIDER_ARN);
    const workloadName = nameFromArn(process.env.WORKLOAD_IDENTITY_ARN);
    const expectedDenied: Category[] = JSON.parse(process.env.EXPECTED_DENIED || '[]');

    const results: ProbeResult[] = [];
    const accessDenied: DeniedProbe[] = [];

    /** Runs one call and records whether IAM allowed it. */
    async function probe(category: Category, type: string, call: () => Promise<unknown>) {
      try {
        await call();
        results.push({ category, type, status: 'succeeded' });
      } catch (error) {
        if (isAccessDenied(error)) {
          accessDenied.push({ category, type });
        } else {
          results.push({ category, type, status: 'authorized_non_access_error', error: describeError(error) });
        }
      }
    }

    // ---- Use probes ----
    // GetWorkloadAccessToken first (needed to call GetResourceApiKey)
    let workloadIdentityToken = '';
    await probe('use', 'use_get_workload_access_token', async () => {
      const tokenResp = await runtimeClient.send(new GetWorkloadAccessTokenCommand({ workloadName }));
      workloadIdentityToken = tokenResp.workloadAccessToken ?? '';
    });

    // GetResourceApiKey - only attempt with a real token; with a placeholder token
    // the service may return a validation error instead of AccessDenied, making the
    // result ambiguous. When the token call was denied, we already know 'use' is denied.
    if (workloadIdentityToken) {
      await probe('use', 'use_get_resource_api_key', () => runtimeClient.send(new GetResourceApiKeyCommand({
        resourceCredentialProviderName: apiKeyName,
        workloadIdentityToken,
      })));
    }

    // OAuth2 credential-secret probe: read the OAuth2 provider's backing secret directly
    // from Secrets Manager. This exercises the scoped secret grant, which only grantUse and
    // grantFullAccess include (read), so it maps to the 'use' category. It confirms the real
    // OAuth2 secret name matches the narrowed resource the grant was scoped to.
    // Every grant level includes read, so looking up the secret ARN must succeed. If it
    // fails, or returns no secret ARN, the test fails instead of skipping the probe.
    let oauthSecretArn: string | undefined;
    try {
      const oauthDef = await controlClient.send(new GetOauth2CredentialProviderCommand({ name: oauthName }));
      oauthSecretArn = oauthDef.clientSecretArn?.secretArn;
    } catch (error) {
      throw new Error(`Could not look up the OAuth2 provider's secret ARN: ${describeError(error)}`);
    }
    if (!oauthSecretArn) {
      throw new Error('GetOauth2CredentialProvider returned no clientSecretArn.secretArn');
    }
    const smClient = new SecretsManagerClient({});
    await probe('use', 'use_get_oauth2_secret', () => smClient.send(new GetSecretValueCommand({ SecretId: oauthSecretArn })));

    // ---- Read probes ----
    await probe('read', 'read_api_key', () => controlClient.send(new GetApiKeyCredentialProviderCommand({ name: apiKeyName })));
    await probe('read', 'read_oauth', () => controlClient.send(new GetOauth2CredentialProviderCommand({ name: oauthName })));
    await probe('read', 'read_workload_identity', () => controlClient.send(new GetWorkloadIdentityCommand({ name: workloadName })));

    // ---- Admin probes ----
    await probe('admin', 'admin_api_key', () => controlClient.send(new UpdateApiKeyCredentialProviderCommand({
      name: apiKeyName,
      apiKey: 'integ-placeholder-api-key',
    })));
    await probe('admin', 'admin_oauth', () => controlClient.send(new UpdateOauth2CredentialProviderCommand({
      name: oauthName,
      credentialProviderVendor: 'GithubOauth2',
      oauth2ProviderConfigInput: {
        githubOauth2ProviderConfig: { clientId: 'integ-github-client-id', clientSecret: 'integ-github-client-secret' },
      },
    })));
    await probe('admin', 'admin_workload_identity', () => controlClient.send(new UpdateWorkloadIdentityCommand({ name: workloadName })));

    // ---- Determine pass/fail ----
    // unexpectedDenied: probes that got AccessDenied but should NOT have been denied
    const unexpectedDenied = accessDenied.filter((d) => !expectedDenied.includes(d.category));
    // overPermissive: probes in expected-denied categories that were NOT denied
    // (succeeded or got a non-access error, meaning IAM allowed the call)
    const overPermissive = results.filter((r) => expectedDenied.includes(r.category));
    // missingDenied: expected-denied categories where no probe was even attempted
    // (should not happen unless the probes are misconfigured)
    const attemptedCategories = [...results, ...accessDenied].map((r) => r.category);
    const missingDenied = expectedDenied.filter((category) => !attemptedCategories.includes(category));

    const passed = unexpectedDenied.length === 0 && overPermissive.length === 0 && missingDenied.length === 0;

    if (!passed) {
      console.error('GRANT TEST FAILED:', JSON.stringify({ unexpectedDenied, overPermissive, missingDenied }));
    }

    return { results, accessDenied, unexpectedDenied, overPermissive, missingDenied, passed };
  } catch (fatal) {
    const fatalType = fatal instanceof Error ? fatal.name : typeof fatal;
    console.error(`FATAL: probe execution failed (type=${fatalType})`);
    return {
      results: [],
      accessDenied: [],
      unexpectedDenied: [],
      overPermissive: [],
      missingDenied: [],
      passed: false,
      fatalError: fatal instanceof Error ? fatal.message : String(fatal),
    };
  }
}
