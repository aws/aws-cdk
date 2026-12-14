import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import {
  DomainAccessGrantForOrganization, DomainAccessGrantForOrganizationPrincipal, DomainForOrganization, IdentityProvider,
} from 'aws-cdk-lib/aws-cloudwatch';
import * as iam from 'aws-cdk-lib/aws-iam';

const app = new App();
const stack = new Stack(app, 'OmniDomainForOrganizationIntegStack');

// Deploy this test from the management account of an organization that has trusted access for CloudWatch
// enabled, no organization domain, and no CloudWatch Omni domain in the management account. An organization
// has at most one organization domain, so do not deploy it at the same time as another run of this test.
const orgDomain = new DomainForOrganization(stack, 'OrgDomain', {
  domainName: 'cdk-integ-omni-org-domain',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
  tags: { Purpose: 'integ-test' },
});

const operator = new iam.User(stack, 'Operator');
const admins = new iam.Role(stack, 'Admins', {
  assumedBy: new iam.ArnPrincipal(operator.userArn),
});
orgDomain.addAccessGrant('AdminsGrant', {
  principal: DomainAccessGrantForOrganizationPrincipal.iamRole(admins),
  accessGrantName: 'cdk-integ-admins',
  tags: { Purpose: 'integ-test' },
});

new DomainAccessGrantForOrganization(stack, 'RootGrant', {
  domain: orgDomain,
  principal: DomainAccessGrantForOrganizationPrincipal.accountRoot(),
});

new IntegTest(app, 'OmniDomainForOrganizationInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
