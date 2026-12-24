import * as path from 'path';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';

/**
 * A `BucketDeployment` whose destination bucket is in another region than its handler.
 *
 * The handler's S3 client follows region redirects by sending a request again after S3
 * answers it from the wrong region with a 301. A streamed upload cannot be sent again,
 * because the first attempt has already consumed its body, so before the handler addressed
 * each destination bucket in its own region every such upload failed with "Unable to
 * calculate hash for flowing readable stream".
 *
 * Both upload paths stream: an object deployed whole (`extract: false`), and the entries of
 * an extracted archive.
 */
const HANDLER_REGION = 'us-east-1';
const BUCKET_REGION = 'us-west-2';

const app = new cdk.App({
  postCliContext: {
    // Use a CDK-managed log group for the deployment Lambda so it is deleted on stack teardown,
    // rather than an implicitly-created one that would be orphaned on the account after cleanup.
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': true,
    // The Node.js handler is the one whose uploads stream; pin it rather than depend on the
    // recommended flags the test happens to be run with.
    '@aws-cdk/aws-s3-deployment:modernResource': true,
  },
});

const bucketStack = new cdk.Stack(app, 'bucket-deployment-cross-region-bucket', {
  env: { region: BUCKET_REGION },
  crossRegionReferences: true,
});
const bucket = new s3.Bucket(bucketStack, 'Destination', {
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  autoDeleteObjects: true, // needed for integration test cleanup
});

const deploymentStack = new cdk.Stack(app, 'bucket-deployment-cross-region-deployment', {
  env: { region: HANDLER_REGION },
  crossRegionReferences: true,
});

new s3deploy.BucketDeployment(deploymentStack, 'DeployWhole', {
  sources: [s3deploy.Source.asset(path.join(__dirname, 'my-website'))],
  destinationBucket: bucket,
  destinationKeyPrefix: 'whole/',
  extract: false,
  retainOnDelete: false,
});

new s3deploy.BucketDeployment(deploymentStack, 'DeployExtracted', {
  sources: [s3deploy.Source.asset(path.join(__dirname, 'my-website'))],
  destinationBucket: bucket,
  destinationKeyPrefix: 'extracted/',
  retainOnDelete: false,
});

const integTest = new integ.IntegTest(app, 'integ-test-bucket-deployment-cross-region', {
  testCases: [bucketStack, deploymentStack],
  // The assertions talk to the bucket from its own region, so that they do not depend on
  // the redirect handling this test is about.
  assertionStack: new cdk.Stack(app, 'bucket-deployment-cross-region-assertions', {
    env: { region: BUCKET_REGION },
  }),
  diffAssets: true,
});

// The auto-derived policy actions would be the non-existent `s3:ListObjectsV2` and
// `s3:HeadObject`, so grant the permissions those calls actually need. The assertion calls
// share one provider, so granting through any of them covers all of them.
const listWhole = integTest.assertions.awsApiCall('S3', 'listObjectsV2', {
  Bucket: bucket.bucketName,
  Prefix: 'whole/',
});
listWhole.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['s3:ListBucket'],
  Resource: [bucket.bucketArn],
});
listWhole.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['s3:GetObject'],
  Resource: [bucket.arnForObjects('*')],
});

// The archive deployed whole is the only object under its prefix.
listWhole.expect(integ.ExpectedResult.objectLike({ KeyCount: 1 }));

// The extracted archive's entries arrived.
integTest.assertions.awsApiCall('S3', 'headObject', {
  Bucket: bucket.bucketName,
  Key: 'extracted/index.html',
}).expect(integ.ExpectedResult.objectLike({ ContentType: 'text/html' }));

integTest.assertions.awsApiCall('S3', 'headObject', {
  Bucket: bucket.bucketName,
  Key: 'extracted/rabir2v.gif',
}).expect(integ.ExpectedResult.objectLike({ ContentType: 'image/gif' }));

app.synth();
