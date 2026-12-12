import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import {
  AccessGrant, AccessGrantPermission, AccessGrantPrincipal, CfnAccessProfile, Domain, DomainIdentifier, IdentityProvider,
  ScopedResourceType, SignalType, Space,
} from 'aws-cdk-lib/aws-cloudwatch';
import * as iam from 'aws-cdk-lib/aws-iam';

const app = new App();
const stack = new Stack(app, 'OmniAccessGrantIntegStack');

// An account has at most one CloudWatch Omni domain across all Regions. Deploy this test into an
// account without a domain, and not at the same time as another CloudWatch Omni integration test.
const domain = new Domain(stack, 'Domain', {
  domainName: 'cdk-integ-omni-access-grant',
  identityProviders: [IdentityProvider.IAM],
  removalPolicy: RemovalPolicy.DESTROY,
});

const space = new Space(stack, 'Space', {
  domain: DomainIdentifier.fromDomain(domain),
  spaceName: 'cdk-integ-omni-access-grant',
  removalPolicy: RemovalPolicy.DESTROY,
});

const editor = new iam.User(stack, 'Editor');

const viewers = new iam.Role(stack, 'Viewers', {
  assumedBy: new iam.ArnPrincipal(editor.userArn),
});
new AccessGrant(stack, 'ViewersRead', {
  space,
  principal: AccessGrantPrincipal.iamRole(viewers),
  permission: AccessGrantPermission.READ,
  tags: { Purpose: 'integ-test' },
});

space.addAccessGrant('EditorReadWriteDelete', {
  principal: AccessGrantPrincipal.iamUser(editor),
  permission: AccessGrantPermission.READ_WRITE_DELETE,
  accessGrantName: 'cdk-integ-editor',
});

const logReaders = new iam.Role(stack, 'LogReaders', {
  assumedBy: new iam.ArnPrincipal(editor.userArn),
});
new AccessGrant(stack, 'LogReadersCustom', {
  space,
  principal: AccessGrantPrincipal.iamRole(logReaders),
  permission: AccessGrantPermission.custom([{
    actions: ['cloudwatch:GetRecords'],
    resources: [{
      resourceType: ScopedResourceType.DATASET,
      dataScope: {
        signalTypes: [SignalType.LOGS],
        rowScopeGroups: [
          { conditions: [{ field: 'service', values: ['checkout'] }, { field: 'env', values: ['prod'] }] },
          { conditions: [{ field: 'team', values: ['payments'] }] },
        ],
      },
    }],
  }, {
    actions: ['cloudwatch:InvokeIntegration'],
    contextConditions: { channelNames: ['oncall-alerts'] },
  }]),
});

// Viewer, except that GetOmniDashboard is limited to dashboards tagged Team=sre
new AccessGrant(stack, 'RootViewSreDashboardsOnly', {
  space,
  principal: AccessGrantPrincipal.accountRoot(),
  permission: AccessGrantPermission.READ.withScopedActions([{
    actions: ['cloudwatch:GetOmniDashboard'],
    resources: [{ resourceType: ScopedResourceType.OMNI_DASHBOARD, tags: { Team: 'sre' } }],
  }]),
});

const profile = new CfnAccessProfile(stack, 'AlertsProfile', {
  spaceId: space.spaceId,
  name: 'cdk-integ-alerts',
});
new AccessGrant(stack, 'AlertsAssumeProfile', {
  space,
  principal: AccessGrantPrincipal.allAlerts(),
  permission: AccessGrantPermission.assumeAccessProfile(profile),
});
new AccessGrant(stack, 'ProfileRead', {
  space,
  principal: AccessGrantPrincipal.accessProfile(profile),
  permission: AccessGrantPermission.READ,
});

new IntegTest(app, 'OmniAccessGrantInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});

app.synth();
