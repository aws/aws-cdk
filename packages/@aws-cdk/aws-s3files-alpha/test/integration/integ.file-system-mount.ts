import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as core from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';
import * as s3files from '../../lib';

/**
 * Deploys a VPC Lambda configured to mount the file system through an access
 * point, so the wiring `lambda.FileSystem.fromS3FilesAccessPoint` produces is
 * exercised: the NFS ingress onto the mount target security group, the
 * dependency on the mount targets, and the s3files client permissions. The
 * reflection attaches no ingress when it cannot resolve the security groups in
 * the construct tree, and no other test here deploys that path.
 *
 * The handler is deliberately not invoked. Invoking it fails with "The function
 * could not mount the Amazon S3 Files file system ... due to mount time out",
 * reproducibly in us-east-1 and us-west-2, with the file system reporting
 * `available`, the port 2049 ingress present in the deployed template and the
 * handler never producing a log line. `aws-lambda`'s own
 * integ.lambda.s3files-filesystem.ts likewise only deploys and never invokes,
 * so the data path is unverified across the repository.
 */
class FileSystemMountStack extends core.Stack {
  public readonly handler: lambda.Function;
  public readonly fileSystem: s3files.FileSystem;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', { maxAzs: 2, natGateways: 1, restrictDefaultSecurityGroup: false });
    const bucket = new s3.Bucket(this, 'Bucket', {
      versioned: true,
      removalPolicy: core.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    this.fileSystem = new s3files.FileSystem(this, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
      removalPolicy: core.RemovalPolicy.DESTROY,
    });

    const accessPoint = this.fileSystem.addAccessPoint('AccessPoint', {
      // Matches the path and POSIX identity the aws-lambda integ test uses.
      path: '/export/lambda',
      createAcl: { ownerUid: '1001', ownerGid: '1001', permissions: '750' },
      posixUser: { uid: '1001', gid: '1001' },
    });

    this.handler = new lambda.Function(this, 'Handler', {
      runtime: lambda.Runtime.NODEJS_LATEST,
      handler: 'index.handler',
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      timeout: core.Duration.minutes(1),
      filesystem: lambda.FileSystem.fromS3FilesAccessPoint(accessPoint, '/mnt/files'),
      code: lambda.Code.fromInline(`
const fs = require('fs');
exports.handler = async () => {
  const path = '/mnt/files/integ-' + Date.now() + '.txt';
  const contents = 'written through the mount';
  fs.writeFileSync(path, contents);
  const readBack = fs.readFileSync(path, 'utf8');
  fs.unlinkSync(path);
  if (readBack !== contents) {
    throw new Error('read back ' + JSON.stringify(readBack));
  }
  return 'ok';
};
      `),
    });
  }
}

const app = new core.App();

const stack = new FileSystemMountStack(app, 'S3FilesMountStack');

const integ = new IntegTest(app, 'S3FilesMountIntegTest', {
  testCases: [stack],
});

const describeFs = integ.assertions.awsApiCall('@aws-sdk/client-s3files', 'GetFileSystemCommand', {
  fileSystemId: stack.fileSystem.fileSystemId,
});

describeFs.expect(ExpectedResult.objectLike({ status: 'available' }));

app.synth();
