import { App, CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { Domain, DomainIdentifier, IdentityProvider, Space } from 'aws-cdk-lib/aws-cloudwatch';
import * as kms from 'aws-cdk-lib/aws-kms';

const app = new App();
const stack = new Stack(app, 'OmniSpaceIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-space',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
});

const key = new kms.Key(stack, 'Key', {
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: Duration.days(7),
});

const space = new Space(stack, 'Space', {
  domain: DomainIdentifier.fromDomain(domain),
  spaceName: 'cdk-integ-omni-space',
  encryptionKey: key,
  removalPolicy: RemovalPolicy.DESTROY,
  tags: { Purpose: 'integ-test' },
});

new CfnOutput(stack, 'SpaceId', { value: space.spaceId });
new CfnOutput(stack, 'SpaceDomainId', { value: space.domainId! });
new CfnOutput(stack, 'DataAccessRoleArn', { value: space.dataAccessRole!.roleArn });

new IntegTest(app, 'OmniSpaceInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
