import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import {
  AccessGrant, AccessGrantPermission, AccessGrantPrincipal, AccessProfile, Domain, DomainIdentifier, IdentityProvider,
  ScopedResourceType, Space,
} from 'aws-cdk-lib/aws-cloudwatch';

const app = new App();
const stack = new Stack(app, 'OmniAccessProfileIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-access-profile',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
});

const space = new Space(stack, 'Space', {
  domain: DomainIdentifier.fromDomain(domain),
  spaceName: 'cdk-integ-omni-access-profile',
  removalPolicy: RemovalPolicy.DESTROY,
});

const profile = new AccessProfile(stack, 'AlertsProfile', {
  space,
  accessProfileName: 'cdk integ alerts',
  description: 'Runs the alerts of the integration test.',
  tags: { Purpose: 'integ-test' },
});

profile.addAccessGrant('Read', { permission: AccessGrantPermission.READ });

new AccessProfile(stack, 'MinimalProfile', {
  space,
  accessProfileName: 'cdk integ minimal',
});

profile.addAccessGrant('DatasetRecords', {
  permission: AccessGrantPermission.custom([{
    actions: ['cloudwatch:GetRecords'],
    resources: [{ resourceType: ScopedResourceType.DATASET }],
  }]),
  accessGrantName: 'cdk-integ-profile-records',
});

new AccessGrant(stack, 'AlertsAssumeProfile', {
  space,
  principal: AccessGrantPrincipal.allAlerts(),
  permission: AccessGrantPermission.assumeAccessProfile(profile),
});

new IntegTest(app, 'OmniAccessProfileInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
