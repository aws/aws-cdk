import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as cdk from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';

const app = new cdk.App();
const asgStack = new cdk.Stack(app, 'aws-cdk-autoscaling-deletion-protection');

const vpc = new ec2.Vpc(asgStack, 'VPC', { maxAzs: 1, restrictDefaultSecurityGroup: false });
const asg = new autoscaling.AutoScalingGroup(asgStack, 'FleetPreventAll', {
  autoScalingGroupName: 'test-asg-deletion-protection',
  vpc,
  minCapacity: 0,
  desiredCapacity: 0,
  maxCapacity: 0,
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
  machineImage: new ec2.AmazonLinuxImage({ generation: ec2.AmazonLinuxGeneration.AMAZON_LINUX_2 }),
  deletionProtection: autoscaling.DeletionProtection.PREVENT_ALL_DELETION,
});

const test = new integ.IntegTest(app, 'DeletionProtectionTest', {
  testCases: [asgStack],
});

// Check that the deployed group has the protection level set in the template
const describe = test.assertions.awsApiCall('AutoScaling', 'describeAutoScalingGroups', {
  AutoScalingGroupNames: [asg.autoScalingGroupName],
});
describe.expect(integ.ExpectedResult.objectLike({
  AutoScalingGroups: [
    integ.Match.objectLike({
      AutoScalingGroupName: asg.autoScalingGroupName,
      DeletionProtection: 'prevent-all-deletion',
    }),
  ],
}));

// Turn deletion protection off so that the stack can be deleted after the test
describe.next(test.assertions.awsApiCall('AutoScaling', 'updateAutoScalingGroup', {
  AutoScalingGroupName: asg.autoScalingGroupName,
  DeletionProtection: autoscaling.DeletionProtection.NONE,
}));

app.synth();
