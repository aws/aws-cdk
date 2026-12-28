/**
 * Probe handler for the imported-provider case in integ.identity-grants.
 *
 * The Lambda has grantUse on an imported API key provider (OWN_PROVIDER_NAME) and no
 * grant on a second provider (OTHER_PROVIDER_NAME). It also has grantRead on both, which
 * only allows looking up their secret ARNs. The handler checks that it can read its own
 * provider's secret and is denied the other provider's secret.
 */
import { BedrockAgentCoreControlClient, GetApiKeyCredentialProviderCommand } from '@aws-sdk/client-bedrock-agentcore-control';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const controlClient = new BedrockAgentCoreControlClient({});
const secretsClient = new SecretsManagerClient({});

async function secretArnOf(name: string): Promise<string> {
  const provider = await controlClient.send(new GetApiKeyCredentialProviderCommand({ name }));
  const secretArn = provider.apiKeySecretArn?.secretArn;
  if (!secretArn) {
    throw new Error(`GetApiKeyCredentialProvider returned no apiKeySecretArn.secretArn for ${name}`);
  }
  return secretArn;
}

/** Returns 'allowed', 'denied' (AccessDenied), or the error for any other failure. */
async function readSecret(secretArn: string): Promise<string> {
  try {
    await secretsClient.send(new GetSecretValueCommand({ SecretId: secretArn }));
    return 'allowed';
  } catch (error) {
    if (error instanceof Error && error.name === 'AccessDeniedException') {
      return 'denied';
    }
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
}

export async function handler() {
  try {
    const own = await readSecret(await secretArnOf(process.env.OWN_PROVIDER_NAME ?? ''));
    const other = await readSecret(await secretArnOf(process.env.OTHER_PROVIDER_NAME ?? ''));
    const passed = own === 'allowed' && other === 'denied';
    if (!passed) {
      console.error('IMPORT GRANT TEST FAILED:', JSON.stringify({ own, other }));
    }
    return { own, other, passed };
  } catch (fatal) {
    console.error('FATAL:', fatal);
    return { passed: false, fatalError: fatal instanceof Error ? fatal.message : String(fatal) };
  }
}
