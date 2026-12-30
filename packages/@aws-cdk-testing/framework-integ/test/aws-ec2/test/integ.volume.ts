import * as cdk from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { EC2_RESTRICT_DEFAULT_SECURITY_GROUP } from 'aws-cdk-lib/cx-api';

const app = new cdk.App();

const stack = new cdk.Stack(app, 'aws-cdk-ec2-volume-1');
stack.node.setContext(EC2_RESTRICT_DEFAULT_SECURITY_GROUP, false);

new ec2.Volume(stack, 'TestVolume', {
  availabilityZone: stack.availabilityZones[0],
  size: cdk.Size.gibibytes(1),
  volumeType: ec2.EbsDeviceVolumeType.GP3,
  throughput: 200,
});

// 3,000 IOPS is the gp3 baseline for every size, also where it exceeds 500 IOPS/GiB
new ec2.Volume(stack, 'SmallVolumeWithBaselineIops', {
  availabilityZone: stack.availabilityZones[0],
  size: cdk.Size.gibibytes(1),
  volumeType: ec2.EbsDeviceVolumeType.GP3,
  iops: 3000,
});

new integ.IntegTest(app, 'VolumeTest', {
  testCases: [stack],
});

app.synth();
