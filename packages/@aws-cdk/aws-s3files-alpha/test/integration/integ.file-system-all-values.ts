import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as core from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';
import * as s3files from '../../lib';

/**
 * Exercises every FileSystem property in one deployment: a caller-supplied role
 * and security groups, a prefix, tags, an IP address type, a resource policy
 * and a synchronization configuration.
 */
class AllValuesStack extends core.Stack {
  public readonly fileSystem: s3files.FileSystem;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', { maxAzs: 2 });
    const key = new kms.Key(this, 'Key', { removalPolicy: core.RemovalPolicy.DESTROY });
    const bucket = new s3.Bucket(this, 'Bucket', {
      versioned: true,
      removalPolicy: core.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const securityGroup = new ec2.SecurityGroup(this, 'MountTargetSg', { vpc });

    // A caller-supplied role must carry the bucket permissions itself.
    const role = new iam.Role(this, 'ServiceRole', {
      assumedBy: new iam.ServicePrincipal('elasticfilesystem.amazonaws.com', {
        conditions: {
          StringEquals: { 'aws:SourceAccount': core.Stack.of(this).account },
        },
      }),
    });
    bucket.grantReadWrite(role);
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        'events:DeleteRule', 'events:DisableRule', 'events:EnableRule',
        'events:PutRule', 'events:PutTargets', 'events:RemoveTargets',
      ],
      resources: [core.Stack.of(this).formatArn({
        service: 'events',
        resource: 'rule',
        resourceName: 'DO-NOT-DELETE-S3-Files*',
        region: '*',
        account: '*',
      })],
      conditions: {
        StringEquals: { 'events:ManagedBy': 'elasticfilesystem.amazonaws.com' },
      },
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        'events:DescribeRule', 'events:ListRuleNamesByTarget',
        'events:ListRules', 'events:ListTargetsByRule',
      ],
      resources: [core.Stack.of(this).formatArn({
        service: 'events',
        resource: 'rule',
        resourceName: '*',
        region: '*',
        account: '*',
      })],
    }));

    this.fileSystem = new s3files.FileSystem(this, 'FileSystem', {
      bucket,
      role,
      kmsKey: key,
      prefix: 'data/',
      acceptBucketWarning: true,
      tags: { Purpose: 'integ' },
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        securityGroups: [securityGroup],
        ipAddressType: s3files.IpAddressType.IPV4_ONLY,
      },
      synchronizationConfiguration: {
        importDataRules: [{
          prefix: 'data/',
          sizeLessThan: core.Size.gibibytes(1),
          trigger: s3files.ImportDataRuleTrigger.ON_FILE_ACCESS,
        }],
        dataExpiration: core.Duration.days(7),
      },
      removalPolicy: core.RemovalPolicy.DESTROY,
    });

    // Creates the AWS::S3Files::FileSystemPolicy resource, which no other
    // integration test deploys. Names a specific role rather than the account
    // root: an unconditioned root principal lets every principal in the account
    // mount the file system, which CFN-Guard rejects.
    const client = new iam.Role(this, 'ClientRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    this.fileSystem.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['s3files:ClientMount'],
      principals: [client],
    }));
  }
}

const app = new core.App();

const stack = new AllValuesStack(app, 'S3FilesAllValuesStack');

const integ = new IntegTest(app, 'S3FilesAllValuesIntegTest', {
  testCases: [stack],
});

const describeFs = integ.assertions.awsApiCall('@aws-sdk/client-s3files', 'GetFileSystemCommand', {
  fileSystemId: stack.fileSystem.fileSystemId,
});

describeFs.expect(ExpectedResult.objectLike({
  status: 'available',
}));

app.synth();
