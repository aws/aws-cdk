import { PublicHostedZone } from 'aws-cdk-lib/aws-route53';
import { App, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { ACM_DEFAULT_KEY_ALGORITHM_EC_PRIME256V1 } from 'aws-cdk-lib/cx-api';

/**
 * In order to test this you need
 * to have a valid public hosted zone that you can use
 * to request certificates for.
 *
 * With the feature flag enabled, a certificate without `keyAlgorithm`
 * must be requested with `KeyAlgorithm: EC_prime256v1`, and ACM must
 * issue it with that key algorithm.
 */
const hostedZoneId = process.env.CDK_INTEG_HOSTED_ZONE_ID ?? process.env.HOSTED_ZONE_ID;
if (!hostedZoneId) throw new Error('For this test you must provide your own HostedZoneId as an env var "HOSTED_ZONE_ID". See framework-integ/README.md for details.');
const hostedZoneName = process.env.CDK_INTEG_HOSTED_ZONE_NAME ?? process.env.HOSTED_ZONE_NAME;
if (!hostedZoneName) throw new Error('For this test you must provide your own HostedZoneName as an env var "HOSTED_ZONE_NAME". See framework-integ/README.md for details.');
const domainName = process.env.CDK_INTEG_DOMAIN_NAME ?? process.env.DOMAIN_NAME;
if (!domainName) throw new Error('For this test you must provide your own DomainName as an env var "DOMAIN_NAME". See framework-integ/README.md for details.');

const app = new App({
  postCliContext: {
    [ACM_DEFAULT_KEY_ALGORITHM_EC_PRIME256V1]: true,
  },
});
const stack = new Stack(app, 'integ-certificate-default-key-algorithm');
const hostedZone = PublicHostedZone.fromHostedZoneAttributes(stack, 'HostedZone', {
  hostedZoneId,
  zoneName: hostedZoneName,
});

// No keyAlgorithm: the feature flag above selects EC_prime256v1.
const certificate = new Certificate(stack, 'Certificate', {
  domainName,
  validation: CertificateValidation.fromDns(hostedZone),
});

const integ = new IntegTest(app, 'integ-test', {
  testCases: [stack],
  diffAssets: true,
  enableLookups: true,
});

// The CloudFormation property and the ACM API reference use an underscore
// (EC_prime256v1), but a real DescribeCertificate call returns the key
// algorithm with a hyphen (EC-prime256v1). This assertion passed against a
// deployed certificate when the snapshot was recorded.
integ.assertions.awsApiCall('ACM', 'describeCertificate', {
  CertificateArn: certificate.certificateArn,
}).expect(
  ExpectedResult.objectLike({
    Certificate: Match.objectLike({
      KeyAlgorithm: 'EC-prime256v1',
    }),
  }),
);

app.synth();
