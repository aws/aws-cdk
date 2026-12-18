import { Construct } from 'constructs';
import { Annotations, Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as sso from '../../aws-sso';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';

const DOMAIN_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:organization-domain/d-abc456';
const GRANT_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:organization-access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d';

describe('DomainForOrganization', () => {
  let stack: cdk.Stack;

  beforeEach(() => {
    stack = new cdk.Stack();
  });

  test('minimal configuration creates the default domain access role', () => {
    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });

    const template = Template.fromStack(stack);
    expect(iam.Role.isRole(domain.domainAccessRole)).toBe(true);
    expect(stack.resolve(domain.domainAccessRole!.roleArn)).toEqual({ 'Fn::GetAtt': ['OrgDomainDomainAccessRole1FF0A5A8', 'Arn'] });
    template.hasResource('AWS::CloudWatch::DomainForOrganization', {
      Properties: Match.objectEquals({
        Name: 'org-observability',
        IdentityProviders: ['IAM'],
        DomainAccessRoleArn: { 'Fn::GetAtt': ['OrgDomainDomainAccessRole1FF0A5A8', 'Arn'] },
      }),
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Effect: 'Allow',
          Action: ['sts:AssumeRole', 'sts:TagSession', 'sts:SetContext'],
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:*:', { Ref: 'AWS::AccountId' }, ':organization-domain/*',
                ]],
              },
            },
          },
        }],
      },
      ManagedPolicyArns: [{
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::aws:policy/CloudWatchOmniDomainAccessPolicy']],
      }],
    });
    template.hasResource('AWS::IAM::Role', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });

  describe('Identity Center configuration', () => {
    const instance = cloudwatch.IdentityCenterInstance.fromInstanceArn('arn:aws:sso:::instance/ssoins-1a2b3c4d5e6f7a8b');

    function createDomain(identityProviders: cloudwatch.IdentityProvider[], identityCenterInstance?: cloudwatch.IdentityCenterInstance, id = 'OrgDomain') {
      return new cloudwatch.DomainForOrganization(stack, id, { domainName: 'org-observability', identityProviders, identityCenterInstance });
    }

    test('IDC with an instance adds no warning', () => {
      createDomain([cloudwatch.IdentityProvider.IDC], instance);

      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('identityCenterInstance'));
    });

    test('IAM without an instance adds no warning', () => {
      createDomain([cloudwatch.IdentityProvider.IAM]);

      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('identityCenterInstance'));
    });

    test('fails for IDC without an instance', () => {
      expect(() => createDomain([cloudwatch.IdentityProvider.IDC, cloudwatch.IdentityProvider.IAM])).toThrow(
        'identityCenterInstance is required when identityProviders includes IdentityProvider.IDC, got identityProviders ["IDC","IAM"] and no identityCenterInstance; set identityCenterInstance or remove IdentityProvider.IDC',
      );
    });

    test('fails for IdentityProvider.of("IDC") without an instance', () => {
      expect(() => createDomain([cloudwatch.IdentityProvider.of('IDC')])).toThrow(/identityCenterInstance is required/);
    });

    test('IdentityProvider.of("IDC") with an instance adds no warning', () => {
      createDomain([cloudwatch.IdentityProvider.of('IDC')], instance);

      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('identityCenterInstance'));
    });

    test('an instance without IDC adds a warning and is still rendered', () => {
      createDomain([cloudwatch.IdentityProvider.IAM], instance);

      Annotations.fromStack(stack).hasWarning('/Default/OrgDomain', Match.stringLikeRegexp(
        'identityCenterInstance is not used for sign-in unless identityProviders includes IdentityProvider.IDC, got identityProviders \\["IAM"\\].*\\[ack: aws-cdk-lib/aws-cloudwatch:identityCenterInstanceWithoutIdc\\]',
      ));
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainForOrganization', {
        IdentityProviders: ['IAM'],
        IdentityProviderConfiguration: {
          IdentityCenterConfiguration: { IdentityCenterInstanceArn: 'arn:aws:sso:::instance/ssoins-1a2b3c4d5e6f7a8b' },
        },
      });
    });

    test('a provider given as a token skips the warning', () => {
      const provider = new cdk.CfnParameter(stack, 'Provider').valueAsString;

      createDomain([cloudwatch.IdentityProvider.of(provider)]);
      createDomain([cloudwatch.IdentityProvider.of(provider)], instance, 'WithInstance');
      createDomain([cloudwatch.IdentityProvider.IAM, cloudwatch.IdentityProvider.of(provider)], instance, 'MixedWithInstance');

      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('identityCenterInstance'));
    });

    test('fails for a literal IDC without an instance next to a token provider', () => {
      const provider = new cdk.CfnParameter(stack, 'Provider').valueAsString;

      expect(() => createDomain([cloudwatch.IdentityProvider.IDC, cloudwatch.IdentityProvider.of(provider)])).toThrow(
        /identityCenterInstance is required when identityProviders includes IdentityProvider.IDC/,
      );
    });
  });

  test('the default domain access role gets the removal policy of the domain', () => {
    new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    Template.fromStack(stack).hasResource('AWS::IAM::Role', {
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
    });
  });

  test('Identity Center instance, tags and removal policy', () => {
    const instance = new sso.CfnInstance(stack, 'Instance', { name: 'omni' });

    new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IDC, cloudwatch.IdentityProvider.IAM],
      identityCenterInstance: cloudwatch.IdentityCenterInstance.fromInstance(instance),
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      tags: { Team: 'platform' },
    });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::DomainForOrganization', {
      Properties: {
        IdentityProviders: ['IDC', 'IAM'],
        IdentityProviderConfiguration: {
          IdentityCenterConfiguration: { IdentityCenterInstanceArn: { Ref: 'Instance' } },
        },
        Tags: [{ Key: 'Team', Value: 'platform' }],
      },
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
    });
  });

  test('a supplied domain access role replaces the default role', () => {
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/OmniDomainAccess');

    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
      domainAccessRole: role,
    });
    domain.domainAccessRole!.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::DomainForOrganization', {
      DomainAccessRoleArn: 'arn:aws:iam::123456789012:role/OmniDomainAccess',
    });
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.resourceCountIs('AWS::IAM::Policy', 0);
    expect(domain.domainAccessRole!.roleArn).toEqual('arn:aws:iam::123456789012:role/OmniDomainAccess');
  });

  test('a supplied role of the app is exposed as is', () => {
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('cloudwatch.amazonaws.com') });

    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
      domainAccessRole: role,
    });

    expect(domain.domainAccessRole === role).toBe(true);
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainForOrganization', {
      DomainAccessRoleArn: { 'Fn::GetAtt': [stack.getLogicalId(role.node.defaultChild as cdk.CfnElement), 'Arn'] },
    });
  });

  test('a supplied role of the app keeps its own removal policy', () => {
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('cloudwatch.amazonaws.com') });

    new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
      domainAccessRole: role,
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::IAM::Role', 1);
    template.hasResource('AWS::IAM::Role', {
      DeletionPolicy: Match.absent(),
      UpdateReplacePolicy: Match.absent(),
    });
  });

  test('a supplied L1 role is exposed as an immutable role reference', () => {
    const cfnRole = new iam.CfnRole(stack, 'CfnRole', {
      assumeRolePolicyDocument: new iam.PolicyDocument({
        statements: [new iam.PolicyStatement({ actions: ['sts:AssumeRole'], principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')] })],
      }),
    });

    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
      domainAccessRole: cfnRole,
    });
    domain.domainAccessRole!.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::DomainForOrganization', {
      DomainAccessRoleArn: { 'Fn::GetAtt': ['CfnRole', 'Arn'] },
    });
    template.resourceCountIs('AWS::IAM::Policy', 0);
    expect(stack.resolve(domain.domainAccessRole!.roleArn)).toEqual({ 'Fn::GetAtt': ['CfnRole', 'Arn'] });
  });

  test('exposes its attributes', () => {
    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });

    expect(stack.resolve(domain.domainForOrganizationId)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'DomainId'] });
    expect(stack.resolve(domain.domainForOrganizationArn)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'Arn'] });
    expect(stack.resolve(domain.domainForOrganizationRef.domainForOrganizationArn)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'Arn'] });
    expect(stack.resolve(domain.domainForOrganizationEndpointUrl)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'DomainEndpointUrl'] });
    expect(stack.resolve(domain.domainForOrganizationCustomEndpointUrls)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'CustomEndpointUrls'] });
    expect(stack.resolve(domain.domainForOrganizationOrganizationId)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'OrganizationId'] });
    expect(stack.resolve(domain.domainForOrganizationOwnerAccountId)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'OwnerAccountId'] });
    expect(stack.resolve(domain.domainForOrganizationRegion)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'Region'] });
    expect(stack.resolve(domain.domainForOrganizationIdentityCenterApplicationArn)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'IdentityCenterApplicationArn'] });
    expect(stack.resolve(domain.domainForOrganizationStatus)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'Status'] });
    expect(stack.resolve(domain.domainForOrganizationCreatedAt)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'CreatedAt'] });
    expect(stack.resolve(domain.domainForOrganizationUpdatedAt)).toEqual({ 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'UpdatedAt'] });
  });

  test('a space can belong to an organization domain of the app', () => {
    const domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });

    new cloudwatch.Space(stack, 'Space', {
      domain: cloudwatch.DomainIdentifier.fromDomainForOrganization(domain),
      spaceName: 'payments',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      DomainId: { 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'DomainId'] },
    });
  });

  describe('fromDomainForOrganizationArn', () => {
    test('parses the ID, account and Region from the ARN', () => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationArn(stack, 'Imported', DOMAIN_ARN);

      expect(domain.domainForOrganizationId).toEqual('d-abc456');
      expect(domain.domainForOrganizationArn).toEqual(DOMAIN_ARN);
      expect(domain.domainForOrganizationRef.domainForOrganizationArn).toEqual(DOMAIN_ARN);
      expect(domain.domainForOrganizationOwnerAccountId).toEqual('123456789012');
      expect(domain.domainForOrganizationRegion).toEqual('us-east-1');
      expect(domain.domainForOrganizationEndpointUrl).toBeUndefined();
      expect(domain.domainAccessRole).toBeUndefined();
      expect(domain.env).toEqual({ account: '123456789012', region: 'us-east-1' });
    });

    test('accepts a token ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'Arn').valueAsString;

      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationArn(stack, 'Imported', arn);

      expect(stack.resolve(domain.domainForOrganizationId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'Arn' }] }] }] }],
      });
    });

    test.each([
      'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-abc456',
      'arn:aws:logs:us-east-1:123456789012:organization-domain/d-abc456',
      'arn:aws:cloudwatch:us-east-1:123456789012:organization-domain/',
    ])('fails for %s', (arn) => {
      expect(() => cloudwatch.DomainForOrganization.fromDomainForOrganizationArn(stack, 'Imported', arn))
        .toThrow(/expected an organization domain ARN in the format/);
    });

    test.each([
      'domainForOrganizationCustomEndpointUrls',
      'domainForOrganizationOrganizationId',
      'domainForOrganizationIdentityCenterApplicationArn',
      'domainForOrganizationStatus',
      'domainForOrganizationCreatedAt',
      'domainForOrganizationUpdatedAt',
    ])('fails to read %s', (attribute) => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationArn(stack, 'Imported', DOMAIN_ARN);

      expect(() => (domain as any)[attribute])
        .toThrow(`${attribute} is not known for a referenced organization domain`);
    });
  });

  describe('fromDomainForOrganizationId', () => {
    test('knows only the ID', () => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(stack, 'Imported', 'd-abc456');

      expect(domain.domainForOrganizationId).toEqual('d-abc456');
      expect(domain.domainForOrganizationEndpointUrl).toBeUndefined();
    });

    test('fails to read the ARN', () => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(stack, 'Imported', 'd-abc456');

      expect(() => domain.domainForOrganizationArn).toThrow(/the ARN of organization domain "d-abc456" is not known/);
      expect(() => domain.domainForOrganizationRef).toThrow(/the ARN of organization domain "d-abc456" is not known/);
    });

    test.each([
      'domainForOrganizationOwnerAccountId',
      'domainForOrganizationRegion',
    ])('fails to read %s', (attribute) => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(stack, 'Imported', 'd-abc456');

      expect(() => (domain as any)[attribute])
        .toThrow(`${attribute} is not known for an organization domain referenced by ID; reference it with DomainForOrganization.fromDomainForOrganizationArn() instead`);
    });

    test('a space in a member account can name the domain', () => {
      const domain = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(stack, 'Imported', 'd-abc456');

      new cloudwatch.Space(stack, 'Space', {
        domain: cloudwatch.DomainIdentifier.fromDomainForOrganization(domain),
        spaceName: 'payments',
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
        DomainId: 'd-abc456',
      });
    });
  });
});

describe('DomainAccessGrantForOrganization', () => {
  let stack: cdk.Stack;
  let domain: cloudwatch.DomainForOrganization;

  beforeEach(() => {
    stack = new cdk.Stack(new cdk.App(), 'Stack');
    domain = new cloudwatch.DomainForOrganization(stack, 'OrgDomain', {
      domainName: 'org-observability',
      identityProviders: [cloudwatch.IdentityProvider.IDC],
      identityCenterInstance: cloudwatch.IdentityCenterInstance.fromInstanceArn('arn:aws:sso:::instance/ssoins-1a2b3c4d5e6f7a8b'),
    });
  });

  test('addAccessGrant gives an Identity Center group ADMIN', () => {
    domain.addAccessGrant('PlatformAdmins', {
      accessGrantName: 'platform-admins',
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterGroup('a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6'),
    });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Properties: Match.objectEquals({
        DomainId: { 'Fn::GetAtt': ['OrgDomain9C1CDD7A', 'DomainId'] },
        Name: 'platform-admins',
        Permission: 'ADMIN',
        Principal: { PrincipalType: 'IDC_GROUP', PrincipalId: 'a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6' },
      }),
      DeletionPolicy: Match.absent(),
    });
  });

  test('generates a name from the construct path', () => {
    new cloudwatch.DomainAccessGrantForOrganization(stack, 'Admins', {
      domain,
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Name: Match.stringLikeRegexp('^Stack-Admins-[0-9A-F]{8}$'),
    });
  });

  test('a generated name from a deep construct path is at most 64 characters', () => {
    const parent = new Construct(new Construct(stack, 'VeryLongParentConstructNameNumberOne'), 'VeryLongParentConstructNameNumberTwo');
    new cloudwatch.DomainAccessGrantForOrganization(parent, 'AdminsWithAVeryLongConstructId', {
      domain,
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    const grants = Template.fromStack(stack).findResources('AWS::CloudWatch::DomainAccessGrantForOrganization');
    expect(Object.values(grants)[0].Properties.Name).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  test('an IAM role principal sends the role ARN and the grant depends on the role', () => {
    const role = new iam.Role(stack, 'Admins', { assumedBy: new iam.AccountRootPrincipal() });

    domain.addAccessGrant('RoleAdmins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.iamRole(role),
    });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Properties: {
        Principal: { PrincipalType: 'IAM_ROLE', PrincipalId: { 'Fn::GetAtt': ['Admins8B360DEA', 'Arn'] } },
      },
      DependsOn: ['Admins8B360DEA'],
    });
  });

  test('an IAM user principal sends the user ARN and the grant depends on the user', () => {
    const user = new iam.User(stack, 'Jane');

    domain.addAccessGrant('UserAdmins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.iamUser(user),
    });

    const userLogicalId = stack.getLogicalId(user.node.defaultChild as cdk.CfnElement);
    Template.fromStack(stack).hasResource('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Properties: {
        Principal: { PrincipalType: 'IAM_USER', PrincipalId: { 'Fn::GetAtt': [userLogicalId, 'Arn'] } },
      },
      DependsOn: [userLogicalId],
    });
  });

  test.each([
    ['imported iamUser', 'IAM_USER', (s: cdk.Stack) => cloudwatch.DomainAccessGrantForOrganizationPrincipal.iamUser(
      iam.User.fromUserArn(s, 'User', 'arn:aws:iam::123456789012:user/jane')), 'arn:aws:iam::123456789012:user/jane'],
    ['of', 'IAM_ROLE', () => cloudwatch.DomainAccessGrantForOrganizationPrincipal.of('IAM_ROLE', 'arn:aws:iam::123456789012:role/Admin'),
      'arn:aws:iam::123456789012:role/Admin'],
  ])('%s principal', (_name, principalType, principal, principalId) => {
    domain.addAccessGrant('Grant', { principal: principal(stack) });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Principal: Match.objectEquals({ PrincipalType: principalType, PrincipalId: principalId }),
    });
  });

  test('account root principal sends the root ARN of the stack account', () => {
    domain.addAccessGrant('Root', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Principal: {
        PrincipalType: 'IAM_ROOT',
        PrincipalId: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::', { Ref: 'AWS::AccountId' }, ':root']] },
      },
    });
  });

  test('an Identity Center user by attributes renders them in order', () => {
    domain.addAccessGrant('Platform', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterUser({
        attributes: { 'enterprise.department': 'platform', 'active': 'true' },
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Principal: Match.objectEquals({
        PrincipalType: 'IDC_USER',
        PrincipalAttributes: [
          { Key: 'enterprise.department', Value: 'platform' },
          { Key: 'active', Value: 'true' },
        ],
      }),
    });
  });

  test('an Identity Center user by ID', () => {
    domain.addAccessGrant('Jane', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterUser({ userId: '90676e4a-0a1b-2c3d-4e5f-6a7b8c9d0e1f' }),
      tags: { Team: 'platform' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Principal: Match.objectEquals({ PrincipalType: 'IDC_USER', PrincipalId: '90676e4a-0a1b-2c3d-4e5f-6a7b8c9d0e1f' }),
      Tags: [{ Key: 'Team', Value: 'platform' }],
    });
  });

  test('an Identity Center user by ID and attributes', () => {
    domain.addAccessGrant('Jane', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterUser({
        userId: '90676e4a-0a1b-2c3d-4e5f-6a7b8c9d0e1f',
        attributes: { active: 'true' },
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Principal: Match.objectEquals({
        PrincipalType: 'IDC_USER',
        PrincipalId: '90676e4a-0a1b-2c3d-4e5f-6a7b8c9d0e1f',
        PrincipalAttributes: [{ Key: 'active', Value: 'true' }],
      }),
    });
  });

  test('exposes the principal it was created with', () => {
    const principal = cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterUser({
      attributes: { email: 'jane@example.com' },
    });

    const grant = domain.addAccessGrant('Jane', { principal });

    expect(grant.principal).toBe(principal);
    expect(grant.domain).toBe(domain);
    expect(principal.principalType).toEqual('IDC_USER');
    expect(principal.principalId).toBeUndefined();
    expect(principal.principalAttributes).toEqual({ email: 'jane@example.com' });
  });

  test('addAccessGrant defines the grant as a child of the domain', () => {
    const grant = domain.addAccessGrant('Admins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    expect(grant.node.scope).toBe(domain);
  });

  test('tags added with Tags.of() reach the domain and the grant', () => {
    domain.addAccessGrant('Admins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    cdk.Tags.of(stack).add('CostCenter', '1234');

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::DomainForOrganization', {
      Tags: [{ Key: 'CostCenter', Value: '1234' }],
    });
    template.hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      Tags: [{ Key: 'CostCenter', Value: '1234' }],
    });
  });

  test('grants on a domain referenced by ARN use the ID from the ARN', () => {
    const imported = cloudwatch.DomainForOrganization.fromDomainForOrganizationArn(stack, 'Imported', DOMAIN_ARN);

    imported.addAccessGrant('Admins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      DomainId: 'd-abc456',
    });
  });

  test('grants on a domain referenced by ID use the ID', () => {
    const imported = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(stack, 'Imported', 'd-xyz789');

    imported.addAccessGrant('Admins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterGroup('a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6'),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      DomainId: 'd-xyz789',
    });
  });

  test('grants on a CfnDomainForOrganization use its DomainId attribute', () => {
    const cfnDomain = new cloudwatch.CfnDomainForOrganization(stack, 'CfnOrgDomain', {
      name: 'org',
      identityProviders: ['IAM'],
      domainAccessRoleArn: 'arn:aws:iam::123456789012:role/OmniDomainAccess',
    });

    new cloudwatch.DomainAccessGrantForOrganization(stack, 'Admins', {
      domain: cfnDomain,
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::DomainAccessGrantForOrganization', {
      DomainId: { 'Fn::GetAtt': ['CfnOrgDomain', 'DomainId'] },
    });
  });

  test('exposes its attributes', () => {
    const grant = domain.addAccessGrant('Admins', {
      principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.accountRoot(),
    });
    const logicalId = stack.getLogicalId(grant.node.defaultChild as cdk.CfnElement);

    expect(stack.resolve(grant.domainAccessGrantForOrganizationArn)).toEqual({ 'Fn::GetAtt': [logicalId, 'Arn'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationRef.domainAccessGrantForOrganizationArn)).toEqual({ 'Fn::GetAtt': [logicalId, 'Arn'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationId)).toEqual({ 'Fn::GetAtt': [logicalId, 'GrantId'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationType)).toEqual({ 'Fn::GetAtt': [logicalId, 'GrantType'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationCreatedBy)).toEqual({ 'Fn::GetAtt': [logicalId, 'CreatedBy'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationCreatedAt)).toEqual({ 'Fn::GetAtt': [logicalId, 'CreatedAt'] });
    expect(stack.resolve(grant.domainAccessGrantForOrganizationUpdatedAt)).toEqual({ 'Fn::GetAtt': [logicalId, 'UpdatedAt'] });
  });

  describe('fromDomainAccessGrantForOrganizationArn', () => {
    test('parses the ID from the ARN', () => {
      const grant = cloudwatch.DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn(stack, 'Imported', GRANT_ARN);

      expect(grant.domainAccessGrantForOrganizationArn).toEqual(GRANT_ARN);
      expect(grant.domainAccessGrantForOrganizationId).toEqual('0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d');
      expect(grant.domainAccessGrantForOrganizationRef.domainAccessGrantForOrganizationArn).toEqual(GRANT_ARN);
      expect(grant.env).toEqual({ account: '123456789012', region: 'us-east-1' });
    });

    test('accepts a token ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'Arn').valueAsString;

      const grant = cloudwatch.DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn(stack, 'Imported', arn);

      expect(stack.resolve(grant.domainAccessGrantForOrganizationId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'Arn' }] }] }] }],
      });
    });

    test.each([
      'arn:aws:cloudwatch:us-east-1:123456789012:access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d',
      'arn:aws:logs:us-east-1:123456789012:organization-access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d',
      'arn:aws:cloudwatch:us-east-1:123456789012:organization-access-grant/',
    ])('fails for %s', (arn) => {
      expect(() => cloudwatch.DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn(stack, 'Imported', arn))
        .toThrow(/expected an organization access grant ARN in the format/);
    });

    test.each([
      'domainAccessGrantForOrganizationType',
      'domainAccessGrantForOrganizationCreatedBy',
      'domainAccessGrantForOrganizationCreatedAt',
      'domainAccessGrantForOrganizationUpdatedAt',
    ])('fails to read %s', (attribute) => {
      const grant = cloudwatch.DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn(stack, 'Imported', GRANT_ARN);

      expect(() => (grant as any)[attribute])
        .toThrow(`${attribute} is not known for a referenced organization access grant`);
    });
  });
});
