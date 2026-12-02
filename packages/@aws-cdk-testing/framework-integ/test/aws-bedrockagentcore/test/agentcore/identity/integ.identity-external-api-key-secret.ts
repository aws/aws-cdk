/**
 * Integration test: ApiKeyCredentialProvider that reads the API key from a
 * Secrets Manager secret the user manages (ApiKeySecretSource: EXTERNAL).
 *
 * The assertion reads the provider back from the control plane and checks that
 * it points at the user's secret instead of a service-managed copy of the key.
 */

/// !cdk-integ aws-cdk-bedrock-agentcore-identity-external-api-key-secret-1

import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as agentcore from 'aws-cdk-lib/aws-bedrockagentcore';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';

const app = new cdk.App();

const stack = new cdk.Stack(app, 'aws-cdk-bedrock-agentcore-identity-external-api-key-secret-1');

const secret = new secretsmanager.Secret(stack, 'ApiKeySecret', {
  generateSecretString: {
    secretStringTemplate: JSON.stringify({}),
    generateStringKey: 'token',
    excludePunctuation: true,
  },
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

new agentcore.ApiKeyCredentialProvider(stack, 'ApiKeyProvider', {
  apiKeyCredentialProviderName: 'integ-external-api-key',
  apiKeySecret: { secret, jsonKey: 'token' },
  tags: { integ: 'identity-external-secret' },
});

const integTest = new integ.IntegTest(app, 'BedrockAgentCoreIdentityExternalApiKeySecret', {
  testCases: [stack],
  regions: ['us-east-1', 'us-west-2', 'eu-central-1'],
});

integTest.assertions
  .awsApiCall('BedrockAgentCoreControl', 'getApiKeyCredentialProvider', {
    name: 'integ-external-api-key',
  })
  .expect(integ.ExpectedResult.objectLike({
    name: 'integ-external-api-key',
    apiKeySecretArn: { secretArn: secret.secretArn },
  }));

app.synth();
