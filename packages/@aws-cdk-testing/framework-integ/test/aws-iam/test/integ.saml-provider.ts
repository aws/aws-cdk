/// !cdk-integ saml*
import * as path from 'path';
import type { StackProps } from 'aws-cdk-lib';
import { App, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import type { Construct } from 'constructs';
import * as iam from 'aws-cdk-lib/aws-iam';

class TestStack extends Stack {
  public readonly roleWithStringEquals: iam.Role;
  public readonly roleWithRegionalAudience: iam.Role;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const provider = new iam.SamlProvider(this, 'Provider', {
      metadataDocument: iam.SamlMetadataDocument.fromFile(path.join(__dirname, 'saml-metadata-document.xml')),
    });

    new iam.Role(this, 'Role', {
      assumedBy: new iam.SamlConsolePrincipal(provider),
    });

    // StringEquals keys from the caller are kept next to the default SAML:aud
    this.roleWithStringEquals = new iam.Role(this, 'RoleWithStringEquals', {
      assumedBy: new iam.SamlConsolePrincipal(provider, {
        StringEquals: { 'SAML:sub': 'alice' },
      }),
    });

    // SAML:aud from the caller replaces the default sign-in URL
    this.roleWithRegionalAudience = new iam.Role(this, 'RoleWithRegionalAudience', {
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

/**
 * Matches a value in the URL-encoded trust policy that GetRole returns.
 * Escapes regex metacharacters in the value. IAM may or may not encode ':',
 * '/' and '"', so both forms are accepted.
 */
function encoded(value: string): string {
  return value
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:/g, '(%3A|:)')
    .replace(/\//g, '(%2F|/)')
    .replace(/"/g, '(%22|")');
}

const app = new App();
const stack = new TestStack(app, 'cdk-saml-provider');

const integ = new IntegTest(app, 'saml-provider-test', {
  testCases: [stack],
});

// The caller's SAML:sub is enforced together with the default audience
integ.assertions.awsApiCall('IAM', 'getRole', {
  RoleName: stack.roleWithStringEquals.roleName,
}).expect(ExpectedResult.objectLike({
  Role: {
    AssumeRolePolicyDocument: Match.stringLikeRegexp(
      `^(?=.*${encoded('"SAML:sub":"alice"')})(?=.*${encoded('"SAML:aud":"https://signin.aws.amazon.com/saml"')})`,
    ),
  },
}));

// The caller's Regional audience is in the trust policy. The region is a
// token, so it is kept out of encoded(), which would rewrite its characters.
integ.assertions.awsApiCall('IAM', 'getRole', {
  RoleName: stack.roleWithRegionalAudience.roleName,
}).expect(ExpectedResult.objectLike({
  Role: {
    AssumeRolePolicyDocument: Match.stringLikeRegexp(
      encoded('"https://') + stack.region + encoded('.signin.aws.amazon.com/saml"'),
    ),
  },
}));

app.synth();
