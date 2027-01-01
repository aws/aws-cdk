import { Match, Template } from '../../assertions';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';

const SPACE_ARN = 'arn:aws:cloudwatch:eu-west-1:234567890123:space/abcd1234-5678-90ab-cdef-1234567890ab';
const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';
const PROFILE_ID = 'cw-ap-123456789012-use1-readers-a1b2c3d4';

describe('AccessProfile', () => {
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

  function newProfile(props: Partial<cloudwatch.AccessProfileProps> = {}): cloudwatch.AccessProfile {
    return new cloudwatch.AccessProfile(stack, 'Profile', {
      space,
      accessProfileName: 'alert readers',
      ...props,
    });
  }

  test('isAccessProfile is true for a profile in the app and a referenced profile', () => {
    const imported = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', { space, accessProfileId: PROFILE_ID });
    const cfnProfile = new cloudwatch.CfnAccessProfile(stack, 'CfnProfile', { spaceId: SPACE_ID, name: 'readers' });

    expect(cloudwatch.AccessProfile.isAccessProfile(newProfile())).toBe(true);
    expect(cloudwatch.AccessProfile.isAccessProfile(imported)).toBe(true);
    expect(cloudwatch.AccessProfile.isAccessProfile(cfnProfile)).toBe(false);
    expect(cloudwatch.AccessProfile.isAccessProfile(space)).toBe(false);
    expect(cloudwatch.AccessProfile.isAccessProfile(undefined)).toBe(false);
    expect(cloudwatch.AccessProfile.isAccessProfile(null)).toBe(false);
    expect(cloudwatch.AccessProfile.isAccessProfile({})).toBe(false);
  });

  test('minimal configuration', () => {
    newProfile();

    Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessProfile', {
      Properties: Match.objectEquals({
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: 'alert readers',
      }),
      DeletionPolicy: Match.absent(),
      UpdateReplacePolicy: Match.absent(),
    });
  });

  test('description and tags', () => {
    newProfile({ description: 'Runs the alerts of the checkout team', tags: { Team: 'checkout' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessProfile', {
      Description: 'Runs the alerts of the checkout team',
      Tags: [{ Key: 'Team', Value: 'checkout' }],
    });
  });

  test('Tags.of reaches the access profile', () => {
    newProfile();
    cdk.Tags.of(stack).add('Owner', 'sre');

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessProfile', {
      Tags: [{ Key: 'Owner', Value: 'sre' }],
    });
  });

  test('CfnSpace', () => {
    const cfnSpace = new cloudwatch.CfnSpace(stack, 'CfnSpace', {
      domainId: 'd-abc456',
      name: 'observability',
      dataAccessRoleArn: 'arn:aws:iam::123456789012:role/DataAccess',
    });
    newProfile({ space: cfnSpace });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessProfile', {
      SpaceId: { 'Fn::GetAtt': ['CfnSpace', 'SpaceId'] },
    });
  });

  test('space referenced by ARN', () => {
    newProfile({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN) });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessProfile', {
      SpaceId: SPACE_ID,
    });
  });

  test('attributes and reference', () => {
    const profile = newProfile();

    expect(stack.resolve(profile.accessProfileArn)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'Arn'] });
    expect(stack.resolve(profile.accessProfileId)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'ProfileId'] });
    expect(stack.resolve(profile.accessProfileType)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'ProfileType'] });
    expect(stack.resolve(profile.accessProfileAssumeStatus)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'AssumeStatus'] });
    expect(stack.resolve(profile.accessProfileCreatedAt)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'CreatedAt'] });
    expect(stack.resolve(profile.accessProfileUpdatedAt)).toEqual({ 'Fn::GetAtt': ['Profile6F32097C', 'UpdatedAt'] });
    expect(profile.space).toBe(space);
    expect(stack.resolve(profile.accessProfileRef)).toEqual({
      spaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
      profileId: { 'Fn::GetAtt': ['Profile6F32097C', 'ProfileId'] },
      accessProfileArn: { 'Fn::GetAtt': ['Profile6F32097C', 'Arn'] },
    });
  });

  describe('addAccessGrant', () => {
    test('creates a grant to the profile in its space, as a child of the profile', () => {
      const profile = newProfile();

      const grant = profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ });

      expect(grant.node.scope).toBe(profile);
      expect(grant.space).toBe(space);
      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: Match.objectEquals({
          DomainId: { 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] },
          SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
          Name: Match.stringLikeRegexp('^Stack-Profile-View-[0-9A-F]{8}$'),
          Principal: { PrincipalType: 'ACCESS_PROFILE', PrincipalId: { 'Fn::GetAtt': ['Profile6F32097C', 'ProfileId'] } },
          Permission: 'READ',
        }),
        DependsOn: Match.absent(),
      });
    });

    test('several grants on one profile do not depend on each other', () => {
      const profile = newProfile();

      profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ });
      profile.addAccessGrant('Edit', { permission: cloudwatch.AccessGrantPermission.READ_WRITE_DELETE });

      const grants = Template.fromStack(stack).findResources('AWS::CloudWatch::AccessGrant');
      expect(Object.keys(grants)).toHaveLength(2);
      for (const grant of Object.values(grants)) {
        expect(grant.DependsOn).toBeUndefined();
      }
    });

    test('synthesizes the same grant as the long form', () => {
      const profile = newProfile();
      profile.addAccessGrant('View', {
        permission: cloudwatch.AccessGrantPermission.READ,
        accessGrantName: 'profile-view',
        tags: { Team: 'checkout' },
      });

      const otherStack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
      const otherDomain = new cloudwatch.Domain(otherStack, 'Domain', {
        domainName: 'observability',
        identityProviders: [cloudwatch.IdentityProvider.IAM],
      });
      const otherSpace = new cloudwatch.Space(otherStack, 'Space', {
        domain: cloudwatch.DomainIdentifier.fromDomain(otherDomain),
        spaceName: 'observability',
      });
      const otherProfile = new cloudwatch.AccessProfile(otherStack, 'Profile', {
        space: otherSpace,
        accessProfileName: 'alert readers',
      });
      new cloudwatch.AccessGrant(otherStack, 'View', {
        space: otherSpace,
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(otherProfile),
        permission: cloudwatch.AccessGrantPermission.READ,
        accessGrantName: 'profile-view',
        tags: { Team: 'checkout' },
      });

      const shortForm = Template.fromStack(stack).findResources('AWS::CloudWatch::AccessGrant');
      const longForm = Template.fromStack(otherStack).findResources('AWS::CloudWatch::AccessGrant');
      expect(Object.values(shortForm)).toEqual(Object.values(longForm));
    });

    test('with action scopes', () => {
      const profile = newProfile();

      profile.addAccessGrant('CheckoutLogs', {
        permission: cloudwatch.AccessGrantPermission.READ.withActionScopes([{
          actions: ['cloudwatch:GetRecords'],
          resources: [{ resourceType: cloudwatch.ScopedResourceType.DATASET }],
        }]),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Permission: 'READ',
        ScopedActions: [{ Actions: ['cloudwatch:GetRecords'], Resources: [{ ResourceType: 'DataSet' }] }],
      });
    });

    test('on a profile in a space referenced by ARN, with domain', () => {
      const profile = newProfile({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN) });

      profile.addAccessGrant('View', {
        permission: cloudwatch.AccessGrantPermission.READ,
        domain: cloudwatch.DomainIdentifier.fromDomainId('d-abc456'),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        DomainId: 'd-abc456',
        SpaceId: SPACE_ID,
      });
    });

    test('fails on a profile in a space referenced by ARN, without domain', () => {
      const profile = newProfile({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN) });

      expect(() => profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ }))
        .toThrow(/the domain ID of the space is not known/);
    });
  });

  describe('fromAccessProfileAttributes', () => {
    test('builds the ARN and reference from the space', () => {
      const importedSpace = cloudwatch.Space.fromSpaceArn(stack, 'ImportedSpace', SPACE_ARN);

      const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space: importedSpace,
        accessProfileId: PROFILE_ID,
      });

      expect(stack.resolve(profile.accessProfileArn)).toEqual({
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:cloudwatch:eu-west-1:234567890123:access-profile/${PROFILE_ID}`]],
      });
      expect(profile.accessProfileId).toEqual(PROFILE_ID);
      expect(profile.space).toBe(importedSpace);
      expect(profile.env).toEqual({ account: '234567890123', region: 'eu-west-1' });
      expect(stack.resolve(profile.accessProfileRef)).toEqual({
        spaceId: SPACE_ID,
        profileId: PROFILE_ID,
        accessProfileArn: stack.resolve(profile.accessProfileArn),
      });
    });

    test('space defined in the app', () => {
      const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space,
        accessProfileId: PROFILE_ID,
      });

      expect(stack.resolve(profile.accessProfileRef.spaceId)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] });
    });

    test('addAccessGrant creates a grant to the referenced profile', () => {
      const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space,
        accessProfileId: PROFILE_ID,
      });

      const grant = profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ });

      expect(grant.node.scope).toBe(profile);
      Template.fromStack(stack).hasResource('AWS::CloudWatch::AccessGrant', {
        Properties: Match.objectEquals({
          DomainId: { 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] },
          SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
          Name: Match.stringLikeRegexp('^Stack-Imported-View-[0-9A-F]{8}$'),
          Principal: { PrincipalType: 'ACCESS_PROFILE', PrincipalId: PROFILE_ID },
          Permission: 'READ',
        }),
      });
    });

    test('can be the principal of an access grant', () => {
      const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space,
        accessProfileId: PROFILE_ID,
      });

      space.addAccessGrant('ProfileView', {
        principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile),
        permission: cloudwatch.AccessGrantPermission.READ,
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::AccessGrant', {
        Principal: { PrincipalType: 'ACCESS_PROFILE', PrincipalId: PROFILE_ID },
      });
    });

    test.each([
      'accessProfileType',
      'accessProfileAssumeStatus',
      'accessProfileCreatedAt',
      'accessProfileUpdatedAt',
    ] as const)('fails to read %s of a referenced access profile', (attribute) => {
      const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(stack, 'Imported', {
        space,
        accessProfileId: PROFILE_ID,
      });

      expect(() => profile[attribute]).toThrow(`${attribute} is not known for a referenced access profile`);
    });
  });
});
