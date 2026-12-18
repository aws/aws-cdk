import { App, CfnOutput, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { Domain, IdentityProvider } from 'aws-cdk-lib/aws-cloudwatch';

const app = new App();
const stack = new Stack(app, 'OmniDomainIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-domain',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
  tags: { Purpose: 'integ-test' },
});

new CfnOutput(stack, 'DomainId', { value: domain.domainId });
new CfnOutput(stack, 'DomainEndpointUrl', { value: domain.domainEndpointUrl! });

new IntegTest(app, 'OmniDomainInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
