import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import {
  Domain, DomainIdentifier, IdentityProvider, OmniDashboard, OmniDashboardBody, Space,
} from 'aws-cdk-lib/aws-cloudwatch';

const app = new App();
const stack = new Stack(app, 'OmniDashboardIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-dashboard',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
});

const space = new Space(stack, 'Space', {
  domain: DomainIdentifier.fromDomain(domain),
  spaceName: 'cdk-integ-omni-dashboard',
  removalPolicy: RemovalPolicy.DESTROY,
});

new OmniDashboard(stack, 'FromObject', {
  space,
  omniDashboardName: 'service-health',
  description: 'Service health for OrderProcessor',
  body: OmniDashboardBody.fromObject({
    panels: [
      {
        type: 'markdown',
        title: 'Overview',
        layout: { x: 0, y: 0, w: 60, h: 120 },
        config: { content: 'Service health for OrderProcessor.' },
      },
      {
        type: 'explore',
        title: 'Lambda errors',
        layout: { x: 0, y: 120, w: 60, h: 400 },
        config: {
          queries: [{
            queryId: 'A',
            queryLanguage: 'promql',
            queryString: 'sum(rate(aws_lambda_errors_sum{function_name="OrderProcessor"}[5m]))',
          }],
          visualization: 'line',
        },
      },
    ],
  }),
  tags: { Purpose: 'integ-test' },
});

new OmniDashboard(stack, 'FromString', {
  space,
  omniDashboardName: 'from-string',
  body: OmniDashboardBody.fromString('{"panels":[]}'),
});

new IntegTest(app, 'OmniDashboardInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
