import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cxapi from 'aws-cdk-lib/cx-api';

// The feature flag is disabled on purpose: a log bucket with ACLs disabled must
// use a bucket policy for log delivery even without the flag.
const app = new cdk.App({
  postCliContext: {
    [cxapi.S3_SERVER_ACCESS_LOGS_USE_BUCKET_POLICY]: false,
  },
});

const stack = new cdk.Stack(app, 'aws-cdk-s3-access-logs-bucket-owner-enforced');

const accessLogBucket = new s3.Bucket(stack, 'AccessLogsBucket', {
  objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const bucket = new s3.Bucket(stack, 'Bucket', {
  serverAccessLogsBucket: accessLogBucket,
  serverAccessLogsPrefix: 'example',
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const test = new integ.IntegTest(app, 'AccessLogsBucketOwnerEnforcedTest', {
  testCases: [stack],
});

test.assertions.awsApiCall('S3', 'getBucketLogging', {
  Bucket: bucket.bucketName,
}).expect(integ.ExpectedResult.objectLike({
  LoggingEnabled: {
    TargetBucket: accessLogBucket.bucketName,
    TargetPrefix: 'example',
  },
}));

app.synth();
