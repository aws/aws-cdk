import { Construct } from 'constructs';
import { Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';
import { renderOmniPrincipal } from '../lib/private/omni-principal';

const SPACE_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab';
const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';
const GRANT_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d';
const GRANT_ID = '0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d';
const GROUP_ID = 'a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6';

describe('AccessGrant', () => {
  let stack: cdk.Stack;
  let space: cloudwatch.Space;

  beforeEach(() => {
    stack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
    const domain = new cloudwatch.Domain(stack, 'Domain', {
      domainName: 'observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });
    space = new cloudwatch.Space(stack, 'Space', {
      domain: cloudwatch.DomainIdentifier.fromDomain(domain),
      spaceName: 'observability',
    });
  });

  function newGrant(props: Partial<cloudwatch.AccessGrantProps> = {}): cloudwatch.AccessGrant {
    return new cloudwatch.AccessGrant(stack, 'Grant', {
      space,
      principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
      permission: cloudwatch.AccessGrantPermission.READ,
      ...props,
    });
  }

  test('minimal configuration', () => {
    newGrant();

    Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
      Properties: Match.objectEquals({
        DomainId: { 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] },
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: 'Stack-Grant-20FFDACB',
        Principal: { PrincipalType: 'IDC_GROUP', PrincipalId: GROUP_ID },
        Permission: 'READ',
      }),
      DeletionPolicy: Match.absent(),
      UpdateReplacePolicy: Match.absent(),
    });
  });

  test('explicit name', () => {
    newGrant({ accessGrantName: 'sre-viewers' });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
      Name: 'sre-viewers',
    });
  });

  test('generated name has at most 64 characters and only allowed characters', () => {
    const parent = new Construct(new Construct(stack, 'A'.repeat(40)), 'B'.repeat(40));
    const grant = new cloudwatch.AccessGrant(parent, 'Grant.With.Dots', {
      space,
      principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
      permission: cloudwatch.AccessGrantPermission.READ,
    });

    const name = (grant.node.defaultChild as cloudwatch.CfnAccessGrant).name;
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name).toMatch(/^[a-zA-Z0-9_-]+$/);
  });

  test.each([
    ['READ', cloudwatch.AccessGrantPermission.READ],
    ['READ_WRITE_DELETE', cloudwatch.AccessGrantPermission.READ_WRITE_DELETE],
    ['SPACE_ADMIN', cloudwatch.AccessGrantPermission.SPACE_ADMIN],
  ])('permission %s', (expected, permission) => {
    newGrant({ permission });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
      Permission: expected,
      ScopedActions: Match.absent(),
    });
  });

  test('tags', () => {
    newGrant({ tags: { Team: 'sre' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
      Tags: [{ Key: 'Team', Value: 'sre' }],
    });
  });

  test('Tags.of reaches the access grant', () => {
    newGrant();
    cdk.Tags.of(stack).add('Env', 'prod');

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
      Tags: [{ Key: 'Env', Value: 'prod' }],
    });
  });

  test('attributes', () => {
    const grant = newGrant();

    expect(stack.resolve(grant.accessGrantArn)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'Arn'] });
    expect(stack.resolve(grant.accessGrantRef.accessGrantArn)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'Arn'] });
    expect(stack.resolve(grant.accessGrantId)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'GrantId'] });
    expect(stack.resolve(grant.accessGrantAccountId)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'AccountId'] });
    expect(stack.resolve(grant.accessGrantType)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'GrantType'] });
    expect(stack.resolve(grant.accessGrantCreatedBy)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'CreatedBy'] });
    expect(stack.resolve(grant.accessGrantCreatedAt)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'CreatedAt'] });
    expect(stack.resolve(grant.accessGrantUpdatedAt)).toEqual({ 'Fn::GetAtt': ['GrantD7D271C4', 'UpdatedAt'] });
  });

  test('exposes its space, principal and permission', () => {
    const principal = cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID);
    const grant = newGrant({ principal, permission: cloudwatch.AccessGrantPermission.SPACE_ADMIN });

    expect(grant.space).toBe(space);
    expect(grant.principal).toBe(principal);
    expect(grant.permission).toBe(cloudwatch.AccessGrantPermission.SPACE_ADMIN);
  });

  describe('space', () => {
    test('CfnSpace', () => {
      const cfnSpace = new cloudwatch.CfnSpace(stack, 'CfnSpace', {
        domainId: 'd-abc456',
        name: 'other',
        dataAccessRoleArn: 'arn:aws:iam::123456789012:role/DataAccess',
      });
      newGrant({ space: cfnSpace });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: 'd-abc456',
        SpaceId: { 'Fn::GetAtt': ['CfnSpace', 'SpaceId'] },
      });
    });

    test('space referenced with its domain ID', () => {
      newGrant({ space: cloudwatch.Space.fromSpaceAttributes(stack, 'Imported', { spaceArn: SPACE_ARN, domainId: 'd-abc456' }) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: 'd-abc456',
        SpaceId: SPACE_ID,
      });
    });

    test('fails for a space referenced by ARN', () => {
      expect(() => newGrant({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN) }))
        .toThrow(/the domain ID of the space is not known, and an access grant needs it/);
    });

    test.each([
      ['fromDomainId', () => cloudwatch.DomainIdentifier.fromDomainId('d-abc456'), 'd-abc456'],
      ['fromDomain', () => cloudwatch.DomainIdentifier.fromDomain(cloudwatch.Domain.fromDomainArn(stack, 'OtherDomain', 'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-def789')), 'd-def789'],
    ])('domain %s gives the domain ID of a space referenced by ARN', (_name, domain, expected) => {
      newGrant({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN), domain: domain() });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: expected,
        SpaceId: SPACE_ID,
      });
    });

    test('the domain ID of the space wins over domain', () => {
      newGrant({
        space: cloudwatch.Space.fromSpaceAttributes(stack, 'Imported', { spaceArn: SPACE_ARN, domainId: 'd-abc456' }),
        domain: cloudwatch.DomainIdentifier.fromDomainId('d-other1'),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', { DomainId: 'd-abc456' });
    });

    test('fails for a space referenced without a domain ID', () => {
      expect(() => newGrant({ space: cloudwatch.Space.fromSpaceAttributes(stack, 'Imported', { spaceArn: SPACE_ARN }) }))
        .toThrow(/the domain ID of the space is not known/);
    });
  });

  describe('principals', () => {
    test('iamRole with an iam.Role', () => {
      const role = new iam.Role(stack, 'Role', { assumedBy: new iam.AccountRootPrincipal() });
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.iamRole(role) });

      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: {
          Principal: Match.objectEquals({ PrincipalType: 'IAM_ROLE', PrincipalId: { 'Fn::GetAtt': ['Role1ABCC5F0', 'Arn'] } }),
        },
        DependsOn: ['Role1ABCC5F0'],
      });
    });

    test('iamRole with an imported role', () => {
      const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/Operators');
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.iamRole(role) });

      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: {
          Principal: Match.objectEquals({ PrincipalType: 'IAM_ROLE', PrincipalId: 'arn:aws:iam::123456789012:role/Operators' }),
        },
        DependsOn: Match.absent(),
      });
    });

    test('iamUser with an iam.User', () => {
      const user = new iam.User(stack, 'User');
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.iamUser(user) });

      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: {
          Principal: Match.objectEquals({ PrincipalType: 'IAM_USER', PrincipalId: { 'Fn::GetAtt': ['User00B015A1', 'Arn'] } }),
        },
        DependsOn: ['User00B015A1'],
      });
    });

    test('iamUser with an imported user', () => {
      const user = iam.User.fromUserArn(stack, 'User', 'arn:aws:iam::123456789012:user/jane');
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.iamUser(user) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({ PrincipalType: 'IAM_USER', PrincipalId: 'arn:aws:iam::123456789012:user/jane' }),
      });
    });

    test('accountRoot', () => {
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.accountRoot() });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({
          PrincipalType: 'IAM_ROOT',
          PrincipalId: {
            'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::', { Ref: 'AWS::AccountId' }, ':root']],
          },
        }),
      });
    });

    test('identityCenterUser by ID', () => {
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.identityCenterUser({ userId: '11111111-2222-3333-4444-555555555555' }) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({ PrincipalType: 'IDC_USER', PrincipalId: '11111111-2222-3333-4444-555555555555' }),
      });
    });

    test('identityCenterUser by attributes, in insertion order', () => {
      newGrant({
        principal: cloudwatch.AccessGrantPrincipal.identityCenterUser({
          attributes: { 'enterprise.department': 'sre', 'active': 'true' },
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({
          PrincipalType: 'IDC_USER',
          PrincipalAttributes: [
            { Key: 'enterprise.department', Value: 'sre' },
            { Key: 'active', Value: 'true' },
          ],
        }),
      });
    });

    test('identityCenterUser by ID and attributes', () => {
      newGrant({
        principal: cloudwatch.AccessGrantPrincipal.identityCenterUser({
          userId: '11111111-2222-3333-4444-555555555555',
          attributes: { active: 'true' },
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({
          PrincipalType: 'IDC_USER',
          PrincipalId: '11111111-2222-3333-4444-555555555555',
          PrincipalAttributes: [{ Key: 'active', Value: 'true' }],
        }),
      });
    });

    test('identityCenterGroup', () => {
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({ PrincipalType: 'IDC_GROUP', PrincipalId: GROUP_ID }),
      });
    });

    test('accessProfile sends the profile ID', () => {
      const profile = new cloudwatch.CfnAccessProfile(stack, 'Profile', { spaceId: space.spaceId, name: 'alerts' });
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile) });

      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: {
          Principal: Match.objectEquals({
            PrincipalType: 'ACCESS_PROFILE',
            PrincipalId: { 'Fn::Select': [1, { 'Fn::Split': ['|', { Ref: 'Profile' }] }] },
          }),
        },
        DependsOn: Match.absent(),
      });
    });

    test('allAlerts', () => {
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.allAlerts() });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({ PrincipalType: 'ALERT', PrincipalId: 'ALL' }),
      });
    });

    test('of', () => {
      newGrant({ principal: cloudwatch.AccessGrantPrincipal.of('ALERT', 'checkout-errors') });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: Match.objectEquals({ PrincipalType: 'ALERT', PrincipalId: 'checkout-errors' }),
      });
    });

    test('exposes the CloudFormation values', () => {
      const principal = cloudwatch.AccessGrantPrincipal.identityCenterUser({ userId: 'u', attributes: { active: 'true' } });

      expect(principal.principalType).toEqual('IDC_USER');
      expect(principal.principalId).toEqual('u');
      expect(principal.principalAttributes).toEqual({ active: 'true' });
    });
  });

  describe('permissions with scoped actions', () => {
    const DASHBOARD_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:omni-dashboard/abc';

    test('custom renders every scoped action field', () => {
      newGrant({
        permission: cloudwatch.AccessGrantPermission.custom([
          {
            actions: ['cloudwatch:GetRecords'],
            resources: [{
              resourceType: cloudwatch.ScopedResourceType.DATASET,
              dataScope: {
                signalTypes: [cloudwatch.SignalType.LOGS, cloudwatch.SignalType.TRACES],
                rowScopeGroups: [
                  { conditions: [{ field: 'service', values: ['checkout'] }, { field: 'env', values: ['prod', 'gamma'] }] },
                  { conditions: [{ field: 'team', values: ['sre'] }] },
                ],
              },
            }],
          },
          {
            actions: ['cloudwatch:GetOmniDashboard'],
            resources: [{
              resourceType: cloudwatch.ScopedResourceType.OMNI_DASHBOARD,
              resourceArns: [DASHBOARD_ARN],
              tags: { Team: 'sre' },
            }],
          },
          {
            actions: ['cloudwatch:InvokeIntegration'],
            contextConditions: { channelNames: ['oncall-alerts', 'sre'] },
          },
        ]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: 'CUSTOM',
        ScopedActions: Match.exact([
          {
            Actions: ['cloudwatch:GetRecords'],
            Resources: [{
              ResourceType: 'DataSet',
              SignalTypes: ['LOGS', 'TRACES'],
              RowScopeGroups: [
                [
                  { Field: 'service', Operator: 'IN', Values: ['checkout'] },
                  { Field: 'env', Operator: 'IN', Values: ['prod', 'gamma'] },
                ],
                [{ Field: 'team', Operator: 'IN', Values: ['sre'] }],
              ],
            }],
          },
          {
            Actions: ['cloudwatch:GetOmniDashboard'],
            Resources: [{ ResourceType: 'OmniDashboard', ResourceArns: [DASHBOARD_ARN], Tags: { Team: 'sre' } }],
          },
          {
            Actions: ['cloudwatch:InvokeIntegration'],
            ContextConditions: { channelNames: ['oncall-alerts', 'sre'] },
          },
        ]),
      });
    });

    test('custom with an action that has no resources', () => {
      newGrant({ permission: cloudwatch.AccessGrantPermission.custom([{ actions: ['cloudwatch:ListOmniDashboards'] }]) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: 'CUSTOM',
        ScopedActions: Match.exact([{ Actions: ['cloudwatch:ListOmniDashboards'] }]),
      });
    });

    test('custom with no scoped actions renders none', () => {
      newGrant({ permission: cloudwatch.AccessGrantPermission.custom([]) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: 'CUSTOM',
        ScopedActions: Match.absent(),
      });
    });

    test('withActionScopes keeps the built-in level and adds a scoped action', () => {
      const permission = cloudwatch.AccessGrantPermission.READ.withActionScopes([{
        actions: ['cloudwatch:GetOmniDashboard'],
        resources: [{ resourceType: cloudwatch.ScopedResourceType.OMNI_DASHBOARD, tags: { Team: 'sre' } }],
      }]);
      newGrant({ permission });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: 'READ',
        ScopedActions: [{
          Actions: ['cloudwatch:GetOmniDashboard'],
          Resources: [{ ResourceType: 'OmniDashboard', Tags: { Team: 'sre' } }],
        }],
      });
      expect(cloudwatch.AccessGrantPermission.READ.scopedActions).toBeUndefined();
    });

    test('fails to add action scopes to a custom permission', () => {
      const permission = cloudwatch.AccessGrantPermission.custom([{ actions: ['cloudwatch:GetOmniDashboard'] }]);

      expect(() => permission.withActionScopes([{ actions: ['cloudwatch:ListOmniDashboards'] }]))
        .toThrow(/withActionScopes\(\) narrows a built-in level/);
    });

    test('fails to add action scopes to assumeAccessProfile', () => {
      const profile = new cloudwatch.CfnAccessProfile(stack, 'Profile', { spaceId: space.spaceId, name: 'alerts' });

      expect(() => cloudwatch.AccessGrantPermission.assumeAccessProfile(profile).withActionScopes([{ actions: ['cloudwatch:GetAlert'] }]))
        .toThrow(/withActionScopes\(\) narrows a built-in level/);
    });

    test.each(['READ_WRITE_DELETE', 'SPACE_ADMIN'] as const)('withActionScopes keeps the %s level and appends on repeat calls', (level) => {
      const dashboards = [{ resourceType: cloudwatch.ScopedResourceType.OMNI_DASHBOARD, tags: { Team: 'sre' } }];
      const permission = cloudwatch.AccessGrantPermission[level]
        .withActionScopes([{ actions: ['cloudwatch:GetOmniDashboard'], resources: dashboards }])
        .withActionScopes([{ actions: ['cloudwatch:DeleteOmniDashboard'], resources: dashboards }]);
      newGrant({ permission });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: level,
        ScopedActions: [
          { Actions: ['cloudwatch:GetOmniDashboard'], Resources: [{ ResourceType: 'OmniDashboard', Tags: { Team: 'sre' } }] },
          { Actions: ['cloudwatch:DeleteOmniDashboard'], Resources: [{ ResourceType: 'OmniDashboard', Tags: { Team: 'sre' } }] },
        ],
      });
    });

    test('assumeAccessProfile', () => {
      const profile = new cloudwatch.CfnAccessProfile(stack, 'Profile', { spaceId: space.spaceId, name: 'alerts' });
      newGrant({
        principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
        permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(profile),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: { PrincipalType: 'ALERT', PrincipalId: 'ALL' },
        Permission: 'CUSTOM',
        ScopedActions: Match.exact([{
          Actions: ['cloudwatch:AssumeAccessProfile'],
          Resources: [{ ResourceType: 'AccessProfile', ResourceArns: [{ 'Fn::GetAtt': ['Profile', 'Arn'] }] }],
        }]),
      });
    });

    test('resource and signal types without a static member', () => {
      newGrant({
        permission: cloudwatch.AccessGrantPermission.custom([{
          actions: ['cloudwatch:GetRecords'],
          resources: [{
            resourceType: cloudwatch.ScopedResourceType.of('DataSet'),
            dataScope: {
              signalTypes: [cloudwatch.SignalType.of('LOGS')],
              rowScopeGroups: [{ conditions: [{ field: 'service', values: ['checkout'] }] }],
            },
          }],
        }]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        ScopedActions: [{ Actions: ['cloudwatch:GetRecords'], Resources: [{ ResourceType: 'DataSet', SignalTypes: ['LOGS'] }] }],
      });
    });

    test('tokenized resource ARNs pass through', () => {
      const arns = new cdk.CfnParameter(stack, 'Arns', { type: 'CommaDelimitedList' }).valueAsList;
      newGrant({
        permission: cloudwatch.AccessGrantPermission.custom([{
          actions: ['cloudwatch:GetOmniDashboard'],
          resources: [{ resourceType: cloudwatch.ScopedResourceType.OMNI_DASHBOARD, resourceArns: arns }],
        }]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        ScopedActions: [{ Resources: [{ ResourceType: 'OmniDashboard', ResourceArns: { Ref: 'Arns' } }] }],
      });
    });
  });

  describe('Space.addAccessGrant', () => {
    test('creates a grant in the space as a child of the space', () => {
      const grant = space.addAccessGrant('SreView', {
        principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
        permission: cloudwatch.AccessGrantPermission.READ,
        tags: { Team: 'sre' },
      });

      expect(grant.node.scope).toBe(space);
      expect(grant.space).toBe(space);
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', Match.objectEquals({
        DomainId: { 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] },
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: Match.stringLikeRegexp('^Stack-Space-SreView-[0-9A-F]{8}$'),
        Principal: { PrincipalType: 'IDC_GROUP', PrincipalId: GROUP_ID },
        Permission: 'READ',
        Tags: [{ Key: 'Team', Value: 'sre' }],
      }));
    });

    test('on a space referenced with its domain ID', () => {
      const imported = cloudwatch.Space.fromSpaceAttributes(stack, 'Imported', { spaceArn: SPACE_ARN, domainId: 'd-abc456' });
      const grant = imported.addAccessGrant('View', {
        principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
        permission: cloudwatch.AccessGrantPermission.READ,
      });

      expect(grant.node.scope).toBe(imported);
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: 'd-abc456',
        SpaceId: SPACE_ID,
      });
    });

    test('fails on a space referenced by ARN', () => {
      const imported = cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN);

      expect(() => imported.addAccessGrant('View', {
        principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
        permission: cloudwatch.AccessGrantPermission.READ,
      })).toThrow(/the domain ID of the space is not known/);
    });

    test('on a space referenced by ARN, with domain', () => {
      const imported = cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN);
      imported.addAccessGrant('View', {
        domain: cloudwatch.DomainIdentifier.fromDomainId('d-abc456'),
        principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup(GROUP_ID),
        permission: cloudwatch.AccessGrantPermission.READ,
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: 'd-abc456',
        SpaceId: SPACE_ID,
      });
    });
  });

  describe('fromAccessGrantArn', () => {
    test('parses the ID and account', () => {
      const grant = cloudwatch.AccessGrant.fromAccessGrantArn(stack, 'Imported', GRANT_ARN);

      expect(grant.accessGrantArn).toEqual(GRANT_ARN);
      expect(grant.accessGrantRef.accessGrantArn).toEqual(GRANT_ARN);
      expect(grant.accessGrantId).toEqual(GRANT_ID);
      expect(grant.accessGrantAccountId).toEqual('123456789012');
      expect(grant.env).toEqual({ account: '123456789012', region: 'us-east-1' });
    });

    test('tokenized ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'GrantArn').valueAsString;
      const grant = cloudwatch.AccessGrant.fromAccessGrantArn(stack, 'Imported', arn);

      expect(stack.resolve(grant.accessGrantId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'GrantArn' }] }] }] }],
      });
    });

    test.each(['accessGrantType', 'accessGrantCreatedBy', 'accessGrantCreatedAt', 'accessGrantUpdatedAt'] as const)(
      'fails to read %s', (attribute) => {
        const grant = cloudwatch.AccessGrant.fromAccessGrantArn(stack, 'Imported', GRANT_ARN);

        expect(() => grant[attribute]).toThrow(`${attribute} is not known for a referenced access grant`);
      });

    test.each([
      'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab',
      'arn:aws:iam::123456789012:role/access-grant',
      'arn:aws:cloudwatch:us-east-1:123456789012:access-grant',
    ])('fails for %s', (arn) => {
      expect(() => cloudwatch.AccessGrant.fromAccessGrantArn(stack, 'Imported', arn))
        .toThrow(/expected an access grant ARN in the format/);
    });
  });
});

describe('renderOmniPrincipal', () => {
  test('omits empty attributes', () => {
    expect(renderOmniPrincipal('IDC_USER', 'u', {})).toEqual({ principalType: 'IDC_USER', principalId: 'u', principalAttributes: undefined });
  });

  test('renders attributes as key-value pairs', () => {
    expect(renderOmniPrincipal('IDC_USER', undefined, { email: 'jane@example.com', active: 'true' })).toEqual({
      principalType: 'IDC_USER',
      principalId: undefined,
      principalAttributes: [{ key: 'email', value: 'jane@example.com' }, { key: 'active', value: 'true' }],
    });
  });
});
