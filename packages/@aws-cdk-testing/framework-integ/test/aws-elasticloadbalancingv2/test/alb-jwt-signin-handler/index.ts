/* eslint-disable @typescript-eslint/no-require-imports */
import { CognitoIdentityProviderClient, AdminInitiateAuthCommand } from '@aws-sdk/client-cognito-identity-provider';
import * as https from 'https';

interface SigninEvent {
  /**
   * How to send the token to the ALB.
   * - 'valid' (default): a valid Cognito access token
   * - 'missing': no Authorization header
   * - 'invalid': an access token with a broken signature
   * - 'wrong-claim': a valid Cognito ID token, which fails the listener's `token_use` claim check
   */
  readonly token?: 'valid' | 'missing' | 'invalid' | 'wrong-claim';
}

export const handler: AWSLambda.Handler<SigninEvent, string> = async (event) => {
  const mode = event?.token ?? 'valid';
  const headers: Record<string, string> = {};

  if (mode !== 'missing') {
    const cognitoClient = new CognitoIdentityProviderClient({});

    // Authenticate with Cognito to get JWT
    const authResponse = await cognitoClient.send(new AdminInitiateAuthCommand({
      UserPoolId: process.env.USER_POOL_ID,
      ClientId: process.env.CLIENT_ID,
      AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
      AuthParameters: {
        USERNAME: process.env.TEST_USERNAME!,
        PASSWORD: process.env.TEST_PASSWORD!,
      },
    }));

    const result = authResponse.AuthenticationResult!;
    let token = mode === 'wrong-claim' ? result.IdToken! : result.AccessToken!;
    if (mode === 'invalid') {
      // Break the signature by replacing its last characters
      token = `${token.slice(0, -8)}AAAAAAAA`;
    }
    headers.Authorization = `Bearer ${token}`;
  }

  // Make HTTPS request to ALB
  const { statusCode, body } = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
    const req = https.get(process.env.TEST_URL!, { headers }, (res) => {
      let data = '';
      res.on('data', (chunk: string) => data += chunk);
      res.on('end', () => resolve({ statusCode: res.statusCode ?? 0, body: data }));
    });
    req.on('error', reject);
  });

  if (mode === 'valid') {
    return statusCode === 200 ? body : `Unexpected status ${statusCode}`;
  }
  // The ALB must reject the request instead of passing it to the next action
  return statusCode >= 400 && statusCode < 500 && body !== 'Authenticated' ? 'Rejected' : `Unexpected status ${statusCode}`;
};
