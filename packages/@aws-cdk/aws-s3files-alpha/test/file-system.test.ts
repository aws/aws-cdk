import { CfnResource, Duration, Fn, Lazy, Size, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { FileSystem, ImportDataRuleTrigger, IpAddressType } from '../lib';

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
            ArnLike: { 'aws:SourceArn': Match.anyValue() },
          },
        }],
      },
    });

    // Bucket-level and object-level S3 statements.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: Match.arrayWith(['s3:ListBucket', 's3:ListBucketVersions']) }),
          Match.objectLike({ Action: Match.arrayWith(['s3:DeleteObject*', 's3:GetObject*', 's3:PutObject*']) }),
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

  test('exposes the ownerId and creationTime attributes', () => {
    const stack = new Stack();
    const vpc = new ec2.Vpc(stack, 'Vpc');
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });

    const fs = new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
    });

    expect(stack.resolve(fs.ownerId)['Fn::GetAtt'][1]).toBe('OwnerId');
    expect(stack.resolve(fs.creationTime)['Fn::GetAtt'][1]).toBe('CreationTime');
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
    Template.fromStack(stack).hasResourceProperties('AWS::S3Files::FileSystemPolicy', {
      Policy: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: 's3files:ClientWrite' }),
        ]),
      },
    });
  });

  test('adds KMS permissions when kmsKey is provided', () => {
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

  test('requires exactly one import rule with the root prefix', () => {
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
    }).toThrow(/exactly one rule with the root prefix/);
  });

  test('rejects a sizeLessThan above the CloudFormation maximum', () => {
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
    const bucket = new s3.Bucket(stack, 'Bucket', { versioned: true });
    const key = new kms.Key(stack, 'FsKey');

    new FileSystem(stack, 'FileSystem', {
      bucket,
      vpcConfiguration: { vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS } },
      kmsKey: key,
    });

    // The bucket has no SSE-KMS key, so there is no KMS statement at all.
    const policies = Object.values(
      Template.fromStack(stack).findResources('AWS::IAM::Policy'),
    ) as any[];
    const actions = JSON.stringify(policies.map(p => p.Properties.PolicyDocument.Statement));
    expect(actions).not.toContain('kms:GenerateDataKey');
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

  test('throws when subnet selection has two subnets in the same AZ', () => {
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

  test('validates the file system prefix format', () => {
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

  test('validates importDataRules count', () => {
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

  test('validates importDataRule prefix format', () => {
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

  test('validates dataExpiration range', () => {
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

  test('throws when importing a nested/invalid fileSystemArn', () => {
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

    expect(fs.grantPrincipal).toBeDefined();
    const template = Template.fromStack(stack);
    // A policy attached to the service role now includes the granted read action
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Action: Match.arrayWith(['s3:GetObject*']) }),
        ]),
      },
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

  test('metricDataReadBytes returns correct metric', () => {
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

    const metric = fs.metricDataReadBytes();
    expect(metric.metricName).toBe('DataReadBytes');
    expect(metric.statistic).toBe('Sum');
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
  });
});
