import { App, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { Key } from 'aws-cdk-lib/aws-kms';
import { LogGroup } from 'aws-cdk-lib/aws-logs';
import * as cxapi from 'aws-cdk-lib/cx-api';

class LogGroupEncryptionKeyGrantStack extends Stack {
  public readonly logGroupName: string;
  public readonly keyArn: string;

  constructor(scope: App, id: string, props?: StackProps) {
    super(scope, id, props);

    const encryptionKey = new Key(this, 'Key', {
      removalPolicy: RemovalPolicy.DESTROY,
      pendingWindow: Duration.days(7),
    });

    // CloudWatch Logs rejects the log group unless the key policy allows the service to use the key.
    const logGroup = new LogGroup(this, 'LogGroup', {
      encryptionKey,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.logGroupName = logGroup.logGroupName;
    this.keyArn = encryptionKey.keyArn;
  }
}

const app = new App({
  context: { [cxapi.LOG_GROUP_GRANT_ENCRYPTION_KEY]: true },
});
const stack = new LogGroupEncryptionKeyGrantStack(app, 'aws-cdk-log-group-encryption-key-grant-integ');

const integ = new IntegTest(app, 'LogGroupEncryptionKeyGrantInteg', { testCases: [stack] });

integ.assertions
  .awsApiCall('CloudWatchLogs', 'describeLogGroups', {
    logGroupNamePrefix: stack.logGroupName,
  })
  .expect(ExpectedResult.objectLike({
    logGroups: Match.arrayWith([
      Match.objectLike({
        logGroupName: stack.logGroupName,
        kmsKeyId: stack.keyArn,
      }),
    ]),
  }));

app.synth();
