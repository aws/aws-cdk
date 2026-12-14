/**
 * Integration test: Identity grant methods (grantRead, grantAdmin, grantFullAccess)
 * for WorkloadIdentity, ApiKeyCredentialProvider, and OAuth2CredentialProvider.
 *
 * Each Lambda function is granted a specific permission scope and then invoked to run
 * ALL probe categories (read, admin, use). The test verifies both positive access (granted
 * actions succeed) and negative access (non-granted actions are denied), proving that
 * grants are neither under- nor over-permissive.
 */

/// !cdk-integ aws-cdk-bedrock-agentcore-identity-grants-1

import * as path from 'path';
import * as integ from '@aws-cdk/integ-tests-alpha';
import { AwsApiCall, Match } from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as agentcore from 'aws-cdk-lib/aws-bedrockagentcore';

const app = new cdk.App();

const stack = new cdk.Stack(app, 'aws-cdk-bedrock-agentcore-identity-grants-1');

// ===== Identity Resources =====

const apiKeyProvider = new agentcore.ApiKeyCredentialProvider(stack, 'ApiKeyProvider', {
  apiKeyCredentialProviderName: 'integ-grants-api-key',
  apiKey: cdk.SecretValue.unsafePlainText('integ-placeholder-api-key'),
  tags: { integ: 'identity-grants' },
});

const oauthProvider = agentcore.OAuth2CredentialProvider.usingGithub(stack, 'OAuthProvider', {
  oAuth2CredentialProviderName: 'integ-grants-oauth',
  clientId: 'integ-github-client-id',
  clientSecret: cdk.SecretValue.unsafePlainText('integ-github-client-secret'),
  tags: { integ: 'identity-grants' },
});

const workloadIdentity = new agentcore.WorkloadIdentity(stack, 'WorkloadIdentity', {
  workloadIdentityName: 'integ-grants-workload-identity',
  tags: { integ: 'identity-grants' },
});

// ===== Probe handler =====
// All three Lambdas run identity-grants-probe/index.ts. EXPECTED_DENIED tells it which
// probe categories ('read', 'admin', 'use') the Lambda's grant should not allow.

const PROBE_ENTRY = path.join(__dirname, 'identity-grants-probe', 'index.ts');

// ===== 1. grantRead Lambda =====
// Verifies: read probes pass, admin and use probes are denied.

const readFn = new nodejs.NodejsFunction(stack, 'GrantReadFn', {
  runtime: lambda.Runtime.NODEJS_22_X,
  entry: PROBE_ENTRY,
  timeout: cdk.Duration.seconds(120),
  environment: {
    API_KEY_PROVIDER_ARN: apiKeyProvider.credentialProviderArn,
    OAUTH_PROVIDER_ARN: oauthProvider.credentialProviderArn,
    WORKLOAD_IDENTITY_ARN: workloadIdentity.workloadIdentityArn,
    EXPECTED_DENIED: JSON.stringify(['admin', 'use']),
  },
});

apiKeyProvider.grantRead(readFn);
oauthProvider.grantRead(readFn);
workloadIdentity.grantRead(readFn);

// ===== 2. grantAdmin Lambda =====
// Verifies: read and admin probes pass (ADMIN_PERMS includes Get*), use probes are denied.

const adminFn = new nodejs.NodejsFunction(stack, 'GrantAdminFn', {
  runtime: lambda.Runtime.NODEJS_22_X,
  entry: PROBE_ENTRY,
  timeout: cdk.Duration.seconds(120),
  environment: {
    API_KEY_PROVIDER_ARN: apiKeyProvider.credentialProviderArn,
    OAUTH_PROVIDER_ARN: oauthProvider.credentialProviderArn,
    WORKLOAD_IDENTITY_ARN: workloadIdentity.workloadIdentityArn,
    EXPECTED_DENIED: JSON.stringify(['use']),
  },
});

apiKeyProvider.grantAdmin(adminFn);
oauthProvider.grantAdmin(adminFn);
workloadIdentity.grantAdmin(adminFn);

// ===== 3. grantFullAccess Lambda =====
// Verifies: all probes pass, nothing is denied.

const fullAccessFn = new nodejs.NodejsFunction(stack, 'GrantFullAccessFn', {
  runtime: lambda.Runtime.NODEJS_22_X,
  entry: PROBE_ENTRY,
  timeout: cdk.Duration.seconds(120),
  environment: {
    API_KEY_PROVIDER_ARN: apiKeyProvider.credentialProviderArn,
    OAUTH_PROVIDER_ARN: oauthProvider.credentialProviderArn,
    WORKLOAD_IDENTITY_ARN: workloadIdentity.workloadIdentityArn,
    EXPECTED_DENIED: JSON.stringify([]),
  },
});

apiKeyProvider.grantFullAccess(fullAccessFn);
oauthProvider.grantFullAccess(fullAccessFn);
workloadIdentity.grantFullAccess(fullAccessFn);

// ===== 4. grantUse on an imported provider =====
// Verifies: a Lambda with grantUse on an imported provider can read that provider's secret
// and is denied the secret of a provider it was not granted. The import passes the provider
// and secret ARNs as tokens, so the provider name is read from the ARN at deploy time.
// The other provider's name doesn't start with 'integ-grants-api-key-', so no grant's
// `<name>-*` pattern in this stack covers it.

const otherApiKeyProvider = new agentcore.ApiKeyCredentialProvider(stack, 'OtherApiKeyProvider', {
  apiKeyCredentialProviderName: 'integ-grants-other-key',
  apiKey: cdk.SecretValue.unsafePlainText('integ-placeholder-other-key'),
  tags: { integ: 'identity-grants' },
});

const importedApiKeyProvider = agentcore.ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'ImportedApiKeyProvider', {
  credentialProviderArn: apiKeyProvider.credentialProviderArn,
  apiKeySecretArn: apiKeyProvider.apiKeySecretArn,
});

const importUseFn = new nodejs.NodejsFunction(stack, 'ImportedGrantUseFn', {
  runtime: lambda.Runtime.NODEJS_22_X,
  entry: path.join(__dirname, 'identity-grants-probe', 'import-probe.ts'),
  timeout: cdk.Duration.seconds(60),
  environment: {
    OWN_PROVIDER_NAME: 'integ-grants-api-key',
    OTHER_PROVIDER_NAME: 'integ-grants-other-key',
  },
});

importedApiKeyProvider.grantUse(importUseFn);
// grantRead has no Secrets Manager actions. It lets the probe look up both secret ARNs.
apiKeyProvider.grantRead(importUseFn);
otherApiKeyProvider.grantRead(importUseFn);

// ===== IntegTest with Lambda invoke assertions =====

const integTest = new integ.IntegTest(app, 'BedrockAgentCoreIdentityGrants', {
  testCases: [stack],
  regions: ['us-east-1'],
});

// Helper: invoke a Lambda and assert it reports no unexpected access results.
// Each Lambda returns { passed: boolean, ... } where passed means the actual
// access/denial pattern matches the expected pattern for that permission level.
// Retries up to 10 min with 30s intervals to allow IAM policy propagation.
function assertLambdaPasses(fn: lambda.Function) {
  const invoke = integTest.assertions.awsApiCall('Lambda', 'invoke', {
    FunctionName: fn.functionName,
    InvocationType: 'RequestResponse',
  });

  invoke.provider.addToRolePolicy({
    Effect: 'Allow',
    Action: ['lambda:InvokeFunction'],
    Resource: ['*'],
  });

  invoke.expect(
    integ.ExpectedResult.objectLike({
      Payload: Match.serializedJson(Match.objectLike({ passed: true })),
    }),
  ).waitForAssertions({
    interval: cdk.Duration.seconds(30),
    totalTimeout: cdk.Duration.minutes(10),
  });

  // The waiter's isCompleteProvider also needs invoke permission for retries
  if (invoke instanceof AwsApiCall) {
    invoke.waiterProvider?.addToRolePolicy({
      Effect: 'Allow',
      Action: ['lambda:InvokeFunction'],
      Resource: ['*'],
    });
  }
}

assertLambdaPasses(readFn);
assertLambdaPasses(adminFn);
assertLambdaPasses(fullAccessFn);
assertLambdaPasses(importUseFn);

app.synth();
