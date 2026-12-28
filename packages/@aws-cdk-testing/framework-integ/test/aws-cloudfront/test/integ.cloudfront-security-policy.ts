/**
 * This test requires a valid ACM certificate in us-east-1.
 * CloudFront rejects certificates in PENDING_VALIDATION state,
 * so DNS validation against a real domain you control is needed.
 * Replace the certificate ARN and aliases below with your own values.
 */
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';

const app = new cdk.App();

const stack = new cdk.Stack(app, 'aws-cdk-cloudfront-custom');

new cloudfront.CloudFrontWebDistribution(stack, 'AnAmazingWebsiteProbably', {
  originConfigs: [
    {
      customOriginSource: {
        domainName: 'brelandm.a2z.com',
        originHeaders: {
          'X-Custom-Header': 'somevalue',
        },
      },
      behaviors: [
        {
          isDefaultBehavior: true,
        },
      ],
    },
  ],
  viewerCertificate: cloudfront.ViewerCertificate.fromAcmCertificate(
    acm.Certificate.fromCertificateArn(stack, 'AliasConfigurationCert', 'arn:aws:acm:us-east-1:1111111:certificate/11-3336f1-44483d-adc7-9cd375c5169d'),
    {
      aliases: ['test.test.com'],
      sslMethod: cloudfront.SSLMethod.SNI,
      securityPolicy: cloudfront.SecurityPolicyProtocol.TLS_V1,
    },
  ),
});

app.synth();
