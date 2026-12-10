import type { StackProps } from 'aws-cdk-lib';
import { App, Stack } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import type { Construct } from 'constructs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ses from 'aws-cdk-lib/aws-ses';

class TestStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const role = new iam.Role(this, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });

    const configurationSet = new ses.ConfigurationSet(this, 'ConfigurationSet');

    const emailIdentity = new ses.EmailIdentity(this, 'EmailIdentity', {
      identity: ses.Identity.email('sender@cdk.dev'),
      configurationSet,
    });

    // Grants the send actions on both the identity and its configuration set
    emailIdentity.grantSendEmail(role);
  }
}

const app = new App();

new integ.IntegTest(app, 'EmailIdentityConfigurationSetGrantInteg', {
  testCases: [new TestStack(app, 'cdk-ses-email-identity-configuration-set-grant-integ')],
});

app.synth();
