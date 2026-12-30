import { App, CfnResource, Duration, Fn, Lazy, RemovalPolicy, Size, Stack } from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { FileSystem, ImportDataRuleTrigger, IpAddressType, MountTarget } from '../lib';

describe('FileSystem', () => {
  test('creates with minimal props', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::FileSystem', {
      Bucket: { 'Fn::GetAtt': ['Bucket83908E77', 'Arn'] },
      AcceptBucketWarning: true,
    });
  });

  test('creates mount targets in selected subnets', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::S3Files::MountTarget', 2);
  });

  test('creates a security group without an implicit ingress rule', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    // The security group is created, but no VPC-wide ingress rule is added
    // (consumers open access explicitly via connections.allowDefaultPortFrom).
    template.hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'Security group for S3 Files mount targets',
    });
    template.resourcePropertiesCountIs('AWS::EC2::SecurityGroup', {
      SecurityGroupIngress: Match.anyValue(),
    }, 0);
  });

  test('connections default port allows NFS ingress on 2049', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    fs.connections.allowDefaultPortFrom(ec2.Peer.ipv4('10.0.0.0/16'));

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::EC2::SecurityGroup', {
      SecurityGroupIngress: [
        {
          CidrIp: '10.0.0.0/16',
          FromPort: 2049,
          ToPort: 2049,
          IpProtocol: 'tcp',
        },
      ],
    });
  });

  test('creates IAM role with S3 and EventBridge permissions', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);

    // Trust policy, including the confused-deputy conditions.
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Action: 'sts:AssumeRole',
          Effect: 'Allow',
          Principal: { Service: 'elasticfilesystem.amazonaws.com' },
          Condition: {
            StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
            ArnLike: {
              'aws:SourceArn': {
                'Fn::Join': ['', [
                  'arn:', { Ref: 'AWS::Partition' }, ':s3files:', { Ref: 'AWS::Region' },
                  ':', { Ref: 'AWS::AccountId' }, ':file-system/*',
                ]],
              },
            },
          },
        }],
      },
    });

    // Bucket-level and object-level S3 statements, each pinned to its resource
    // so a widened Resource or a swap between the two fails here.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: ['s3:ListBucket', 's3:ListBucketVersions', 's3:GetBucketLocation'],
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('Bucket.*'), 'Arn'] },
          }),
          Match.objectLike({
            Action: ['s3:AbortMultipartUpload', 's3:DeleteObject*', 's3:GetObject*', 's3:List*', 's3:PutObject*'],
            Resource: { 'Fn::Join': ['', [{ 'Fn::GetAtt': [Match.stringLikeRegexp('Bucket.*'), 'Arn'] }, '/*']] },
          }),
        ]),
      },
    });

    // Both EventBridge statements.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'EventBridgeManage',
            Action: Match.arrayWith(['events:PutRule', 'events:PutTargets']),
            Condition: { StringEquals: { 'events:ManagedBy': 'elasticfilesystem.amazonaws.com' } },
          }),
          Match.objectLike({
            Sid: 'EventBridgeRead',
            Action: Match.arrayWith(['events:DescribeRule', 'events:ListRules']),
          }),
        ]),
      },
    });
  });

  test('defaults the removal policy to RETAIN', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).hasResource('AWS::S3Files::FileSystem', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });

  test('uses a caller-supplied role and creates no service role', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'CallerRole', {
      assumedBy: new iam.ServicePrincipal('elasticfilesystem.amazonaws.com'),
    });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      role,
    });

    expect(fs.role).toBe(role);
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::IAM::Role', 1);
    template.hasResourceProperties('AWS::S3Files::FileSystem', {
      RoleArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('CallerRole.*'), 'Arn'] },
    });
  });

  test('the file system depends on the service role so its policy exists first', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).hasResource('AWS::S3Files::FileSystem', {
      DependsOn: Match.arrayWith(['FileSystemServiceRoleDefaultPolicy458B4F25']),
    });
  });

  test('addToRolePolicy adds a statement to the service role', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToRolePolicy(new iam.PolicyStatement({
      actions: ['sqs:SendMessage'],
      resources: ['*'],
    }));

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 'sqs:SendMessage' }),
        ]),
      },
    });
  });

  test('passes tags through to the L1', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      tags: { Team: 'storage' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', {
      Tags: [{ Key: 'Team', Value: 'storage' }],
    });
  });

  test('acceptBucketWarning can be set to false', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      acceptBucketWarning: false,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', {
      AcceptBucketWarning: false,
    });
  });

  test('exposes every CloudFormation attribute, type-name prefixed', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    expect(stack.resolve(fs.fileSystemOwnerId)['Fn::GetAtt'][1]).toBe('OwnerId');
    expect(stack.resolve(fs.fileSystemCreationTime)['Fn::GetAtt'][1]).toBe('CreationTime');
    expect(stack.resolve(fs.fileSystemStatus)['Fn::GetAtt'][1]).toBe('Status');
    expect(stack.resolve(fs.fileSystemStatusMessage)['Fn::GetAtt'][1]).toBe('StatusMessage');
    expect(stack.resolve(fs.fileSystemSynchronizationConfigurationLatestVersionNumber)['Fn::GetAtt'][1])
      .toBe('SynchronizationConfiguration.LatestVersionNumber');
  });

  test('addToResourcePolicy does not mutate the caller-supplied policy document', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const callerPolicy = new iam.PolicyDocument({
      statements: [new iam.PolicyStatement({
        actions: ['s3files:ClientMount'],
        principals: [new iam.AccountRootPrincipal()],
      })],
    });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: callerPolicy,
    });
    const before = callerPolicy.statementCount;

    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientWrite'],
      principals: [new iam.AccountRootPrincipal()],
    }));

    expect(callerPolicy.statementCount).toBe(before);
    // Both the caller's statement and the added one survive the merge.
    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystemPolicy', {
      Policy: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 's3files:ClientMount' }),
          Match.objectLike({ Action: 's3files:ClientWrite' }),
        ]),
      },
    });
  });

  test('passes kmsKey through as KmsKeyId', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const key = new kms.Key(stack, 'Key');

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
      kmsKey: key,
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::FileSystem', {
      KmsKeyId: { 'Fn::GetAtt': ['Key961B73FD', 'Arn'] },
    });
  });

  test('grants KMS permissions on the bucket SSE-KMS key even without kmsKey prop', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const key = new kms.Key(stack, 'BucketKey');
    const bucket = new s3.Bucket(stack, 'Bucket', {
      versioned: true,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: key,
    });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['kms:Decrypt']),
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('BucketKey.*'), 'Arn'] },
          }),
        ]),
      },
    });
  });

  test('scopes the KMS statement to the bucket via the S3 encryption context', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const key = new kms.Key(stack, 'Key');
    const bucket = new s3.Bucket(stack, 'Bucket', {
      versioned: true,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: key,
    });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['kms:GenerateDataKey']),
            Condition: {
              StringLike: {
                'kms:ViaService': 's3.*.amazonaws.com',
                'kms:EncryptionContext:aws:s3:arn': [
                  { 'Fn::GetAtt': ['Bucket83908E77', 'Arn'] },
                  { 'Fn::Join': ['', [{ 'Fn::GetAtt': ['Bucket83908E77', 'Arn'] }, '/*']] },
                ],
              },
            },
          }),
        ]),
      },
    });
  });

  test('mountTargetsAvailable depends on every mount target', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    // A consumer that depends on the dependable must wait for the mount targets.
    const consumer = new CfnResource(stack, 'Consumer', { type: 'AWS::CloudFormation::WaitConditionHandle' });
    consumer.node.addDependency(fs.mountTargetsAvailable);

    const mountTargetIds = Object.keys(
      Template.fromStack(stack).findResources('AWS::S3Files::MountTarget'),
    );
    expect(mountTargetIds).toHaveLength(2);
    Template.fromStack(stack).hasResource('AWS::CloudFormation::WaitConditionHandle', {
      DependsOn: Match.arrayWith(mountTargetIds),
    });
  });

  test('uses a stable mount target construct id when the subnet node id is a token', () => {
    const stack = new Stack();
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
      vpcId: 'vpc-12345',
      availabilityZones: ['us-east-1a'],
      privateSubnetIds: ['subnet-0123456789abcdef0'],
      privateSubnetNames: [Lazy.string({ produce: () => 'TokenNamedSubnet' })],
    });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const logicalIds = Object.keys(
      Template.fromStack(stack).findResources('AWS::S3Files::MountTarget'),
    );
    expect(logicalIds).toHaveLength(1);
    // The logical id must not carry an unresolved token.
    expect(logicalIds[0]).toMatch(/^[A-Za-z0-9]+$/);
  });

  test('the mount target logical id is identical across synths when the subnet node id is a token', () => {
    // The token's text embeds a per-process counter, so anything derived from it
    // shifts between synths and would replace the mount target on every deploy.
    const synth = () => {
      const stack = new Stack();
      const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
      const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
        vpcId: 'vpc-12345',
        availabilityZones: ['us-east-1a'],
        privateSubnetIds: ['subnet-0123456789abcdef0'],
        privateSubnetNames: [Lazy.string({ produce: () => 'TokenNamedSubnet' })],
      });
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      });
      return Object.keys(Template.fromStack(stack).findResources('AWS::S3Files::MountTarget'))[0];
    };

    const first = synth();
    // Advance the token counter, as a separate process would.
    for (let i = 0; i < 25; i++) Lazy.string({ produce: () => `x${i}` }).toString();

    expect(synth()).toEqual(first);
  });

  test('does not throw for a subnet imported without an availability zone', () => {
    const stack = new Stack();
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const vpc = ec2.Vpc.fromVpcAttributes(stack, 'Vpc', {
      vpcId: 'vpc-12345',
      availabilityZones: ['us-east-1a'],
    });
    const subnet = ec2.Subnet.fromSubnetId(stack, 'Imported', 'subnet-0123456789abcdef0');

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [subnet] } },
    });

    Template.fromStack(stack).resourceCountIs('AWS::S3Files::MountTarget', 1);
  });

  test('fails for importDataRules without exactly one root prefix rule', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: 'data/', sizeLessThan: Size.gibibytes(1) }],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/exactly one rule with the file system's own prefix/);
  });

  test('fails for a sizeLessThan above the CloudFormation maximum', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: '', sizeLessThan: Size.tebibytes(48) }],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/sizeLessThan must not exceed/);
  });

  test('does not grant the file system kmsKey in the S3 KMS statement', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucketKey = new kms.Key(stack, 'BucketKey');
    const bucket = new s3.Bucket(stack, 'Bucket', {
      versioned: true,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: bucketKey,
    });
    const key = new kms.Key(stack, 'FsKey');

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      kmsKey: key,
    });

    const template = Template.fromStack(stack);
    // The bucket's key is granted...
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['kms:GenerateDataKey']),
            Resource: { 'Fn::GetAtt': [Match.stringLikeRegexp('BucketKey.*'), 'Arn'] },
          }),
        ]),
      },
    });
    // ...and the file system's key is not, anywhere in the role's policies.
    const statements = JSON.stringify(Object.values(template.findResources('AWS::IAM::Policy'))
      .map((pol: any) => pol.Properties.PolicyDocument.Statement));
    expect(statements).not.toMatch(/FsKey/);
  });

  test('adds no KMS statement when the bucket has no encryption key', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const key = new kms.Key(stack, 'FsKey');

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      kmsKey: key,
    });

    const statements = JSON.stringify(Object.values(
      Template.fromStack(stack).findResources('AWS::IAM::Policy'),
    ).map((pol: any) => pol.Properties.PolicyDocument.Statement));
    expect(statements).not.toContain('kms:GenerateDataKey');
  });

  test('renders a caller-supplied fileSystemPolicy with no addToResourcePolicy call', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: new iam.PolicyDocument({
        statements: [new iam.PolicyStatement({
          actions: ['s3files:ClientMount'],
          principals: [new iam.AccountRootPrincipal()],
        })],
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystemPolicy', {
      Policy: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 's3files:ClientMount' }),
        ]),
      },
    });
  });

  test('imports from a file system ARN', () => {
    const stack = new Stack();

    const fs = FileSystem.fromFileSystemArn(
      stack,
      'Imported',
      'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
    );

    expect(fs.fileSystemId).toBe('fs-12345678');
    expect(fs.fileSystemArn).toBe('arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678');
    // addAccessPoint and grants need no security group.
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
    fs.addAccessPoint('Ap');
    fs.grants.read(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::AccessPoint', {
      FileSystemId: 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([Match.objectLike({ Action: 's3files:ClientMount' })]),
      },
    });
  });

  test('fails when reading connections on a file system imported without a securityGroup', () => {
    const stack = new Stack();

    const fs = FileSystem.fromFileSystemArn(
      stack,
      'Imported',
      'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
    );

    expect(() => fs.connections).toThrow(/connections is unavailable on a file system imported without a securityGroup/);
  });

  test('connections works on a file system imported with a securityGroup', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemArn: 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
      securityGroup: sg,
    });

    expect(fs.connections.securityGroups).toEqual([sg]);
  });

  test('imports from a token fileSystemArn (cross-stack)', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemArn: Fn.importValue('SomeFsArn'),
      securityGroup: sg,
    });

    // The id is resolved lazily from the token ARN rather than validated eagerly.
    expect(stack.resolve(fs.fileSystemId)).toEqual({
      'Fn::Select': [1, { 'Fn::Split': [':file-system/', { 'Fn::ImportValue': 'SomeFsArn' }] }],
    });
  });

  test('scopes object permissions to the prefix when provided', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      prefix: 'data/',
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['s3:GetObject*']),
            Resource: {
              'Fn::Join': ['', [{ 'Fn::GetAtt': ['Bucket83908E77', 'Arn'] }, '/data/*']],
            },
          }),
        ]),
      },
    });
  });

  test('fails when the subnet selection has two subnets in the same AZ', () => {
    const stack = new Stack();
    // maxAzs: 1 with 2 subnet configs yields two subnets in the same AZ.
    const vpc = new ec2.Vpc(stack, 'Vpc', {
      maxAzs: 1,
      subnetConfiguration: [
        { name: 'a', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
        { name: 'b', subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      ],
    });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: {
          vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
        },
      });
    }).toThrow(/Only one mount target is allowed per Availability Zone/);
  });

  test('attaches multiple caller-supplied security groups to the mount targets', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const sg1 = new ec2.SecurityGroup(stack, 'Sg1', { vpc });
    const sg2 = new ec2.SecurityGroup(stack, 'Sg2', { vpc });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        securityGroups: [sg1, sg2],
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::MountTarget', {
      SecurityGroups: [
        { 'Fn::GetAtt': [Match.stringLikeRegexp('Sg1.*'), 'GroupId'] },
        { 'Fn::GetAtt': [Match.stringLikeRegexp('Sg2.*'), 'GroupId'] },
      ],
    });
  });

  test('addSecurityGroup reaches the mount targets and connections', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const extra = new ec2.SecurityGroup(stack, 'Extra', { vpc });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addSecurityGroup(extra);

    expect(fs.connections.securityGroups).toContain(extra);
    const template = Template.fromStack(stack);
    const mountTargets = Object.values(template.findResources('AWS::S3Files::MountTarget')) as any[];
    expect(mountTargets).toHaveLength(2);
    // Appended, not replaced, and on every mount target.
    for (const mt of mountTargets) {
      expect(mt.Properties.SecurityGroups).toEqual([
        { 'Fn::GetAtt': [expect.stringMatching(/^FileSystemSecurityGroup/), 'GroupId'] },
        { 'Fn::GetAtt': [expect.stringMatching(/^Extra/), 'GroupId'] },
      ]);
    }

    // Calling twice must not duplicate the group.
    fs.addSecurityGroup(extra);
    expect(fs.connections.securityGroups.filter(sg => sg === extra)).toHaveLength(1);
  });

  test('mount targets carry the file system id, subnet and security groups', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::MountTarget', {
      FileSystemId: { Ref: Match.stringLikeRegexp('FileSystem[0-9A-F]+') },
      SubnetId: { Ref: Match.stringLikeRegexp('VpcPrivateSubnet1Subnet.*') },
      SecurityGroups: [
        { 'Fn::GetAtt': [Match.stringLikeRegexp('FileSystemSecurityGroup.*'), 'GroupId'] },
      ],
    });
  });

  test('addMountTarget adds a mount target with explicit addresses', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnets: [vpc.privateSubnets[0]] },
      },
    });
    fs.addMountTarget('Extra', {
      subnet: vpc.privateSubnets[1],
      ipv4Address: '10.0.1.50',
      ipAddressType: IpAddressType.IPV4_ONLY,
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::S3Files::MountTarget', 2);
    template.hasResourceProperties('AWS::S3Files::MountTarget', {
      Ipv4Address: '10.0.1.50',
      IpAddressType: 'IPV4_ONLY',
    });
  });

  test('addMountTarget uses its own security groups over the file system ones', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const mtSg = new ec2.SecurityGroup(stack, 'MtSg', { vpc });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });
    fs.addMountTarget('Extra', {
      subnet: vpc.privateSubnets[1],
      securityGroups: [mtSg],
    });
    // A deliberately scoped mount target must not pick up groups added later.
    fs.addSecurityGroup(new ec2.SecurityGroup(stack, 'LaterSg', { vpc }));

    const mountTargets = Object.values(Template.fromStack(stack).findResources('AWS::S3Files::MountTarget'));
    const scoped = mountTargets.filter(mt => JSON.stringify(mt.Properties.SecurityGroups).includes('MtSg'));
    expect(scoped).toHaveLength(1);
    expect(scoped[0].Properties.SecurityGroups).toHaveLength(1);
  });

  test('addMountTarget passes ipv6Address through', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });
    fs.addMountTarget('Extra', {
      subnet: vpc.privateSubnets[1],
      ipv6Address: '2001:db8::1',
      ipAddressType: IpAddressType.DUAL_STACK,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::MountTarget', {
      Ipv6Address: '2001:db8::1',
      IpAddressType: 'DUAL_STACK',
    });
  });

  test('addMountTarget returns a MountTarget exposing its attributes', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });
    const mt = fs.addMountTarget('Extra', { subnet: vpc.privateSubnets[1] });

    expect(stack.resolve(mt.mountTargetId)['Fn::GetAtt'][1]).toBe('MountTargetId');
    expect(stack.resolve(mt.mountTargetNetworkInterfaceId)['Fn::GetAtt'][1]).toBe('NetworkInterfaceId');
    expect(stack.resolve(mt.mountTargetAvailabilityZoneId)['Fn::GetAtt'][1]).toBe('AvailabilityZoneId');
    expect(stack.resolve(mt.mountTargetOwnerId)['Fn::GetAtt'][1]).toBe('OwnerId');
    expect(stack.resolve(mt.mountTargetVpcId)['Fn::GetAtt'][1]).toBe('VpcId');
    expect(stack.resolve(mt.mountTargetStatus)['Fn::GetAtt'][1]).toBe('Status');
    expect(stack.resolve(mt.mountTargetStatusMessage)['Fn::GetAtt'][1]).toBe('StatusMessage');
    expect(stack.resolve(mt.mountTargetRef.mountTargetId)['Fn::GetAtt'][1]).toBe('MountTargetId');
  });

  test('fails when addMountTarget reuses an availability zone', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });

    expect(() => {
      fs.addMountTarget('Extra', { subnet: vpc.privateSubnets[0] });
    }).toThrow(/already has one/);
  });

  test('mountTargetsAvailable includes mount targets added after construction', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });
    fs.addMountTarget('Extra', { subnet: vpc.privateSubnets[1] });

    const consumer = new CfnResource(stack, 'Consumer', { type: 'AWS::CloudFormation::WaitConditionHandle' });
    consumer.node.addDependency(fs.mountTargetsAvailable);

    const ids = Object.keys(Template.fromStack(stack).findResources('AWS::S3Files::MountTarget'));
    expect(ids).toHaveLength(2);
    // CloudFormation emits DependsOn sorted, so compare against sorted ids.
    Template.fromStack(stack).hasResource('AWS::CloudFormation::WaitConditionHandle', {
      DependsOn: Match.arrayWith([...ids].sort()),
    });
  });

  test('supports ipAddressType on mount targets', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        ipAddressType: IpAddressType.DUAL_STACK,
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::MountTarget', {
      IpAddressType: 'DUAL_STACK',
    });
  });

  test('fails for a prefix that does not end with a slash', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        prefix: 'data',
        vpcConfiguration: {
          vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        },
      });
    }).toThrow(/prefix must be empty or end with/);
  });

  test('fails for an importDataRules count outside 1 to 10', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: {
          vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        },
        synchronizationConfiguration: {
          importDataRules: [],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/importDataRules must contain between 1 and 10 rules/);
  });

  test('fails for an importDataRule prefix that does not end with a slash', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: {
          vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: 'data', sizeLessThan: Size.gibibytes(1) }],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/importDataRule prefix must be empty or end with/);
  });

  test('fails for a dataExpiration outside 1 to 365 days', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: {
          vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: '', sizeLessThan: Size.gibibytes(1) }],
          dataExpiration: Duration.days(400),
        },
      });
    }).toThrow(/dataExpiration must be between 1 and 365 days/);
  });

  test('imports from fileSystemArn', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemArn: 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
      securityGroup: sg,
    });

    expect(fs.fileSystemArn).toBe('arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678');
    expect(fs.fileSystemId).toBe('fs-12345678');
  });

  test('fails when importing a nested or invalid fileSystemArn', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    expect(() => {
      FileSystem.fromFileSystemAttributes(stack, 'Imported', {
        fileSystemArn: 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678/access-point/fsap-1',
        securityGroup: sg,
      });
    }).toThrow(/fileSystemArn must be of the form/);
  });

  test('exposes the service role as grantPrincipal (IGrantable)', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    // grantPrincipal is usable as an IGrantable target
    bucket.grantRead(fs);

    const template = Template.fromStack(stack);
    // Assert on an action the construct's own policy never grants, attached to
    // the service role. 's3:GetObject*' would pass even if grantRead did
    // nothing, since the service role already has it.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: Match.arrayWith(['s3:GetBucket*']) }),
        ]),
      },
      Roles: [{ Ref: Match.stringLikeRegexp('FileSystemServiceRole.*') }],
    });
  });

  test('adds the bucket account condition to S3 statements', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['s3:ListBucket']),
            Condition: { StringEquals: { 'aws:ResourceAccount': { Ref: 'AWS::AccountId' } } },
          }),
        ]),
      },
    });
  });

  test.each([
    ['read', ['s3files:ClientMount']],
    ['readWrite', ['s3files:ClientMount', 's3files:ClientWrite']],
    ['rootAccess', ['s3files:ClientMount', 's3files:ClientWrite', 's3files:ClientRootAccess']],
  ])('grants.%s scopes its actions to the file system arn', (method, actions) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    (fs.grants as any)[method](role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [Match.objectLike({
          Action: actions.length === 1 ? actions[0] : actions,
          Effect: 'Allow',
          Resource: { Ref: Match.stringLikeRegexp('FileSystem[0-9A-F]+') },
        })],
      },
      Roles: [{ Ref: Match.stringLikeRegexp('Role.*') }],
    });
  });

  test('grants.read works for an imported role', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = iam.Role.fromRoleArn(stack, 'Imported', 'arn:aws:iam::123456789012:role/Existing');

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.grants.read(role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 's3files:ClientMount' }),
        ]),
      },
    });
  });

  test('grants.read to a service principal creates the file system policy', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.grants.read(new iam.ServicePrincipal('lambda.amazonaws.com'));

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystemPolicy', {
      Policy: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 's3files:ClientMount',
            Principal: { Service: 'lambda.amazonaws.com' },
          }),
        ]),
      },
    });
  });

  test('grant read adds correct actions', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    fs.grants.read(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{
          Action: 's3files:ClientMount',
          Effect: 'Allow',
        }],
      },
    });
  });

  test('grant readWrite adds correct actions', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    fs.grants.readWrite(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{
          Action: ['s3files:ClientMount', 's3files:ClientWrite'],
          Effect: 'Allow',
        }],
      },
    });
  });

  test('grant rootAccess adds correct actions', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    fs.grants.rootAccess(role);

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [{
          Action: ['s3files:ClientMount', 's3files:ClientWrite', 's3files:ClientRootAccess'],
          Effect: 'Allow',
        }],
      },
    });
  });

  test('metric returns a cloudwatch metric', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const metric = fs.metric('DataReadBytes');
    expect(metric.namespace).toBe('AWS/S3/Files');
    expect(metric.metricName).toBe('DataReadBytes');
  });

  test('metric carries the FileSystemId dimension', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    const dims = stack.resolve(fs.metric('DataReadBytes').dimensions) as any;
    expect(dims.FileSystemId['Fn::GetAtt'][1]).toBe('FileSystemId');
  });

  test.each([
    ['metricDataReadBytes', 'DataReadBytes', 'Sum'],
    ['metricDataWriteBytes', 'DataWriteBytes', 'Sum'],
    ['metricMetadataReadBytes', 'MetadataReadBytes', 'Sum'],
    ['metricMetadataWriteBytes', 'MetadataWriteBytes', 'Sum'],
    ['metricStorageBytes', 'StorageBytes', 'Average'],
    ['metricInodes', 'Inodes', 'Sum'],
    ['metricPendingExports', 'PendingExports', 'Sum'],
    ['metricImportFailures', 'ImportFailures', 'Sum'],
    ['metricExportFailures', 'ExportFailures', 'Sum'],
    ['metricImportAge', 'ImportAge', 'Maximum'],
    ['metricExportAge', 'ExportAge', 'Maximum'],
    ['metricLostAndFoundFiles', 'LostAndFoundFiles', 'Sum'],
    ['metricClientConnections', 'ClientConnections', 'Sum'],
  ])('%s returns %s with the %s statistic', (method, metricName, statistic) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    const metric = (fs as any)[method]();
    expect(metric.namespace).toBe('AWS/S3/Files');
    expect(metric.metricName).toBe(metricName);
    expect(metric.statistic).toBe(statistic);
  });

  test('addToResourcePolicy creates policy resource', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
    });

    const result = fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AnyPrincipal()],
    }));

    expect(result.statementAdded).toBe(true);
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::S3Files::FileSystemPolicy', 1);
  });

  test.each([
    ['AnyPrincipal renders Principal.AWS as "*"', () => [new iam.AnyPrincipal()]],
    ['StarPrincipal renders Principal as a bare "*"', () => [new iam.StarPrincipal()]],
    ['a wildcard alongside a named principal renders Principal.AWS as an array', () => [
      new iam.AnyPrincipal(),
      new iam.ArnPrincipal('arn:aws:iam::123456789012:role/Reader'),
    ]],
  ])('warns when addToResourcePolicy allows any principal with no condition: %s', (_name, principals) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: principals(),
    }));

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test('warns when a caller-supplied fileSystemPolicy allows any principal', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: new iam.PolicyDocument({
        statements: [new iam.PolicyStatement({
          actions: ['s3files:ClientMount'],
          principals: [new iam.AnyPrincipal()],
        })],
      }),
    });

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test('warns when a wildcard principal is only narrowed by an access point condition', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    const ap = fs.addAccessPoint('Ap');
    // s3files:AccessPointArn restricts how the file system is reached, not who
    // may reach it, so any principal that can get to a mount target still gets in.
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AnyPrincipal()],
      conditions: { StringEquals: { 's3files:AccessPointArn': ap.accessPointArn } },
    }));

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test('warns when a wildcard principal is only narrowed by a mount target condition', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AnyPrincipal()],
      conditions: { Bool: { 's3files:AccessedViaMountTarget': 'true' } },
    }));

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test('a fileSystemPolicy left empty fails at synth', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: new iam.PolicyDocument(),
    });

    expect(() => Template.fromStack(stack)).toThrow(/fileSystemPolicy is empty/);
  });

  test('statements added to the caller\'s document after construction are rendered', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const policy = new iam.PolicyDocument();

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: policy,
    });
    // Added to the caller's own document, not through addToResourcePolicy.
    policy.addStatements(new iam.PolicyStatement({
      effect: iam.Effect.DENY,
      actions: ['s3files:ClientMount'],
      principals: [new iam.ArnPrincipal('arn:aws:iam::123456789012:role/Blocked')],
    }));

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystemPolicy', {
      Policy: {
        Statement: [Match.objectLike({ Effect: 'Deny', Action: 's3files:ClientMount' })],
      },
    });
  });

  test('addToResourcePolicy after an empty fileSystemPolicy creates exactly one policy resource', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      fileSystemPolicy: new iam.PolicyDocument(),
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.ArnPrincipal('arn:aws:iam::123456789012:role/Reader')],
    }));

    Template.fromStack(stack).resourceCountIs('AWS::S3Files::FileSystemPolicy', 1);
  });

  test('warns when an Allow uses NotPrincipal', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      notPrincipals: [new iam.ArnPrincipal('arn:aws:iam::123456789012:role/Blocked')],
    }));

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test.each([
    ['a negated operator', { StringNotEquals: { 'aws:PrincipalAccount': '123456789012' } }],
    ['an IfExists operator', { StringEqualsIfExists: { 'aws:SourceArn': 'arn:aws:iam::123456789012:role/Reader' } }],
    ['a Null operator', { Null: { 'aws:PrincipalArn': 'false' } }],
    ['a wildcard value', { StringLike: { 'aws:PrincipalArn': '*' } }],
  ])('warns when a wildcard principal is only narrowed by %s', (_name, conditions) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AnyPrincipal()],
      conditions,
    }));

    Annotations.fromStack(stack).hasWarning(
      '/Default/FileSystem',
      Match.stringLikeRegexp('allows any principal'),
    );
  });

  test('does not warn when a wildcard principal is narrowed by a principal condition', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AnyPrincipal()],
      conditions: { StringEquals: { 'aws:PrincipalOrgID': 'o-1234567890' } },
    }));

    Annotations.fromStack(stack).hasNoWarning('/Default/FileSystem', Match.anyValue());
  });

  test('does not warn for a named principal', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AccountRootPrincipal()],
    }));

    Annotations.fromStack(stack).hasNoWarning('/Default/FileSystem', Match.anyValue());
  });

  test('synchronizationConfiguration renders correctly', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
      synchronizationConfiguration: {
        importDataRules: [{
          prefix: '',
          sizeLessThan: Size.gibibytes(1),
          trigger: ImportDataRuleTrigger.ON_FILE_ACCESS,
        }],
        dataExpiration: Duration.days(30),
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::FileSystem', {
      SynchronizationConfiguration: {
        ImportDataRules: [{
          Prefix: '',
          SizeLessThan: 1073741824,
          Trigger: 'ON_FILE_ACCESS',
        }],
        ExpirationDataRules: [{ DaysAfterLastAccess: 30 }],
      },
    });
  });

  test('importDataRule sizeLessThan defaults to the service default of 128 KiB', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      synchronizationConfiguration: {
        importDataRules: [{ prefix: '' }],
        dataExpiration: Duration.days(30),
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', {
      SynchronizationConfiguration: {
        ImportDataRules: [Match.objectLike({ SizeLessThan: 131072 })],
      },
    });
  });

  test('importDataRule trigger defaults to ON_DIRECTORY_FIRST_ACCESS', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
      synchronizationConfiguration: {
        importDataRules: [{
          prefix: '',
          sizeLessThan: Size.gibibytes(1),
        }],
        dataExpiration: Duration.days(30),
      },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::FileSystem', {
      SynchronizationConfiguration: {
        ImportDataRules: [{
          Trigger: 'ON_DIRECTORY_FIRST_ACCESS',
        }],
      },
    });
  });

  test('imports from fileSystemId', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemId: 'fs-12345678',
      securityGroup: sg,
    });

    expect(fs.fileSystemId).toBe('fs-12345678');
    // The ARN is built through formatArn; import-by-id of an access point
    // appends to it.
    expect(stack.resolve(fs.fileSystemArn)).toEqual({
      'Fn::Join': ['', [
        'arn:', { Ref: 'AWS::Partition' }, ':s3files:', { Ref: 'AWS::Region' },
        ':', { Ref: 'AWS::AccountId' }, ':file-system/fs-12345678',
      ]],
    });
  });

  test('an imported file system has no role and no principal policy', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemId: 'fs-12345678',
      securityGroup: sg,
    });

    expect(fs.role).toBeUndefined();
    expect(fs.grantPrincipal).toBeInstanceOf(iam.UnknownPrincipal);
    // Neither call throws, and neither produces a policy.
    fs.addToRolePolicy(new iam.PolicyStatement({ actions: ['sqs:SendMessage'], resources: ['*'] }));
    expect(fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AccountRootPrincipal()],
    }))).toEqual({ statementAdded: false });

    Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 0);
    Template.fromStack(stack).resourceCountIs('AWS::S3Files::FileSystemPolicy', 0);
  });

  test.each([
    ['versioning is not configured', {}],
    ['versioning is suspended', { versioned: false }],
  ])('fails when the bucket in this app has no versioning: %s', (_name, bucketProps) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', bucketProps);

    expect(() => new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    })).toThrow(/requires a versioned bucket/);
  });

  test('does not check versioning on an imported bucket', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');

    new FileSystem(stack, 'FileSystem', {
      bucket: s3.Bucket.fromBucketName(stack, 'Imported', 'my-bucket'),
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).resourceCountIs('AWS::S3Files::FileSystem', 1);
  });

  test.each([
    ['retains', undefined, 'Retain'],
    ['destroys', RemovalPolicy.DESTROY, 'Delete'],
  ])('the created role %s with the file system', (_name, removalPolicy, expected) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      removalPolicy,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    const template = Template.fromStack(stack);
    template.hasResource('AWS::S3Files::FileSystem', { DeletionPolicy: expected });
    template.hasResource('AWS::IAM::Role', { DeletionPolicy: expected });
    template.hasResource('AWS::IAM::Policy', { DeletionPolicy: expected });
  });

  test('addMountTarget works on a file system imported with a security group', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const sg = new ec2.SecurityGroup(stack, 'Sg', { vpc });

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemId: 'fs-12345678',
      securityGroup: sg,
    });
    fs.addMountTarget('Mt', { subnet: vpc.privateSubnets[0] });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::MountTarget', {
      SecurityGroups: [{ 'Fn::GetAtt': [Match.stringLikeRegexp('Sg.*'), 'GroupId'] }],
    });
  });

  test('addMountTarget on a file system imported without a security group requires groups', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');

    const fs = FileSystem.fromFileSystemArn(stack, 'Imported',
      'arn:aws:s3files:us-east-1:123456789012:file-system/fs-1234567890abcdef0');

    expect(() => fs.addMountTarget('Mt', { subnet: vpc.privateSubnets[0] }))
      .toThrow(/securityGroups is required/);

    const sg = new ec2.SecurityGroup(stack, 'Sg', { vpc });
    fs.addMountTarget('Mt2', { subnet: vpc.privateSubnets[0], securityGroups: [sg] });

    Template.fromStack(stack).resourceCountIs('AWS::S3Files::MountTarget', 1);
  });

  test('a caller-supplied role gates the file system on its policy, not just the role', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const role = new iam.Role(stack, 'CallerRole', {
      assumedBy: new iam.ServicePrincipal('s3files.amazonaws.com'),
    });
    // Lands in the role's DefaultPolicy, which RoleArn's GetAtt does not wait for.
    bucket.grantReadWrite(role);

    new FileSystem(stack, 'FileSystem', {
      bucket,
      role,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).hasResource('AWS::S3Files::FileSystem', {
      DependsOn: Match.arrayWith([Match.stringLikeRegexp('CallerRoleDefaultPolicy.*')]),
    });
  });

  test('an imported file system has no mount targets to wait for', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    const fs = FileSystem.fromFileSystemAttributes(stack, 'Imported', {
      fileSystemId: 'fs-12345678',
      securityGroup: sg,
    });

    const consumer = new CfnResource(stack, 'Consumer', { type: 'AWS::CloudFormation::WaitConditionHandle' });
    consumer.node.addDependency(fs.mountTargetsAvailable);

    Template.fromStack(stack).hasResource('AWS::CloudFormation::WaitConditionHandle', {
      DependsOn: Match.absent(),
    });
  });

  test('fails when neither fileSystemArn nor fileSystemId is provided', () => {
    const stack = new Stack();
    const sg = ec2.SecurityGroup.fromSecurityGroupId(stack, 'SG', 'sg-12345');

    expect(() => {
      FileSystem.fromFileSystemAttributes(stack, 'Imported', { securityGroup: sg });
    }).toThrow(/One of fileSystemArn or fileSystemId must be provided/);
  });

  test('accepts a sizeLessThan exactly at the CloudFormation maximum', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      synchronizationConfiguration: {
        importDataRules: [{ prefix: '', sizeLessThan: Size.bytes(52673613135872) }],
        dataExpiration: Duration.days(30),
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', {
      SynchronizationConfiguration: {
        ImportDataRules: [Match.objectLike({ SizeLessThan: 52673613135872 })],
      },
    });
  });

  test('fails for two root prefix import rules', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
        synchronizationConfiguration: {
          importDataRules: [
            { prefix: '', sizeLessThan: Size.gibibytes(1) },
            { prefix: '', sizeLessThan: Size.gibibytes(1) },
          ],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/exactly one rule with the file system's own prefix/);
  });

  test('skips prefix and root rule validation for token values', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    // A token prefix cannot be compared, so neither the slash rule nor the
    // single-root-rule rule may fire.
    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        prefix: Lazy.string({ produce: () => 'data/' }),
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: Lazy.string({ produce: () => '' }), sizeLessThan: Size.gibibytes(1) }],
          dataExpiration: Duration.days(30),
        },
      });
    }).not.toThrow();
  });

  test('fails for an importDataRule prefix outside the file system prefix', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    // The service rejects this at deploy time with "Prefix must start with the
    // file system prefix 'data/' for each rule".
    expect(() => {
      new FileSystem(stack, 'FileSystem', {
        bucket,
        prefix: 'data/',
        vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
        synchronizationConfiguration: {
          importDataRules: [{ prefix: '', sizeLessThan: Size.gibibytes(1) }],
          dataExpiration: Duration.days(30),
        },
      });
    }).toThrow(/must start with the file system prefix 'data\/'/);
  });

  test('accepts import rules rooted at the file system prefix', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      prefix: 'data/',
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      synchronizationConfiguration: {
        importDataRules: [
          { prefix: 'data/', sizeLessThan: Size.gibibytes(1) },
          { prefix: 'data/logs/', sizeLessThan: Size.mebibytes(10) },
        ],
        dataExpiration: Duration.days(30),
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', {
      Prefix: 'data/',
      SynchronizationConfiguration: {
        ImportDataRules: [
          Match.objectLike({ Prefix: 'data/' }),
          Match.objectLike({ Prefix: 'data/logs/' }),
        ],
      },
    });
  });

  test('passes clientToken through to the L1', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      clientToken: 'fs-token',
    });
    fs.addAccessPoint('Ap', { clientToken: 'ap-token' });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::S3Files::FileSystem', { ClientToken: 'fs-token' });
    template.hasResourceProperties('AWS::S3Files::AccessPoint', { ClientToken: 'ap-token' });
  });

  // `securityGroups` is required on MountTargetProps, so TypeScript rejects
  // these. Other jsii languages can still reach the constructor with an
  // omitted or empty list, which is what the runtime check is for.
  test.each([
    ['omitted', undefined],
    ['empty', []],
  ])('a standalone MountTarget fails when securityGroups is %s', (_name, securityGroups) => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });

    expect(() => new MountTarget(stack, 'MountTarget', {
      fileSystem: FileSystem.fromFileSystemArn(stack, 'Imported', 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-1234567890abcdef0'),
      subnet: vpc.privateSubnets[0],
      securityGroups: securityGroups as unknown as ec2.ISecurityGroup[],
    })).toThrow(/securityGroups is required/);
  });

  test('a standalone MountTarget can be created for a file system this app does not own', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const sg = new ec2.SecurityGroup(stack, 'Sg', { vpc });

    new MountTarget(stack, 'MountTarget', {
      fileSystem: FileSystem.fromFileSystemArn(stack, 'Imported', 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-1234567890abcdef0'),
      subnet: vpc.privateSubnets[0],
      securityGroups: [sg],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::MountTarget', {
      FileSystemId: 'arn:aws:s3files:us-east-1:123456789012:file-system/fs-1234567890abcdef0',
      SubnetId: { Ref: Match.stringLikeRegexp('VpcPrivateSubnet1Subnet.*') },
      SecurityGroups: [{ 'Fn::GetAtt': [Match.stringLikeRegexp('Sg.*'), 'GroupId'] }],
    });
  });

  test('fromMountTargetId exposes the given id', () => {
    const stack = new Stack();

    const imported = MountTarget.fromMountTargetId(stack, 'Imported', 'fsmt-0123456789abcdef0');

    expect(imported.mountTargetId).toBe('fsmt-0123456789abcdef0');
    expect(imported.mountTargetRef.mountTargetId).toBe('fsmt-0123456789abcdef0');
  });

  test('connections on a mount target imported without security groups throws', () => {
    const stack = new Stack();

    const imported = MountTarget.fromMountTargetId(stack, 'Imported', 'fsmt-0123456789abcdef0');

    expect(() => imported.connections).toThrow(/connections is unavailable/);
  });

  test('connections on a mount target imported with security groups works', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const sg = new ec2.SecurityGroup(stack, 'Sg', { vpc });

    const imported = MountTarget.fromMountTargetAttributes(stack, 'Imported', {
      mountTargetId: 'fsmt-0123456789abcdef0',
      securityGroups: [sg],
    });
    imported.connections.allowDefaultPortFrom(new ec2.SecurityGroup(stack, 'Client', { vpc }));

    Template.fromStack(stack).hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
      FromPort: 2049,
      ToPort: 2049,
      GroupId: { 'Fn::GetAtt': [Match.stringLikeRegexp('Sg.*'), 'GroupId'] },
    });
  });

  test('isMountTarget identifies a mount target without instanceof', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnets: [vpc.privateSubnets[0]] } },
    });
    const mt = fs.addMountTarget('Extra', { subnet: vpc.privateSubnets[1] });

    expect(MountTarget.isMountTarget(mt)).toBe(true);
    expect(MountTarget.isMountTarget(fs)).toBe(false);
    expect(MountTarget.isMountTarget(undefined)).toBe(false);
    expect(MountTarget.isMountTarget(null)).toBe(false);
  });

  test('isFileSystem identifies a file system without instanceof', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    expect(FileSystem.isFileSystem(fs)).toBe(true);
    expect(FileSystem.isFileSystem(bucket)).toBe(false);
    expect(FileSystem.isFileSystem(undefined)).toBe(false);
    expect(FileSystem.isFileSystem(null)).toBe(false);
    expect(FileSystem.isFileSystem('fs')).toBe(false);
  });

  test('fails for a resource policy statement with no principal', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    fs.addToResourcePolicy(new iam.PolicyStatement({ actions: ['s3files:ClientMount'] }));

    expect(() => app.synth()).toThrow(/must specify at least one IAM principal/);
  });

  test('allows a resource policy statement without an explicit resource', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });
    // The policy attaches to one file system, so the resource is implicit.
    fs.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [new iam.AccountRootPrincipal()],
    }));

    expect(() => app.synth()).not.toThrow();
  });

  test('accepts an empty prefix', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    new FileSystem(stack, 'FileSystem', {
      bucket,
      prefix: '',
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystem', { Prefix: '' });
  });
});
