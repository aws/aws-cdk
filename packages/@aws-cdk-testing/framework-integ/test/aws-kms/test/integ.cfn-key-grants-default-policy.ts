import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { CfnKey, KeyGrants } from 'aws-cdk-lib/aws-kms';

/*
 * Granting on a CfnKey without a key policy keeps the default account access to the key.
 */

const app = new App();
const stack = new Stack(app, 'aws-cdk-kms-cfn-key-grants-default-policy');

const key = new CfnKey(stack, 'Key', { pendingWindowInDays: 7 });
key.applyRemovalPolicy(RemovalPolicy.DESTROY);

KeyGrants.fromKey(key).decrypt(new ServicePrincipal('sns.amazonaws.com'));

const integ = new IntegTest(app, 'CfnKeyGrantsDefaultPolicyIntegTest', {
  testCases: [stack],
});

integ.assertions.awsApiCall('KMS', 'getKeyPolicy', { KeyId: key.ref, PolicyName: 'default' })
  .expect(ExpectedResult.objectLike({
    Policy: Match.serializedJson(Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Effect: 'Allow',
          Action: 'kms:*',
          Principal: { AWS: `arn:${stack.partition}:iam::${stack.account}:root` },
        }),
        Match.objectLike({
          Effect: 'Allow',
          Action: 'kms:Decrypt',
          Principal: { Service: 'sns.amazonaws.com' },
        }),
      ]),
    })),
  }));

app.synth();
