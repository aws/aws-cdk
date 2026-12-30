import { PublicHostedZone } from 'aws-cdk-lib/aws-route53';
import { App, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import { AcmeCertificateAuthority, AcmeDomainPrevalidation, AcmeEndpoint, KeyAlgorithm } from 'aws-cdk-lib/aws-certificatemanager';

/**
 * In order to test this you need
 * to have a valid public hosted zone whose domain
 * can be pre-approved on the ACME endpoint.
 *
 * Stack verification steps:
 * 1. Fetch the EAB credentials of `ExternalAccountBinding` with
 *    `aws acm get-acme-external-account-binding-credentials --acme-external-account-binding-arn <arn>`.
 * 2. Register Certbot with the `EndpointUrl` of `AcmeEndpoint`, using the EAB key ID and MAC key.
 * 3. Request an EC P-384 certificate for the hosted zone domain:
 *    `certbot certonly --server <url> --eab-kid <id> --eab-hmac-key <key> --email <email>
 *    --key-type ecdsa --elliptic-curve secp384r1 --manual --manual-auth-hook /usr/bin/true -d <domain>`.
 *    The domain is pre-approved, so Certbot gets the certificate without a challenge.
 * 4. In CloudTrail, confirm that `acm-acme.amazonaws.com` called `AssumeRole` on the binding role and that the call succeeded.
 */
const hostedZoneId = process.env.CDK_INTEG_HOSTED_ZONE_ID ?? process.env.HOSTED_ZONE_ID;
if (!hostedZoneId) throw new Error('For this test you must provide your own HostedZoneId as an env var "HOSTED_ZONE_ID". See framework-integ/README.md for details.');
const hostedZoneName = process.env.CDK_INTEG_HOSTED_ZONE_NAME ?? process.env.HOSTED_ZONE_NAME;
if (!hostedZoneName) throw new Error('For this test you must provide your own HostedZoneName as an env var "HOSTED_ZONE_NAME". See framework-integ/README.md for details.');

const app = new App();
const stack = new Stack(app, 'integ-acme-endpoint');

const hostedZone = PublicHostedZone.fromHostedZoneAttributes(stack, 'HostedZone', {
  hostedZoneId,
  zoneName: hostedZoneName,
});

const endpoint = new AcmeEndpoint(stack, 'AcmeEndpoint', {
  certificateAuthority: AcmeCertificateAuthority.publicCa({
    allowedKeyAlgorithms: [KeyAlgorithm.EC_SECP384R1],
  }),
  contactRequired: true,
  certificateTags: { purpose: 'integ' },
  tags: { purpose: 'integ' },
  removalPolicy: RemovalPolicy.DESTROY,
});

const validation = endpoint.addDomainValidation('DomainValidation', {
  domainName: hostedZoneName,
  prevalidation: AcmeDomainPrevalidation.dns({
    hostedZone,
    allowExactDomain: true,
    allowSubdomains: true,
    allowWildcards: false,
  }),
  tags: { purpose: 'integ' },
});

const binding = endpoint.addExternalAccountBinding('ExternalAccountBinding', {
  expiration: Duration.days(1),
  tags: { purpose: 'integ' },
});

const minimalEndpoint = new AcmeEndpoint(stack, 'MinimalAcmeEndpoint', {
  removalPolicy: RemovalPolicy.DESTROY,
});

const minimalValidation = minimalEndpoint.addDomainValidation('MinimalDomainValidation', {
  domainName: hostedZoneName,
  prevalidation: AcmeDomainPrevalidation.dns({ hostedZone }),
});

const minimalBinding = minimalEndpoint.addExternalAccountBinding('MinimalExternalAccountBinding');

const integ = new IntegTest(app, 'integ-test', {
  testCases: [stack],
  diffAssets: true,
  enableLookups: true,
});

integ.assertions.awsApiCall('ACM', 'describeAcmeEndpoint', {
  AcmeEndpointArn: endpoint.acmeEndpointArn,
}).expect(ExpectedResult.objectLike({
  AcmeEndpoint: {
    Status: 'ACTIVE',
    AuthorizationBehavior: 'PRE_APPROVED',
    Contact: 'REQUIRED',
  },
}));

integ.assertions.awsApiCall('ACM', 'describeAcmeDomainValidation', {
  AcmeDomainValidationArn: validation.acmeDomainValidationArn,
}).expect(ExpectedResult.objectLike({
  AcmeDomainValidation: {
    DomainName: hostedZoneName,
    Status: 'VALID',
    PrevalidationType: 'DNS',
    PrevalidationDetails: {
      DnsPrevalidation: {
        HostedZoneId: hostedZoneId,
        DomainScope: {
          ExactDomain: 'ENABLED',
          Subdomains: 'ENABLED',
          Wildcards: 'DISABLED',
        },
      },
    },
  },
})).waitForAssertions({
  totalTimeout: Duration.minutes(5),
  interval: Duration.seconds(15),
});

integ.assertions.awsApiCall('ACM', 'describeAcmeExternalAccountBinding', {
  AcmeExternalAccountBindingArn: binding.acmeExternalAccountBindingArn,
}).expect(ExpectedResult.objectLike({
  ExternalAccountBinding: {
    AcmeEndpointArn: endpoint.acmeEndpointArn,
    RoleArn: binding.role!.roleRef.roleArn,
    ExpiresAt: Match.objectLike({}),
  },
}));

integ.assertions.awsApiCall('ACM', 'describeAcmeEndpoint', {
  AcmeEndpointArn: minimalEndpoint.acmeEndpointArn,
}).expect(ExpectedResult.objectLike({
  AcmeEndpoint: {
    Status: 'ACTIVE',
    Contact: 'REQUIRED',
  },
}));

integ.assertions.awsApiCall('ACM', 'describeAcmeDomainValidation', {
  AcmeDomainValidationArn: minimalValidation.acmeDomainValidationArn,
}).expect(ExpectedResult.objectLike({
  AcmeDomainValidation: {
    DomainName: hostedZoneName,
    PrevalidationDetails: {
      DnsPrevalidation: {
        DomainScope: {
          ExactDomain: 'ENABLED',
          Subdomains: 'DISABLED',
          Wildcards: 'DISABLED',
        },
      },
    },
  },
}));

integ.assertions.awsApiCall('ACM', 'describeAcmeExternalAccountBinding', {
  AcmeExternalAccountBindingArn: minimalBinding.acmeExternalAccountBindingArn,
}).expect(ExpectedResult.objectLike({
  ExternalAccountBinding: {
    AcmeEndpointArn: minimalEndpoint.acmeEndpointArn,
    RoleArn: minimalBinding.role!.roleRef.roleArn,
  },
}));

app.synth();
