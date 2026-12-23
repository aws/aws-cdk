import * as iam from 'aws-cdk-lib/aws-iam';
import type { CfnResource } from 'aws-cdk-lib';
import { App, Size, Stack } from 'aws-cdk-lib';
import { Stream } from 'aws-cdk-lib/aws-kinesis';

const app = new App();
const stack = new Stack(app, 'integ-kinesis-stream');

const role = new iam.Role(stack, 'UserRole', {
  assumedBy: new iam.AccountRootPrincipal(),
});
// Suppress Security Guardian: this role intentionally trusts the account root
// so that the grant can be exercised from the test account
(role.node.defaultChild as CfnResource).addMetadata('guard', {
  SuppressedRules: ['IAM_ROLE_ROOT_PRINCIPAL_NEEDS_CONDITIONS'],
});

const stream = new Stream(stack, 'myStream', {
  maxRecordSize: Size.kibibytes(1536),
});

stream.grantReadWrite(role);

app.synth();
