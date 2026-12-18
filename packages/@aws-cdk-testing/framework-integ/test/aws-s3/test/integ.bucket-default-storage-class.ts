import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as s3 from 'aws-cdk-lib/aws-s3';

const app = new App();

const stack = new Stack(app, 'aws-cdk-s3-default-storage-class');

new s3.Bucket(stack, 'MyBucket', {
  defaultStorageClass: s3.BucketDefaultStorageClass.INTELLIGENT_TIERING,
  removalPolicy: RemovalPolicy.DESTROY,
});

new IntegTest(app, 'cdk-integ-bucket-default-storage-class', {
  testCases: [stack],
});

app.synth();
