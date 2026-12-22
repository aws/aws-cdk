/// !cdk-integ saml*
import * as path from 'path';
import type { StackProps } from 'aws-cdk-lib';
import { App, Stack } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import type { Construct } from 'constructs';
import * as iam from 'aws-cdk-lib/aws-iam';

class TestStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const provider = new iam.SamlProvider(this, 'Provider', {
      metadataDocument: iam.SamlMetadataDocument.fromFile(path.join(__dirname, 'saml-metadata-document.xml')),
    });

    new iam.Role(this, 'Role', {
      assumedBy: new iam.SamlConsolePrincipal(provider),
    });

    // StringEquals keys from the caller are kept next to the default SAML:aud
    new iam.Role(this, 'RoleWithStringEquals', {
      assumedBy: new iam.SamlConsolePrincipal(provider, {
        StringEquals: { 'SAML:sub': 'alice' },
      }),
    });

    // SAML:aud from the caller replaces the default sign-in URL
    new iam.Role(this, 'RoleWithRegionalAudience', {
      assumedBy: new iam.SamlConsolePrincipal(provider, {
        StringEquals: {
          'SAML:aud': [
            `https://${this.region}.signin.aws.amazon.com/saml`,
            'https://signin.aws.amazon.com/saml',
          ],
        },
      }),
    });
  }
}

const app = new App();

new IntegTest(app, 'saml-provider-test', {
  testCases: [new TestStack(app, 'cdk-saml-provider')],
});

app.synth();
