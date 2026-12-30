import { App, Duration, RemovalPolicy, Stack, Token } from 'aws-cdk-lib';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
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

// Callers of the Amazon Cognito API need permissions to use the key through Amazon Cognito,
// which grant() adds. All assertions share one provider, so one grant covers both calls.
const assertionRole = iam.Role.fromRoleArn(createUser.provider, 'Role', Token.asString(createUser.provider.handlerRoleArn));
userPool.grant(assertionRole, 'cognito-idp:AdminCreateUser', 'cognito-idp:AdminGetUser').applyBefore(createUser);

createUser.next(getUser);

app.synth();
