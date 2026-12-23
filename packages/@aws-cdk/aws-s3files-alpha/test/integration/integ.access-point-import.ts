import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as core from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';
import * as s3files from '../../lib';

/**
 * Produces an access point and exports its ARN.
 */
class AccessPointSourceStack extends core.Stack {
  public readonly accessPoint: s3files.AccessPoint;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const vpc = new ec2.Vpc(this, 'Vpc', { maxAzs: 1 });
    const bucket = new s3.Bucket(this, 'Bucket', {
      versioned: true,
      removalPolicy: core.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const fileSystem = new s3files.FileSystem(this, 'FileSystem', {
      bucket,
      vpcConfiguration: {
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      },
      removalPolicy: core.RemovalPolicy.DESTROY,
    });

    this.accessPoint = fileSystem.addAccessPoint('AccessPoint', { path: '/data' });
  }
}

interface AccessPointConsumerStackProps extends core.StackProps {
  readonly accessPointArn: string;
}

/**
 * Imports the access point by its (cross-stack, tokenized) ARN. The
 * GetAccessPointCommand assertion below checks that the parse resolves to the
 * right access point; the output exists only for visibility when debugging.
 */
class AccessPointConsumerStack extends core.Stack {
  public readonly imported: s3files.IAccessPoint;

  constructor(scope: Construct, id: string, props: AccessPointConsumerStackProps) {
    super(scope, id, props);

    this.imported = s3files.AccessPoint.fromAccessPointAttributes(this, 'Imported', {
      accessPointArn: props.accessPointArn,
    });

    new core.CfnOutput(this, 'ImportedAccessPointId', {
      value: this.imported.accessPointId,
    });
  }
}

const app = new core.App();

const source = new AccessPointSourceStack(app, 'S3FilesApSourceStack');
const consumer = new AccessPointConsumerStack(app, 'S3FilesApConsumerStack', {
  accessPointArn: source.accessPoint.accessPointArn,
});
consumer.addDependency(source);

const integ = new IntegTest(app, 'S3FilesAccessPointImportIntegTest', {
  testCases: [source, consumer],
});

// Without this the test only proves the stacks deploy. It would pass even if
// the ARN parse returned the wrong segment.
const describeAp = integ.assertions.awsApiCall('@aws-sdk/client-s3files', 'GetAccessPointCommand', {
  accessPointId: consumer.imported.accessPointId,
});

describeAp.expect(ExpectedResult.objectLike({
  rootDirectory: { path: '/data' },
}));

app.synth();
