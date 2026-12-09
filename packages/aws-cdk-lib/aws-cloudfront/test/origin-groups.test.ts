import { testDeprecated } from '@aws-cdk/cdk-build-tools';
import { Match, Template } from '../../assertions';
import * as s3 from '../../aws-s3';
import * as cdk from '../../core';
import { CloudFrontWebDistribution, FailoverStatusCode } from '../lib';

describe('origin group', () => {
  testDeprecated('Distribution with custom origin failover', () => {
    const stack = new cdk.Stack();

    new CloudFrontWebDistribution(stack, 'ADistribution', {
      originConfigs: [
        {
          customOriginSource: {
            domainName: 'myorigin.com',
            originHeaders: {
              'X-Custom-Header': 'somevalue',
            },
          },
          failoverCustomOriginSource: {
            domainName: 'myoriginfallback.com',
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
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        OriginGroups: {
          Items: [
            {
              FailoverCriteria: {
                StatusCodes: {
                  Items: [
                    500,
                    502,
                    503,
                    504,
                  ],
                  Quantity: 4,
                },
              },
              Id: 'OriginGroup1',
              Members: {
                Items: [
                  {
                    OriginId: 'origin1',
                  },
                  {
                    OriginId: 'originSecondary1',
                  },
                ],
                Quantity: 2,
              },
            },
          ],
          Quantity: 1,
        },
        Origins: [
          Match.objectLike({
            CustomOriginConfig: {
              HTTPPort: 80,
              HTTPSPort: 443,
              OriginKeepaliveTimeout: 5,
              OriginProtocolPolicy: 'https-only',
              OriginReadTimeout: 30,
              OriginSSLProtocols: [
                'TLSv1.2',
              ],
            },
            DomainName: 'myoriginfallback.com',
            Id: 'originSecondary1',
            OriginCustomHeaders: [
              {
                HeaderName: 'X-Custom-Header',
                HeaderValue: 'somevalue',
              },
            ],
          }),
          Match.objectLike({
            CustomOriginConfig: {
              HTTPPort: 80,
              HTTPSPort: 443,
              OriginKeepaliveTimeout: 5,
              OriginProtocolPolicy: 'https-only',
              OriginReadTimeout: 30,
              OriginSSLProtocols: [
                'TLSv1.2',
              ],
            },
            DomainName: 'myorigin.com',
            Id: 'origin1',
            OriginCustomHeaders: [
              {
                HeaderName: 'X-Custom-Header',
                HeaderValue: 'somevalue',
              },
            ],
          }),
        ],
      },
    });
  });

  test('Distribution with s3 origin failover', () => {
    const stack = new cdk.Stack();

    new CloudFrontWebDistribution(stack, 'ADistribution', {
      originConfigs: [
        {
          s3OriginSource: {
            s3BucketSource: s3.Bucket.fromBucketName(stack, 'aBucket', 'myoriginbucket'),
            originPath: '/',
            originHeaders: {
              myHeader: '42',
            },
          },
          failoverS3OriginSource: {
            s3BucketSource: s3.Bucket.fromBucketName(stack, 'aBucketFallback', 'myoriginbucketfallback'),
            originPath: '/somwhere',
            originHeaders: {
              myHeader2: '21',
            },
          },
          failoverCriteriaStatusCodes: [FailoverStatusCode.INTERNAL_SERVER_ERROR],
          behaviors: [
            {
              isDefaultBehavior: true,
            },
          ],
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        OriginGroups: {
          Items: [
            {
              FailoverCriteria: {
                StatusCodes: {
                  Items: [
                    500,
                  ],
                  Quantity: 1,
                },
              },
              Id: 'OriginGroup1',
              Members: {
                Items: [
                  {
                    OriginId: 'origin1',
                  },
                  {
                    OriginId: 'originSecondary1',
                  },
                ],
                Quantity: 2,
              },
            },
          ],
          Quantity: 1,
        },
        Origins: [
          Match.objectLike({
            DomainName: {
              'Fn::Join': [
                '',
                [
                  'myoriginbucketfallback.s3.',
                  {
                    Ref: 'AWS::Region',
                  },
                  '.',
                  {
                    Ref: 'AWS::URLSuffix',
                  },
                ],
              ],
            },
            Id: 'originSecondary1',
            OriginCustomHeaders: [
              {
                HeaderName: 'myHeader2',
                HeaderValue: '21',
              },
            ],
            OriginPath: '/somwhere',
            S3OriginConfig: {},
          }),
          Match.objectLike({
            DomainName: {
              'Fn::Join': [
                '',
                [
                  'myoriginbucket.s3.',
                  {
                    Ref: 'AWS::Region',
                  },
                  '.',
                  {
                    Ref: 'AWS::URLSuffix',
                  },
                ],
              ],
            },
            Id: 'origin1',
            OriginCustomHeaders: [
              {
                HeaderName: 'myHeader',
                HeaderValue: '42',
              },
            ],
            OriginPath: '/',
            S3OriginConfig: {},
          }),
        ],
      },
    });
  });
});
