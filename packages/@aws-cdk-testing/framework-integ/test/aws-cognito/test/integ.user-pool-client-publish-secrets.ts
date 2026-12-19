import { App, CfnOutput, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import { AccountRootPrincipal, Role } from 'aws-cdk-lib/aws-iam';

const app = new App({
  postCliContext: {
    // Lock in the default (strong) cross-stack references used by the assertions stack
    '@aws-cdk/core:defaultCrossStackReferences': 'strong',
  },
});
const stack = new Stack(app, 'integ-user-pool-client-publish-secrets');

const userPool = new UserPool(stack, 'Pool', {
  removalPolicy: RemovalPolicy.DESTROY,
});

const client = userPool.addClient('Client', {
  generateSecret: true,
  publishSecretsInAwsSecretsManager: true,
});

const role = new Role(stack, 'Role', {
  assumedBy: new AccountRootPrincipal(),
});
client.managedSecret!.grantRead(role);

new CfnOutput(stack, 'ManagedSecretArn', {
  value: client.managedSecret!.secretArn,
});

const integ = new IntegTest(app, 'integ-user-pool-client-publish-secrets-test', {
  testCases: [stack],
});

integ.assertions.awsApiCall('SecretsManager', 'describeSecret', {
  SecretId: client.managedSecret!.secretArn,
}).expect(ExpectedResult.objectLike({
  Name: `cognito-idp!${client.userPoolClientId}`,
}));

app.synth();
