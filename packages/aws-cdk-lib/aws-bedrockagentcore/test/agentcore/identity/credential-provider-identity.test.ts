import { Annotations, Match, Template } from '../../../../assertions';
import * as iam from '../../../../aws-iam';
import * as cdk from '../../../../core';
import type { OAuth2AuthorizationServerMetadata } from '../../../lib';
import {
  ApiKeyCredentialLocation,
  ApiKeyCredentialProvider,
  GatewayCredentialProvider,
  OAuth2CredentialProvider,
} from '../../../lib';

describe('ApiKeyCredentialProvider', () => {
  test('synthesizes expected CloudFormation resource', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'my_api_key_provider',
      apiKey: cdk.SecretValue.unsafePlainText('super-secret'),
      tags: { team: 'agents' },
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::BedrockAgentCore::ApiKeyCredentialProvider', 1);
    template.hasResourceProperties('AWS::BedrockAgentCore::ApiKeyCredentialProvider', {
      Name: 'my_api_key_provider',
      ApiKey: 'super-secret',
      Tags: Match.arrayWith([{ Key: 'team', Value: 'agents' }]),
    });
  });

  test('grantRead scopes actions to provider ARN and parent resources', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantRead(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              'bedrock-agentcore:GetApiKeyCredentialProvider',
              'bedrock-agentcore:ListApiKeyCredentialProviders',
            ]),
            Resource: Match.not(Match.exact('*')),
          }),
        ]),
      },
    });
  });

  test('grantUse includes Secrets Manager read on the credential secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
          }),
        ]),
      },
    });
  });

  test('grantUse on imported provider omits Secrets Manager when secret ARN is unknown', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/apikeycredentialprovider/existing',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    imported.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'bedrock-agentcore:GetResourceApiKey',
          }),
        ]),
      },
    });
    // Secrets Manager should NOT be granted when secret ARN is unknown
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.not(
          Match.arrayWith([
            Match.objectLike({ Action: 'secretsmanager:GetSecretValue' }),
          ]),
        ),
      },
    });
  });

  test('fromApiKeyCredentialProviderAttributes exposes ARN', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/apikeycredentialprovider/existing',
      apiKeySecretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:foo',
    });

    expect(imported.credentialProviderArn).toContain('apikeycredentialprovider/existing');
    expect(imported.bindForGatewayApiKeyTarget().secretArn).toContain('secretsmanager');
  });

  test('bindForGatewayApiKeyTarget throws when secret ARN is missing on import', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/apikeycredentialprovider/existing',
    });

    expect(() => imported.bindForGatewayApiKeyTarget()).toThrow(/apiKeySecretArn/);
  });
});

describe('credential secret grants are scoped to the provider', () => {
  test('grantUse scopes the Secrets Manager read to this provider secret, not all AgentCore secrets', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const template = Template.fromStack(stack);
    // The secret read is scoped to exactly this provider's service-managed secret.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/keyprov-*']],
            },
          }),
        ]),
      },
    });
    // The account/Region-wide AgentCore secret wildcard is never granted.
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('grantAdmin scopes the Secrets Manager write (PutSecretValue) to this provider secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantAdmin(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'secretsmanager:PutSecretValue',
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/keyprov-*']],
            },
          }),
        ]),
      },
    });
  });

  test('a grant on one provider does not cover a provider whose name does not share its prefix', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const allowed = new ApiKeyCredentialProvider(stack, 'Allowed', {
      apiKeyCredentialProviderName: 'allowed-prov',
      apiKey: cdk.SecretValue.unsafePlainText('k1'),
    });
    new ApiKeyCredentialProvider(stack, 'Victim', {
      apiKeyCredentialProviderName: 'victim-prov',
      apiKey: cdk.SecretValue.unsafePlainText('k2'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    allowed.grantUse(role);

    const template = Template.fromStack(stack);
    // Grant is scoped to the allowed provider only.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/allowed-prov-*']],
            },
          }),
        ]),
      },
    });
    // Neither the victim provider nor the account-wide wildcard is reachable.
    const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
    expect(policies).not.toContain('victim-prov');
    expect(policies).not.toContain('bedrock-agentcore-identity!*');
  });

  test('a grant on provider prov uses prov-*, which also matches the secret of a provider named prov-x', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const prov = new ApiKeyCredentialProvider(stack, 'Prov', {
      apiKeyCredentialProviderName: 'prov',
      apiKey: cdk.SecretValue.unsafePlainText('k1'),
    });
    new ApiKeyCredentialProvider(stack, 'ProvX', {
      apiKeyCredentialProviderName: 'prov-x',
      apiKey: cdk.SecretValue.unsafePlainText('k2'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    prov.grantUse(role);

    // The resource is the pattern the AgentCore docs give for this provider's secret.
    // prov-x's secret (bedrock-agentcore-identity!default/apikey/prov-x-<8>-<6>) also matches prov-*.
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/prov-*']],
            },
          }),
        ]),
      },
    });
  });

  test('imported provider with a token provider ARN and a token secret ARN reads the provider name at deploy time', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: cdk.Fn.importValue('ProviderArn'),
      apiKeySecretArn: cdk.Fn.importValue('SecretArn'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    imported.grantUse(role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', [
                'arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/',
                { 'Fn::Select': [3, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { 'Fn::ImportValue': 'ProviderArn' }] }] }] }] },
                '-*',
              ]],
            },
          }),
        ]),
      },
    });
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('wildcardSecretArnGrant'));
  });

  test('imported OAuth2 provider with a token secret ARN scopes from the provider ARN name', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = OAuth2CredentialProvider.fromOAuth2CredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/oauth2credentialprovider/existing',
      credentialProviderVendor: 'GithubOauth2',
      clientSecretArn: cdk.Fn.importValue('SecretArn'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    imported.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/oauth2/existing-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('grantUse on a provider created without a name scopes to the generated name', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const generatedName = stack.resolve(provider.apiKeyCredentialProviderName);
    const template = Template.fromStack(stack);
    // The CFN Name and the grant use the same generated name.
    template.hasResourceProperties('AWS::BedrockAgentCore::ApiKeyCredentialProvider', { Name: generatedName });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/' + generatedName + '-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('OAuth2 grantUse on a provider created without a name scopes to the generated name', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingCustom(stack, 'Provider', {
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://example.com/.well-known/openid-configuration',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const generatedName = stack.resolve(provider.oAuth2CredentialProviderName);
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', { Name: generatedName });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/oauth2/' + generatedName + '-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('imported provider with a literal secret ARN stays tightly scoped', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/apikeycredentialprovider/existing',
      apiKeySecretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-literal-secret-abc123',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    imported.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:my-literal-secret-abc123',
          }),
        ]),
      },
    });
  });

  test('imported provider with a token secret ARN scopes from the provider ARN name', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = ApiKeyCredentialProvider.fromApiKeyCredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/apikeycredentialprovider/existing',
      apiKeySecretArn: cdk.Fn.importValue('SecretArn'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    imported.grantUse(role);

    const template = Template.fromStack(stack);
    // The secret ARN is an unresolved token, but the provider name ("existing") is
    // read from the last segment of the literal provider ARN, so the grant is
    // scoped to that provider's secret rather than the account-wide wildcard.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/existing-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('OAuth2 grantUse scopes the Secrets Manager read to this provider secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingCustom(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://example.com/.well-known/openid-configuration',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/oauth2/oauthprov-*']],
            },
          }),
        ]),
      },
    });
  });

  test('API key grantFullAccess scopes read and write to this provider secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantFullAccess(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue', 'secretsmanager:PutSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/apikey/keyprov-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('OAuth2 grantAdmin scopes the Secrets Manager write (PutSecretValue) to this provider secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingCustom(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://example.com/.well-known/openid-configuration',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantAdmin(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'secretsmanager:PutSecretValue',
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/oauth2/oauthprov-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });

  test('OAuth2 grantFullAccess scopes read and write to this provider secret', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingCustom(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://example.com/.well-known/openid-configuration',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantFullAccess(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue', 'secretsmanager:PutSecretValue']),
            Resource: {
              'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':secretsmanager:us-east-1:123456789012:secret:bedrock-agentcore-identity!default/oauth2/oauthprov-*']],
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).not.toContain('bedrock-agentcore-identity!*');
  });
});

describe('OAuth2CredentialProvider', () => {
  test('synthesizes expected CloudFormation resource', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    OAuth2CredentialProvider.usingGithub(stack, 'Provider', {
      oAuth2CredentialProviderName: 'my_oauth_provider',
      clientId: 'gh-client',
      clientSecret: cdk.SecretValue.unsafePlainText('gh-secret'),
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::BedrockAgentCore::OAuth2CredentialProvider', 1);
    template.hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', {
      Name: 'my_oauth_provider',
      CredentialProviderVendor: 'GithubOauth2',
      Oauth2ProviderConfigInput: {
        GithubOauth2ProviderConfig: {
          ClientId: 'gh-client',
          ClientSecret: 'gh-secret',
        },
      },
    });
  });

  test('grantUse applies token actions to provider ARN', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingCustom(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://example.com/.well-known/openid-configuration',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantUse(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
          }),
        ]),
      },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['bedrock-agentcore:GetResourceOauth2Token']),
          }),
        ]),
      },
    });
  });

  test('usingYandex synthesizes included config with client credentials only', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    OAuth2CredentialProvider.usingYandex(stack, 'Yandex', {
      oAuth2CredentialProviderName: 'yandex_idp',
      clientId: 'yandex-cid',
      clientSecret: cdk.SecretValue.unsafePlainText('yandex-csec'),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', {
      Name: 'yandex_idp',
      CredentialProviderVendor: 'YandexOauth2',
      Oauth2ProviderConfigInput: {
        IncludedOauth2ProviderConfig: {
          ClientId: 'yandex-cid',
          ClientSecret: 'yandex-csec',
        },
      },
    });
  });

  test('usingOkta synthesizes IncludedOauth2ProviderConfig', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    OAuth2CredentialProvider.usingOkta(stack, 'Okta', {
      oAuth2CredentialProviderName: 'okta_idp',
      clientId: 'okta-cid',
      clientSecret: cdk.SecretValue.unsafePlainText('okta-csec'),
      issuer: 'https://dev-123.okta.com/oauth2/default',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', {
      Name: 'okta_idp',
      CredentialProviderVendor: 'OktaOauth2',
      Oauth2ProviderConfigInput: {
        IncludedOauth2ProviderConfig: {
          ClientId: 'okta-cid',
          ClientSecret: 'okta-csec',
          Issuer: 'https://dev-123.okta.com/oauth2/default',
        },
      },
    });
  });

  test('bindForGatewayOAuthTarget forwards scopes', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingSlack(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'slack-client',
      clientSecret: cdk.SecretValue.unsafePlainText('slack-secret'),
    });

    const binding = provider.bindForGatewayOAuthTarget(['chat:write'], { foo: 'bar' });
    expect(binding.scopes).toEqual(['chat:write']);
    expect(binding.customParameters).toEqual({ foo: 'bar' });
    expect(binding.providerArn).toBe(provider.credentialProviderArn);
  });

  test('usingCustom rejects discoveryUrl and authorizationServerMetadata together', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const metadata: OAuth2AuthorizationServerMetadata = {
      issuer: 'https://idp.example.com',
      authorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
      tokenEndpoint: 'https://idp.example.com/oauth2/token',
    };

    expect(() =>
      OAuth2CredentialProvider.usingCustom(stack, 'Bad', {
        clientId: 'cid',
        clientSecret: cdk.SecretValue.unsafePlainText('csec'),
        discoveryUrl: 'https://idp.example.com/.well-known/openid-configuration',
        authorizationServerMetadata: metadata,
      }),
    ).toThrow(/not both/);
  });

  test('usingCustom rejects when neither discovery nor metadata is provided', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    expect(() =>
      OAuth2CredentialProvider.usingCustom(stack, 'Bad', {
        clientId: 'cid',
        clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      }),
    ).toThrow(/either discoveryUrl or authorizationServerMetadata/);
  });

  test('usingCustom maps authorizationServerMetadata to CloudFormation', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    OAuth2CredentialProvider.usingCustom(stack, 'CustomMeta', {
      oAuth2CredentialProviderName: 'custom_meta',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      authorizationServerMetadata: {
        issuer: 'https://idp.example.com',
        authorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
        tokenEndpoint: 'https://idp.example.com/oauth2/token',
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', {
      Name: 'custom_meta',
      Oauth2ProviderConfigInput: {
        CustomOauth2ProviderConfig: {
          ClientId: 'cid',
          ClientSecret: 'csec',
          OauthDiscovery: {
            AuthorizationServerMetadata: {
              Issuer: 'https://idp.example.com',
              AuthorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
              TokenEndpoint: 'https://idp.example.com/oauth2/token',
            },
          },
        },
      },
    });
  });
});

// These tests verify internal _render() equivalence between factory methods (construct vs ARN paths).
// They ensure both code paths produce identical CFN output without needing a full stack synthesis.
describe('GatewayCredentialProvider from Token Vault constructs', () => {
  test('fromApiKeyIdentity matches fromApiKeyIdentityArn for the same binding', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const apiKey = new ApiKeyCredentialProvider(stack, 'KeyProv', {
      apiKeyCredentialProviderName: 'key1',
      apiKey: cdk.SecretValue.unsafePlainText('secret'),
    });
    const binding = apiKey.bindForGatewayApiKeyTarget();
    const viaConstruct = GatewayCredentialProvider.fromApiKeyIdentity(apiKey);
    const viaArn = GatewayCredentialProvider.fromApiKeyIdentityArn({
      providerArn: binding.providerArn,
      secretArn: binding.secretArn,
    });
    expect(viaConstruct._render()).toEqual(viaArn._render());
  });

  test('fromApiKeyIdentity forwards credentialLocation', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const apiKey = new ApiKeyCredentialProvider(stack, 'KeyProv', {
      apiKey: cdk.SecretValue.unsafePlainText('secret'),
    });
    const loc = ApiKeyCredentialLocation.header({
      credentialParameterName: 'X-API-Key',
      credentialPrefix: '',
    });
    const viaConstruct = GatewayCredentialProvider.fromApiKeyIdentity(apiKey, { credentialLocation: loc });
    const binding = apiKey.bindForGatewayApiKeyTarget();
    const viaArn = GatewayCredentialProvider.fromApiKeyIdentityArn({
      providerArn: binding.providerArn,
      secretArn: binding.secretArn,
      credentialLocation: loc,
    });
    expect(viaConstruct._render()).toEqual(viaArn._render());
  });

  test('fromOauthIdentity matches fromOauthIdentityArn for the same binding', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const oauth = OAuth2CredentialProvider.usingGithub(stack, 'Gh', {
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
    });
    const viaConstruct = GatewayCredentialProvider.fromOauthIdentity(oauth, {
      scopes: ['read:user'],
      customParameters: { foo: 'bar' },
    });
    const binding = oauth.bindForGatewayOAuthTarget(['read:user'], { foo: 'bar' });
    const viaArn = GatewayCredentialProvider.fromOauthIdentityArn({
      providerArn: binding.providerArn,
      secretArn: binding.secretArn,
      scopes: binding.scopes,
      customParameters: binding.customParameters,
    });
    expect(viaConstruct._render()).toEqual(viaArn._render());
  });
});

describe('grantFullAccess scopes all permissions to provider ARN and parent resources', () => {
  test('ApiKeyCredentialProvider grantFullAccess includes parent resource ARNs', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantFullAccess(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              'bedrock-agentcore:GetApiKeyCredentialProvider',
              'bedrock-agentcore:ListApiKeyCredentialProviders',
            ]),
            Resource: Match.not(Match.exact('*')),
          }),
        ]),
      },
    });
  });

  test('OAuth2CredentialProvider grantFullAccess includes parent resource ARNs', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = OAuth2CredentialProvider.usingGithub(stack, 'Provider', {
      oAuth2CredentialProviderName: 'oauthprov',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantFullAccess(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              'bedrock-agentcore:GetOauth2CredentialProvider',
              'bedrock-agentcore:ListOauth2CredentialProviders',
            ]),
            Resource: Match.not(Match.exact('*')),
          }),
        ]),
      },
    });
  });
});

describe('Custom OAuth2 token safety', () => {
  test('usingCustom rejects both tokenized discoveryUrl and metadata', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const discoveryUrl = cdk.Lazy.string({ produce: () => 'https://idp.example.com/.well-known/openid-configuration' });
    const metadata: OAuth2AuthorizationServerMetadata = {
      issuer: cdk.Lazy.string({ produce: () => 'https://idp.example.com' }),
      authorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
      tokenEndpoint: 'https://idp.example.com/oauth2/token',
    };

    // Both provided is always an error, even when values contain Tokens
    expect(() =>
      OAuth2CredentialProvider.usingCustom(stack, 'TokenBoth', {
        clientId: 'cid',
        clientSecret: cdk.SecretValue.unsafePlainText('csec'),
        discoveryUrl,
        authorizationServerMetadata: metadata,
      }),
    ).toThrow(/not both/);
  });

  test('usingCustom with only discoveryUrl synthesizes correctly', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    OAuth2CredentialProvider.usingCustom(stack, 'CustomDisc', {
      oAuth2CredentialProviderName: 'custom_disc',
      clientId: 'cid',
      clientSecret: cdk.SecretValue.unsafePlainText('csec'),
      discoveryUrl: 'https://idp.example.com/.well-known/openid-configuration',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::BedrockAgentCore::OAuth2CredentialProvider', {
      Name: 'custom_disc',
      Oauth2ProviderConfigInput: {
        CustomOauth2ProviderConfig: {
          OauthDiscovery: {
            DiscoveryUrl: 'https://idp.example.com/.well-known/openid-configuration',
          },
        },
      },
    });
  });
});

describe('Validation edge cases', () => {
  test('fails for invalid credential provider name', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    expect(() =>
      new ApiKeyCredentialProvider(stack, 'Bad', {
        apiKeyCredentialProviderName: 'has spaces!',
        apiKey: cdk.SecretValue.unsafePlainText('k'),
      }),
    ).toThrow(/Credential provider name/);
  });

  test('tokenized tags skip validation', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const tokenKey = cdk.Lazy.string({ produce: () => 'resolved-key' });

    // Should not throw even though the key is a token (cannot be validated at synth time)
    expect(() =>
      new ApiKeyCredentialProvider(stack, 'TokenTag', {
        apiKeyCredentialProviderName: 'provider_with_token_tags',
        tags: { [tokenKey]: 'value' },
      }),
    ).not.toThrow();
  });

  test('grantAdmin grants control plane permissions', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const provider = new ApiKeyCredentialProvider(stack, 'Provider', {
      apiKeyCredentialProviderName: 'keyprov',
    });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    provider.grantAdmin(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              'bedrock-agentcore:CreateApiKeyCredentialProvider',
              'bedrock-agentcore:GetApiKeyCredentialProvider',
              'bedrock-agentcore:UpdateApiKeyCredentialProvider',
              'bedrock-agentcore:DeleteApiKeyCredentialProvider',
            ]),
          }),
        ]),
      },
    });
  });

  test('auto-generates physical name when not specified', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'TestStack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    new ApiKeyCredentialProvider(stack, 'MyProvider', {
      apiKey: cdk.SecretValue.unsafePlainText('k'),
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::BedrockAgentCore::ApiKeyCredentialProvider', 1);
    template.hasResourceProperties('AWS::BedrockAgentCore::ApiKeyCredentialProvider', {
      Name: Match.stringLikeRegexp('TestStackMyProvider.*'),
    });
  });

  test('fromOAuth2CredentialProviderAttributes exposes vendor and ARN', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = OAuth2CredentialProvider.fromOAuth2CredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/oauth2credentialprovider/existing',
      credentialProviderVendor: 'GithubOauth2',
      clientSecretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:oauth',
    });

    expect(imported.credentialProviderArn).toContain('oauth2credentialprovider/existing');
    expect(imported.credentialProviderVendor).toBe('GithubOauth2');
    const binding = imported.bindForGatewayOAuthTarget(['read:user']);
    expect(binding.secretArn).toContain('secretsmanager');
    expect(binding.scopes).toEqual(['read:user']);
  });

  test('bindForGatewayOAuthTarget throws when secret ARN is missing on import', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const imported = OAuth2CredentialProvider.fromOAuth2CredentialProviderAttributes(stack, 'Imp', {
      credentialProviderArn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:token-vault/default/oauth2credentialprovider/existing',
      credentialProviderVendor: 'GithubOauth2',
    });

    expect(() => imported.bindForGatewayOAuthTarget(['read:user'])).toThrow(/clientSecretArn/);
  });
});
