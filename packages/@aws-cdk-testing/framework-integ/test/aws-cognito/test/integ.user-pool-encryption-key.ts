import { App, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as integ from '@aws-cdk/integ-tests-alpha';

const app = new App();
const stack = new Stack(app, 'integ-user-pool-encryption-key');

const key = new kms.Key(stack, 'Key', {
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: Duration.days(7),
});

const userPool = new UserPool(stack, 'Pool', {
  encryptionKey: key,
  removalPolicy: RemovalPolicy.DESTROY,
});

const test = new integ.IntegTest(app, 'user-pool-encryption-key-test', {
  testCases: [stack],
});

// The full DescribeUserPool response exceeds the custom resource response size limit,
// so assert only the key ARN.
test.assertions.awsApiCall('CognitoIdentityServiceProvider', 'describeUserPool', {
  UserPoolId: userPool.userPoolId,
}).assertAtPath('UserPool.KeyConfiguration.KmsKeyArn', integ.ExpectedResult.stringLikeRegexp(key.keyId));

// Write and read user data to verify that Amazon Cognito can use the key.
const createUser = test.assertions.awsApiCall('CognitoIdentityServiceProvider', 'adminCreateUser', {
  UserPoolId: userPool.userPoolId,
  Username: 'integ-test-user',
  MessageAction: 'SUPPRESS',
});
createUser.expect(integ.ExpectedResult.objectLike({
  User: { Username: 'integ-test-user' },
}));

const getUser = test.assertions.awsApiCall('CognitoIdentityServiceProvider', 'adminGetUser', {
  UserPoolId: userPool.userPoolId,
  Username: 'integ-test-user',
});
getUser.expect(integ.ExpectedResult.objectLike({
  Username: 'integ-test-user',
}));

// Callers of the Amazon Cognito API need permissions to use the key through Amazon Cognito.
// All assertions share one provider, so adding the statement once covers both calls.
createUser.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['kms:Encrypt', 'kms:Decrypt', 'kms:ReEncrypt*', 'kms:GenerateDataKeyWithoutPlaintext'],
  Resource: [key.keyArn],
  Condition: {
    StringEquals: { 'kms:ViaService': `cognito-idp.${stack.region}.amazonaws.com` },
  },
});

createUser.next(getUser);

app.synth();
