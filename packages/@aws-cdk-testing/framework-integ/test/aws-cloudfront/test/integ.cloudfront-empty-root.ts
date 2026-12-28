
import * as cdk from 'aws-cdk-lib';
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
  defaultRootObject: '',
});

app.synth();
