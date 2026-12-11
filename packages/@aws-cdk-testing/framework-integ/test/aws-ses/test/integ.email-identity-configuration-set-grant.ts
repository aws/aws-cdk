import type { StackProps } from 'aws-cdk-lib';
import { App, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import type { Construct } from 'constructs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ses from 'aws-cdk-lib/aws-ses';

class TestStack extends Stack {
  public readonly role: iam.Role;
  public readonly emailIdentityArn: string;
  public readonly configurationSetArn: string;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    this.role = new iam.Role(this, 'Role', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });

    const configurationSet = new ses.ConfigurationSet(this, 'ConfigurationSet');

    const emailIdentity = new ses.EmailIdentity(this, 'EmailIdentity', {
      identity: ses.Identity.email('sender@cdk.dev'),
      configurationSet,
    });

    // Grants the send actions on both the identity and its configuration set
    emailIdentity.grantSendEmail(this.role);

    this.emailIdentityArn = emailIdentity.emailIdentityArn;
    this.configurationSetArn = this.formatArn({
      service: 'ses',
      resource: 'configuration-set',
      resourceName: configurationSet.configurationSetName,
    });
  }
}

const app = new App();
const stack = new TestStack(app, 'cdk-ses-email-identity-configuration-set-grant-integ');

const integ = new IntegTest(app, 'EmailIdentityConfigurationSetGrantInteg', {
  testCases: [stack],
});

// The role's policy allows both send actions on the identity and on its configuration set
for (const resourceArn of [stack.emailIdentityArn, stack.configurationSetArn]) {
  integ.assertions
    .awsApiCall('IAM', 'simulatePrincipalPolicy', {
      PolicySourceArn: stack.role.roleArn,
      ActionNames: ['ses:SendEmail', 'ses:SendRawEmail'],
      ResourceArns: [resourceArn],
    })
    .expect(ExpectedResult.objectLike({
      EvaluationResults: Match.arrayWith([
        Match.objectLike({ EvalActionName: 'ses:SendEmail', EvalDecision: 'allowed' }),
        Match.objectLike({ EvalActionName: 'ses:SendRawEmail', EvalDecision: 'allowed' }),
      ]),
    }));
}

app.synth();
