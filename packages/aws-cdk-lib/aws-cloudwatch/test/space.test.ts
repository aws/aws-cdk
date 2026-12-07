import { Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';
import { domainIdOfSpace, spaceIdFromRef } from '../lib/private/omni-ids';

const SPACE_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab';
const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';

describe('Space', () => {
  let stack: cdk.Stack;
  let domain: cloudwatch.Domain;

  beforeEach(() => {
    stack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
    domain = new cloudwatch.Domain(stack, 'Domain', {
      domainName: 'observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });
  });

  function newSpace(props: Partial<cloudwatch.SpaceProps> = {}): cloudwatch.Space {
    return new cloudwatch.Space(stack, 'Space', {
      domain: cloudwatch.DomainIdentifier.fromDomain(domain),
      spaceName: 'observability',
      ...props,
    });
  }

  test('minimal configuration', () => {
    newSpace();

    Template.fromStack(stack).hasResource('AWS::CloudWatch::Space', {
      Properties: Match.objectEquals({
        DomainId: { 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] },
        Name: 'observability',
        DataAccessRoleArn: { 'Fn::GetAtt': ['SpaceDataAccessRole0D7F6100', 'Arn'] },
        EncryptionConfiguration: { EncryptionStrategy: 'AWS_OWNED' },
      }),
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });

  test('default data access role', () => {
    const space = newSpace();

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::IAM::Role', 1);
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Version: '2012-10-17',
        Statement: [{
          Effect: 'Allow',
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Action: ['sts:AssumeRole', 'sts:TagSession', 'sts:SetSourceIdentity', 'sts:SetContext'],
          Condition: { StringEquals: { 'aws:SourceAccount': '123456789012' } },
        }],
      },
      ManagedPolicyArns: [{
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::aws:policy/CloudWatchOmniSpaceAccessPolicy']],
      }],
    });
    expect(iam.Role.isRole(space.dataAccessRole)).toBe(true);
  });

  test('default data access role trusts the account of an environment-agnostic stack', () => {
    const agnostic = new cdk.Stack();
    new cloudwatch.Space(agnostic, 'Space', {
      domain: cloudwatch.DomainIdentifier.fromDomainId('d-abc456'),
      spaceName: 'observability',
    });

    Template.fromStack(agnostic).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [Match.objectLike({
          Condition: { StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } } },
        })],
      },
    });
  });

  test('supplied iam.Role is used as is', () => {
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('cloudwatch.amazonaws.com') });

    const space = newSpace({ dataAccessRole: role });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::IAM::Role', 1);
    template.hasResourceProperties('AWS::CloudWatch::Space', {
      DataAccessRoleArn: { 'Fn::GetAtt': ['Role1ABCC5F0', 'Arn'] },
    });
    expect(space.dataAccessRole).toBe(role);
  });

  test('supplied imported role is exposed as an immutable role', () => {
    const imported = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/MyRole');

    const space = newSpace({ dataAccessRole: imported });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      DataAccessRoleArn: 'arn:aws:iam::123456789012:role/MyRole',
    });
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Role', 0);
    expect(space.dataAccessRole!.roleArn).toEqual('arn:aws:iam::123456789012:role/MyRole');
    expect(space.dataAccessRole!.node.path).toEqual('Stack/Space/DataAccessRole');

    space.dataAccessRole!.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 0);
  });

  test('supplied role reference that is not an iam.Role', () => {
    class RoleRef extends cdk.Resource implements iam.IRoleRef, iam.IGrantable {
      public readonly roleRef = { roleArn: 'arn:aws:iam::123456789012:role/MyRole', roleName: 'MyRole' };
      public readonly grantPrincipal = new iam.ArnPrincipal('arn:aws:iam::123456789012:role/MyRole');
    }

    const space = newSpace({ dataAccessRole: new RoleRef(stack, 'RoleRef') });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      DataAccessRoleArn: 'arn:aws:iam::123456789012:role/MyRole',
    });
    expect(iam.Role.isRole(space.dataAccessRole)).toBe(false);
    expect(space.dataAccessRole!.roleArn).toEqual('arn:aws:iam::123456789012:role/MyRole');
  });

  test('agentCore evaluation role is passed through', () => {
    const evaluationRole = iam.Role.fromRoleArn(stack, 'EvaluationRole', 'arn:aws:iam::123456789012:role/EvaluationRole');

    newSpace({ agentCoreEvaluationRole: evaluationRole });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      AgentCoreEvaluationRoleArn: 'arn:aws:iam::123456789012:role/EvaluationRole',
    });
  });

  test('tags', () => {
    newSpace({ tags: { Team: 'observability' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      Tags: [{ Key: 'Team', Value: 'observability' }],
    });
  });

  test('Tags.of reaches the space', () => {
    newSpace();
    cdk.Tags.of(stack).add('Team', 'observability');

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
      Tags: [{ Key: 'Team', Value: 'observability' }],
    });
  });

  test('removal policy', () => {
    newSpace({ removalPolicy: cdk.RemovalPolicy.DESTROY });

    Template.fromStack(stack).hasResource('AWS::CloudWatch::Space', {
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
    });
  });

  test('isSpace', () => {
    const space = newSpace();

    expect(cloudwatch.Space.isSpace(space)).toBe(true);
    expect(cloudwatch.Space.isSpace(cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN))).toBe(false);
    expect(cloudwatch.Space.isSpace(space.node.defaultChild)).toBe(false);
    expect(cloudwatch.Space.isSpace(undefined)).toBe(false);
  });

  test('attributes', () => {
    const space = newSpace();

    expect(stack.resolve(space.spaceArn)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'Arn'] });
    expect(stack.resolve(space.spaceId)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] });
    expect(stack.resolve(space.spaceRef.spaceArn)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'Arn'] });
    expect(stack.resolve(space.domainId)).toEqual({ 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] });
    expect(stack.resolve(space.spaceOwnerAccountId)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'OwnerAccountId'] });
    expect(stack.resolve(space.spaceRegion)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'Region'] });
    expect(stack.resolve(space.spaceStatus)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'Status'] });
    expect(stack.resolve(space.spaceCreatedAt)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'CreatedAt'] });
    expect(stack.resolve(space.spaceUpdatedAt)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'UpdatedAt'] });
    expect(space.encryptionKey).toBeUndefined();
  });

  describe('encryption key', () => {
    const spaceArnPattern = {
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':cloudwatch:us-east-1:123456789012:space/*']],
    };

    test('without a key, renders AWS_OWNED so that removing a key reverts the space', () => {
      newSpace();

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
        EncryptionConfiguration: Match.objectEquals({ EncryptionStrategy: 'AWS_OWNED' }),
      });
    });

    test('renders CUSTOMER_MANAGED with the key ARN', () => {
      const key = new kms.Key(stack, 'Key');

      const space = newSpace({ encryptionKey: key });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
        EncryptionConfiguration: {
          EncryptionStrategy: 'CUSTOMER_MANAGED',
          KmsKeyArn: { 'Fn::GetAtt': ['Key961B73FD', 'Arn'] },
        },
      });
      expect(space.encryptionKey).toBe(key);
    });

    test('adds a key-policy statement for the CloudWatch service principal', () => {
      newSpace({ encryptionKey: new kms.Key(stack, 'Key') });

      Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.arrayWith([{
            Effect: 'Allow',
            Principal: { Service: 'cloudwatch.amazonaws.com' },
            Action: ['kms:Decrypt', 'kms:GenerateDataKey'],
            Resource: '*',
            Condition: {
              StringEquals: { 'aws:SourceAccount': '123456789012' },
              ArnLike: {
                'aws:SourceArn': spaceArnPattern,
                'kms:EncryptionContext:aws:cloudwatch:arn': spaceArnPattern,
              },
            },
          }]),
        },
      });
    });

    test('lets the default data access role use the key through CloudWatch', () => {
      newSpace({ encryptionKey: new kms.Key(stack, 'Key') });

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::IAM::Policy', {
        Roles: [{ Ref: 'SpaceDataAccessRole0D7F6100' }],
        PolicyDocument: {
          Statement: [{
            Effect: 'Allow',
            Action: ['kms:Decrypt', 'kms:GenerateDataKey'],
            Resource: { 'Fn::GetAtt': ['Key961B73FD', 'Arn'] },
            Condition: {
              StringEquals: { 'kms:ViaService': 'cloudwatch.us-east-1.amazonaws.com' },
              ArnLike: { 'kms:EncryptionContext:aws:cloudwatch:arn': spaceArnPattern },
            },
          }],
        },
      });
      template.hasResource('AWS::CloudWatch::Space', {
        DependsOn: Match.arrayWith(['SpaceDataAccessRoleDefaultPolicyA7687E41']),
      });
    });

    test('adds the data access role statement to a supplied mutable role', () => {
      const imported = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/MyRole');

      newSpace({ encryptionKey: new kms.Key(stack, 'Key'), dataAccessRole: imported });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        Roles: ['MyRole'],
        PolicyDocument: {
          Statement: [Match.objectLike({ Action: ['kms:Decrypt', 'kms:GenerateDataKey'] })],
        },
      });
    });

    test('adds no data access role statement for an immutable role', () => {
      const imported = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/MyRole', { mutable: false });

      newSpace({ encryptionKey: new kms.Key(stack, 'Key'), dataAccessRole: imported });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::IAM::Policy', 0);
      template.hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.not(Match.arrayWith([Match.objectLike({ Principal: { AWS: 'arn:aws:iam::123456789012:role/MyRole' } })])),
        },
      });
    });

    test('tags the key', () => {
      newSpace({ encryptionKey: new kms.Key(stack, 'Key') });

      Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
        Tags: [{ Key: 'cw-omni', Value: 'true' }],
      });
    });

    test('adds the statements and the tag to an L1 key', () => {
      const cfnKey = new kms.CfnKey(stack, 'CfnKey', {
        keyPolicy: {
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::123456789012:root' }, Action: 'kms:*', Resource: '*' }],
        },
      });

      newSpace({ encryptionKey: cfnKey });

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::CloudWatch::Space', {
        EncryptionConfiguration: { EncryptionStrategy: 'CUSTOMER_MANAGED', KmsKeyArn: { 'Fn::GetAtt': ['CfnKey', 'Arn'] } },
      });
      template.hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.arrayWith([
            Match.objectLike({ Principal: { AWS: 'arn:aws:iam::123456789012:root' } }),
            Match.objectLike({ Principal: { Service: 'cloudwatch.amazonaws.com' } }),
            Match.objectLike({
              Principal: { AWS: { 'Fn::GetAtt': ['SpaceDataAccessRole0D7F6100', 'Arn'] } },
              Action: ['kms:Decrypt', 'kms:GenerateDataKey'],
              Condition: {
                StringEquals: { 'kms:ViaService': 'cloudwatch.us-east-1.amazonaws.com' },
                ArnLike: { 'kms:EncryptionContext:aws:cloudwatch:arn': spaceArnPattern },
              },
            }),
          ]),
        },
        Tags: [{ Key: 'cw-omni', Value: 'true' }],
      });
      template.hasResourceProperties('AWS::IAM::Policy', {
        Roles: [{ Ref: 'SpaceDataAccessRole0D7F6100' }],
        PolicyDocument: {
          Statement: [Match.objectLike({
            Action: ['kms:Decrypt', 'kms:GenerateDataKey'],
            Resource: { 'Fn::GetAtt': ['CfnKey', 'Arn'] },
          })],
        },
      });
      template.hasResource('AWS::CloudWatch::Space', {
        DependsOn: Match.arrayWith(['SpaceDataAccessRoleDefaultPolicyA7687E41']),
      });
    });

    test('an L1 key in another stack gets no role statement, so the stacks have no cycle', () => {
      const keyStack = new cdk.Stack(stack.node.root as cdk.App, 'KeyStack', { env: { account: '123456789012', region: 'us-east-1' } });
      const cfnKey = new kms.CfnKey(keyStack, 'CfnKey', {
        keyPolicy: {
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::123456789012:root' }, Action: 'kms:*', Resource: '*' }],
        },
      });

      newSpace({ encryptionKey: cfnKey });

      Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: { Statement: [Match.objectLike({ Action: ['kms:Decrypt', 'kms:GenerateDataKey'] })] },
      });
      Template.fromStack(keyStack).hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: [
            Match.objectLike({ Principal: { AWS: 'arn:aws:iam::123456789012:root' } }),
            Match.objectLike({ Principal: { Service: 'cloudwatch.amazonaws.com' } }),
          ],
        },
      });
    });

    test('lets a role reference that is not an iam.Role use an L2 key through the key policy', () => {
      class RoleRef extends cdk.Resource implements iam.IRoleRef, iam.IGrantable {
        public readonly roleRef = { roleArn: 'arn:aws:iam::123456789012:role/MyRole', roleName: 'MyRole' };
        public readonly grantPrincipal = new iam.ArnPrincipal('arn:aws:iam::123456789012:role/MyRole');
      }

      newSpace({ encryptionKey: new kms.Key(stack, 'Key'), dataAccessRole: new RoleRef(stack, 'RoleRef') });

      Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.arrayWith([{
            Effect: 'Allow',
            Principal: { AWS: 'arn:aws:iam::123456789012:role/MyRole' },
            Action: ['kms:Decrypt', 'kms:GenerateDataKey'],
            Resource: '*',
            Condition: {
              StringEquals: { 'kms:ViaService': 'cloudwatch.us-east-1.amazonaws.com' },
              ArnLike: { 'kms:EncryptionContext:aws:cloudwatch:arn': spaceArnPattern },
            },
          }]),
        },
      });
    });

    test('fails for a CfnKey without a key policy', () => {
      const cfnKey = new kms.CfnKey(stack, 'CfnKey', {});

      expect(() => newSpace({ encryptionKey: cfnKey })).toThrow(/encryptionKey is a CfnKey without a keyPolicy/);
    });

    test('fails for a KMS alias', () => {
      const alias = new kms.Alias(stack, 'Alias', { aliasName: 'alias/space', targetKey: new kms.Key(stack, 'Key') });

      expect(() => newSpace({ encryptionKey: alias })).toThrow(/encryptionKey must be a KMS key, not an alias/);
    });

    test('fails for a key referenced by alias ARN', () => {
      const key = kms.Key.fromKeyArn(stack, 'Key', 'arn:aws:kms:us-east-1:123456789012:alias/space');

      expect(() => newSpace({ encryptionKey: key })).toThrow(/encryptionKey must be a KMS key, not an alias/);
    });

    test('changes nothing on an imported key', () => {
      const key = kms.Key.fromKeyArn(stack, 'Key', 'arn:aws:kms:us-east-1:123456789012:key/1234abcd-12ab-34cd-56ef-1234567890ab');

      newSpace({ encryptionKey: key });

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::CloudWatch::Space', {
        EncryptionConfiguration: {
          EncryptionStrategy: 'CUSTOMER_MANAGED',
          KmsKeyArn: 'arn:aws:kms:us-east-1:123456789012:key/1234abcd-12ab-34cd-56ef-1234567890ab',
        },
      });
      template.resourceCountIs('AWS::KMS::Key', 0);
      template.resourceCountIs('AWS::IAM::Policy', 0);
    });
  });

  describe('DomainIdentifier', () => {
    test('fromDomainId', () => {
      expect(cloudwatch.DomainIdentifier.fromDomainId('d-abc456').domainId).toEqual('d-abc456');
    });

    test('fromDomain with a Domain uses its domainId', () => {
      expect(stack.resolve(cloudwatch.DomainIdentifier.fromDomain(domain).domainId))
        .toEqual({ 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] });
    });

    test('fromDomain with a CfnDomain uses attrDomainId', () => {
      const cfnDomain = new cloudwatch.CfnDomain(stack, 'CfnDomain', { name: 'other', identityProviders: ['IAM'] });

      expect(stack.resolve(cloudwatch.DomainIdentifier.fromDomain(cfnDomain).domainId))
        .toEqual({ 'Fn::GetAtt': ['CfnDomain', 'DomainId'] });
    });

    test('fromDomain with a domain imported by ID does not read its ARN', () => {
      const imported = cloudwatch.Domain.fromDomainId(stack, 'Imported', 'd-abc456');

      expect(cloudwatch.DomainIdentifier.fromDomain(imported).domainId).toEqual('d-abc456');
    });

    test('fromDomain with a domain imported by ARN', () => {
      const imported = cloudwatch.Domain.fromDomainArn(stack, 'Imported', 'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-abc456');

      expect(cloudwatch.DomainIdentifier.fromDomain(imported).domainId).toEqual('d-abc456');
    });

    test('fromDomain with a bare reference parses the ARN', () => {
      class DomainRef extends cdk.Resource implements cloudwatch.IDomainRef {
        public readonly domainRef = { domainArn: 'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-abc456' };
      }
      const ref = new DomainRef(stack, 'Ref');

      expect(cloudwatch.DomainIdentifier.fromDomain(ref).domainId).toEqual('d-abc456');
    });

    test('fromDomainForOrganization with a CfnDomainForOrganization uses attrDomainId', () => {
      const orgDomain = new cloudwatch.CfnDomainForOrganization(stack, 'OrgDomain', {
        name: 'org',
        identityProviders: ['IAM'],
        domainAccessRoleArn: 'arn:aws:iam::123456789012:role/DomainAccessRole',
      });

      expect(stack.resolve(cloudwatch.DomainIdentifier.fromDomainForOrganization(orgDomain).domainId))
        .toEqual({ 'Fn::GetAtt': ['OrgDomain', 'DomainId'] });
    });

    test('fromDomainForOrganization with a bare reference parses the ARN', () => {
      class OrgDomainRef extends cdk.Resource implements cloudwatch.IDomainForOrganizationRef {
        public readonly domainForOrganizationRef = {
          domainForOrganizationArn: 'arn:aws:cloudwatch:us-east-1:123456789012:organization-domain/d-abc456',
        };
      }
      const ref = new OrgDomainRef(stack, 'Ref');

      expect(cloudwatch.DomainIdentifier.fromDomainForOrganization(ref).domainId).toEqual('d-abc456');
    });

    test('a space under an organization domain renders its ID', () => {
      const orgDomain = new cloudwatch.CfnDomainForOrganization(stack, 'OrgDomain', {
        name: 'org',
        identityProviders: ['IAM'],
        domainAccessRoleArn: 'arn:aws:iam::123456789012:role/DomainAccessRole',
      });

      newSpace({ domain: cloudwatch.DomainIdentifier.fromDomainForOrganization(orgDomain) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Space', {
        DomainId: { 'Fn::GetAtt': ['OrgDomain', 'DomainId'] },
      });
    });
  });

  describe('imports', () => {
    test('fromSpaceArn', () => {
      const space = cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN);

      expect(space.spaceArn).toEqual(SPACE_ARN);
      expect(space.spaceId).toEqual(SPACE_ID);
      expect(space.spaceRef.spaceArn).toEqual(SPACE_ARN);
      expect(space.domainId).toBeUndefined();
      expect(space.encryptionKey).toBeUndefined();
      expect(space.dataAccessRole).toBeUndefined();
      expect(space.env).toEqual({ account: '123456789012', region: 'us-east-1' });
      expect(space.spaceOwnerAccountId).toEqual('123456789012');
      expect(space.spaceRegion).toEqual('us-east-1');
    });

    test.each(['spaceStatus', 'spaceCreatedAt', 'spaceUpdatedAt'] as const)('fails to read %s on an import', (attribute) => {
      const space = cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN);

      expect(() => space[attribute]).toThrow(`${attribute} is not known for a referenced space`);
    });

    test('fromSpaceAttributes', () => {
      const key = kms.Key.fromKeyArn(stack, 'Key', 'arn:aws:kms:us-east-1:123456789012:key/1234abcd-12ab-34cd-56ef-1234567890ab');

      const space = cloudwatch.Space.fromSpaceAttributes(stack, 'Imported', {
        spaceArn: SPACE_ARN,
        domainId: 'd-abc456',
        encryptionKey: key,
      });

      expect(space.spaceId).toEqual(SPACE_ID);
      expect(space.domainId).toEqual('d-abc456');
      expect(space.encryptionKey).toBe(key);
    });

    test('fromSpaceArn with a token ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'SpaceArn').valueAsString;

      const space = cloudwatch.Space.fromSpaceArn(stack, 'Imported', arn);

      expect(stack.resolve(space.spaceId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'SpaceArn' }] }] }] }],
      });
    });

    test.each([
      'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-abc456',
      'arn:aws:logs:us-east-1:123456789012:space/abcd',
      'arn:aws:cloudwatch:us-east-1:123456789012:space',
    ])('fails for a malformed space ARN %s', (arn) => {
      expect(() => cloudwatch.Space.fromSpaceArn(stack, 'Imported', arn)).toThrow(/expected a space ARN/);
    });
  });

  describe('space and domain IDs from references', () => {
    test('from a Space', () => {
      const space = newSpace();

      expect(stack.resolve(spaceIdFromRef(space))).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] });
      expect(stack.resolve(domainIdOfSpace(space))).toEqual({ 'Fn::GetAtt': ['Domain66AC69E0', 'DomainId'] });
    });

    test('from a CfnSpace', () => {
      const cfnSpace = new cloudwatch.CfnSpace(stack, 'CfnSpace', {
        domainId: 'd-abc456',
        name: 'observability',
        dataAccessRoleArn: 'arn:aws:iam::123456789012:role/MyRole',
      });

      expect(stack.resolve(spaceIdFromRef(cfnSpace))).toEqual({ 'Fn::GetAtt': ['CfnSpace', 'SpaceId'] });
      expect(domainIdOfSpace(cfnSpace)).toEqual('d-abc456');
    });

    test('from imports', () => {
      const byArn = cloudwatch.Space.fromSpaceArn(stack, 'ByArn', SPACE_ARN);
      const withDomain = cloudwatch.Space.fromSpaceAttributes(stack, 'WithDomain', { spaceArn: SPACE_ARN, domainId: 'd-abc456' });

      expect(spaceIdFromRef(byArn)).toEqual(SPACE_ID);
      expect(domainIdOfSpace(byArn)).toBeUndefined();
      expect(domainIdOfSpace(withDomain)).toEqual('d-abc456');
    });

    test('from a bare reference', () => {
      class SpaceRef extends cdk.Resource implements cloudwatch.ISpaceRef {
        public readonly spaceRef = { spaceArn: SPACE_ARN };
      }
      const ref = new SpaceRef(stack, 'Ref');

      expect(spaceIdFromRef(ref)).toEqual(SPACE_ID);
      expect(domainIdOfSpace(ref)).toBeUndefined();
    });
  });
});
