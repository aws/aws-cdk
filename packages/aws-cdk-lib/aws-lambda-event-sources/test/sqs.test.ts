import { TestFunction } from './test-function';
import { Template } from '../../assertions';
import * as iam from '../../aws-iam';
import { Key } from '../../aws-kms';
import * as lambda from '../../aws-lambda';
import * as sqs from '../../aws-sqs';
import * as cdk from '../../core';
import { App } from '../../core';
import * as sources from '../lib';

/* eslint-disable @stylistic/quote-props */

describe('SQSEventSource', () => {
  test('defaults', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      'PolicyDocument': {
        'Statement': [
          {
            'Action': [
              'sqs:ReceiveMessage',
              'sqs:ChangeMessageVisibility',
              'sqs:GetQueueUrl',
              'sqs:DeleteMessage',
              'sqs:GetQueueAttributes',
            ],
            'Effect': 'Allow',
            'Resource': {
              'Fn::GetAtt': [
                'Q63C6E3AB',
                'Arn',
              ],
            },
          },
        ],
        'Version': '2012-10-17',
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'EventSourceArn': {
        'Fn::GetAtt': [
          'Q63C6E3AB',
          'Arn',
        ],
      },
      'FunctionName': {
        'Ref': 'Fn9270CBC0',
      },
    });
  });

  test('specific batch size', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 5,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'EventSourceArn': {
        'Fn::GetAtt': [
          'Q63C6E3AB',
          'Arn',
        ],
      },
      'FunctionName': {
        'Ref': 'Fn9270CBC0',
      },
      'BatchSize': 5,
    });
  });

  test('unresolved batch size', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');
    const batchSize : number = 500;

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: cdk.Lazy.number({
        produce() {
          return batchSize;
        },
      }),
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'BatchSize': 500,
    });
  });

  test('fails if batch size is < 1', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 0,
    }))).toThrow(/Maximum batch size must be between 1 and 10 inclusive \(given 0\) when batching window is not specified\./);
  });

  test('fails if batch size is > 10', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 11,
    }))).toThrow(/Maximum batch size must be between 1 and 10 inclusive \(given 11\) when batching window is not specified\./);
  });

  test('batch size is > 10 and batch window is defined', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 1000,
      maxBatchingWindow: cdk.Duration.minutes(5),
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'BatchSize': 1000,
      'MaximumBatchingWindowInSeconds': 300,
    });
  });

  test('fails if batch size is > 10000 and batch window is defined', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 11000,
      maxBatchingWindow: cdk.Duration.minutes(5),
    }))).toThrow(/Maximum batch size must be between 1 and 10000 inclusive/i);
  });

  test('specific batch window', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      maxBatchingWindow: cdk.Duration.minutes(5),
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'MaximumBatchingWindowInSeconds': 300,
    });
  });

  test('fails if batch window defined for FIFO queue without provisionedPollerConfig', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q', {
      fifo: true,
    });

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxBatchingWindow: cdk.Duration.minutes(5),
    }))).toThrow(/Batching window is not supported for FIFO queues without provisionedPollerConfig/);
  });

  test('allows batch window and batchSize up to 10000 for FIFO queue when provisionedPollerConfig is set', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q', {
      fifo: true,
    });

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 1000,
      maxBatchingWindow: cdk.Duration.seconds(5),
      provisionedPollerConfig: {
        minimumPollers: 2,
        maximumPollers: 10,
      },
    }));

    // THEN
    cdk.Validations.of(stack).acknowledge({
      id: 'CloudFormation-Validate::E3705',
      reason: 'BatchSize > 10 is supported for SQS FIFO queues when ProvisionedPollerConfig and MaximumBatchingWindowInSeconds are configured',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'BatchSize': 1000,
      'MaximumBatchingWindowInSeconds': 5,
      'ProvisionedPollerConfig': {
        'MinimumPollers': 2,
        'MaximumPollers': 10,
      },
    });
  });

  test('fails if batch window > 300 seconds for FIFO queue when provisionedPollerConfig is set', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q', {
      fifo: true,
    });

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxBatchingWindow: cdk.Duration.minutes(7),
      provisionedPollerConfig: {
        minimumPollers: 2,
        maximumPollers: 10,
      },
    }))).toThrow(/Maximum batching window must be 300 seconds or less/i);
  });

  test('fails if batchSize > 10000 for FIFO queue when provisionedPollerConfig is set', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q', {
      fifo: true,
    });

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 10001,
      maxBatchingWindow: cdk.Duration.seconds(5),
      provisionedPollerConfig: {
        minimumPollers: 2,
        maximumPollers: 10,
      },
    }))).toThrow(/Maximum batch size must be between 1 and 10000 inclusive/i);
  });

  test('fails if batchSize > 10 for FIFO queue with provisionedPollerConfig when maxBatchingWindow is not specified', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q', {
      fifo: true,
    });

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      batchSize: 50,
      provisionedPollerConfig: {
        minimumPollers: 2,
        maximumPollers: 10,
      },
    }))).toThrow(/Maximum batch size must be between 1 and 10 inclusive/i);
  });

  test('fails if batch window is > 5', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxBatchingWindow: cdk.Duration.minutes(7),
    }))).toThrow(/Maximum batching window must be 300 seconds or less/i);
  });

  test('contains eventSourceMappingId after lambda binding', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');
    const eventSource = new sources.SqsEventSource(q);

    // WHEN
    fn.addEventSource(eventSource);

    // THEN
    expect(eventSource.eventSourceMappingId).toBeDefined();
  });

  test('contains eventSourceMappingArn after lambda binding', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');
    const eventSource = new sources.SqsEventSource(q);

    // WHEN
    fn.addEventSource(eventSource);

    // THEN
    expect(eventSource.eventSourceMappingArn).toBeDefined();
  });

  test('eventSourceMappingId throws error before binding to lambda', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const q = new sqs.Queue(stack, 'Q');
    const eventSource = new sources.SqsEventSource(q);

    // WHEN/THEN
    expect(() => eventSource.eventSourceMappingId).toThrow(/SqsEventSource is not yet bound to an event source mapping/);
  });

  test('eventSourceMappingArn throws error before binding to lambda', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const q = new sqs.Queue(stack, 'Q');
    const eventSource = new sources.SqsEventSource(q);

    // WHEN/THEN
    expect(() => eventSource.eventSourceMappingArn).toThrow(/SqsEventSource is not yet bound to an event source mapping/);
  });

  test('event source disabled', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      enabled: false,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'Enabled': false,
    });
  });

  test('reportBatchItemFailures', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      reportBatchItemFailures: true,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'FunctionResponseTypes': ['ReportBatchItemFailures'],
    });
  });

  test('warning added if lambda function imported without role', () => {
    const app = new App();
    const stack = new cdk.Stack(app);
    const fn = lambda.Function.fromFunctionName(stack, 'Handler', 'testFunction');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q));
    const assembly = app.synth();

    const messages = assembly.getStackArtifact(stack.artifactId).messages;

    // THEN
    expect(messages.length).toEqual(1);
    expect(messages[0]).toMatchObject({
      level: 'warning',
      id: '/Default/Handler',
      entry: {
        data: expect.stringMatching(/Function 'Default\/Handler' was imported without an IAM role/),
      },
    });

    // THEN
    Template.fromStack(stack).resourceCountIs('AWS::Lambda::EventSourceMapping', 1);
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 0);
  });

  test('policy added to imported function role', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = lambda.Function.fromFunctionAttributes(stack, 'Handler', {
      functionArn: stack.formatArn({
        service: 'lambda',
        resource: 'function',
        resourceName: 'testFunction',
      }),
      role: iam.Role.fromRoleName(stack, 'Role', 'testFunctionRole'),
    });
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      'PolicyDocument': {
        'Statement': [
          {
            'Action': [
              'sqs:ReceiveMessage',
              'sqs:ChangeMessageVisibility',
              'sqs:GetQueueUrl',
              'sqs:DeleteMessage',
              'sqs:GetQueueAttributes',
            ],
            'Effect': 'Allow',
            'Resource': {
              'Fn::GetAtt': [
                'Q63C6E3AB',
                'Arn',
              ],
            },
          },
        ],
        'Version': '2012-10-17',
      },
      'Roles': ['testFunctionRole'],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'EventSourceArn': {
        'Fn::GetAtt': [
          'Q63C6E3AB',
          'Arn',
        ],
      },
      'FunctionName': {
        'Fn::Select': [
          6,
          {
            'Fn::Split': [
              ':',
              {
                'Fn::Join': [
                  '',
                  [
                    'arn:',
                    {
                      'Ref': 'AWS::Partition',
                    },
                    ':lambda:',
                    {
                      'Ref': 'AWS::Region',
                    },
                    ':',
                    {
                      'Ref': 'AWS::AccountId',
                    },
                    ':function/testFunction',
                  ],
                ],
              },
            ],
          },
        ],
      },
    });
  });

  test('adding filter criteria', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      filters: [
        lambda.FilterCriteria.filter({
          body: {
            id: lambda.FilterRule.exists(),
          },
        }),
      ],
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'FilterCriteria': {
        'Filters': [
          {
            'Pattern': '{"body":{"id":[{"exists":true}]}}',
          },
        ],
      },
    });
  });

  test('adding filter criteria encryption', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');
    const myKey = Key.fromKeyArn(
      stack,
      'SourceBucketEncryptionKey',
      'arn:aws:kms:us-east-1:123456789012:key/<key-id>',
    );

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      filters: [
        lambda.FilterCriteria.filter({
          body: {
            id: lambda.FilterRule.exists(),
          },
        }),
      ],
      filterEncryption: myKey,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'FilterCriteria': {
        'Filters': [
          {
            'Pattern': '{"body":{"id":[{"exists":true}]}}',
          },
        ],
      },
      KmsKeyArn: 'arn:aws:kms:us-east-1:123456789012:key/<key-id>',
    });
  });

  test('adding filter criteria encryption with stack key', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');
    const myKey = new Key(stack, 'fc-test-key-name', {
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      pendingWindow: cdk.Duration.days(7),
      description: 'KMS key for test fc encryption',
    });

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      filters: [
        lambda.FilterCriteria.filter({
          body: {
            id: lambda.FilterRule.exists(),
          },
        }),
      ],
      filterEncryption: myKey,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
      KeyPolicy: {
        Statement: [
          {
            Action: 'kms:*',
            Effect: 'Allow',
            Principal: {
              AWS: {
                'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::', { Ref: 'AWS::AccountId' }, ':root']],
              },
            },
            Resource: '*',
          },
          {
            Action: 'kms:Decrypt',
            Effect: 'Allow',
            Principal: {
              Service: 'lambda.amazonaws.com',
            },
            Resource: '*',
          },
        ],
      },
    });
  });

  test('fails if maxConcurrency < 2', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 1,
    }))).toThrow(/maxConcurrency must be between 2 and 1000 concurrent instances/);
  });

  test('adding maxConcurrency of 5', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 5,
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      ScalingConfig: { MaximumConcurrency: 5 },
    });
  });

  test('fails if maxConcurrency > 1001', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 1,
    }))).toThrow(/maxConcurrency must be between 2 and 1000 concurrent instances/);
  });

  test('adding maxConcurrency of 5', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 5,
      metricsConfig: {
        metrics: [],
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      ScalingConfig: { MaximumConcurrency: 5 },
      MetricsConfig: { Metrics: [] },
    });
  });

  test('adding maxConcurrency of 5', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 5,
      metricsConfig: {
        metrics: [lambda.MetricType.EVENT_COUNT],
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      ScalingConfig: { MaximumConcurrency: 5 },
      MetricsConfig: { Metrics: ['EventCount'] },
    });
  });

  test('adding provisionedPollerConfig', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN
    fn.addEventSource(new sources.SqsEventSource(q, {
      provisionedPollerConfig: {
        minimumPollers: 2,
        maximumPollers: 10,
      },
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      'ProvisionedPollerConfig': {
        'MinimumPollers': 2,
        'MaximumPollers': 10,
      },
    });
  });

  test.each([1, 201])('fails if minimumPollers for SQS is out of range (%i)', (minimumPollers) => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      provisionedPollerConfig: { minimumPollers },
    }))).toThrow(`Minimum provisioned pollers for SQS must be between 2 and 200 inclusive, got: ${minimumPollers}`);
  });

  test.each([1, 2001])('fails if maximumPollers for SQS is out of range (%i)', (maximumPollers) => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      provisionedPollerConfig: { maximumPollers },
    }))).toThrow(`Maximum provisioned pollers for SQS must be between 2 and 2000 inclusive, got: ${maximumPollers}`);
  });

  test.each([
    [10, 5],
    [200, 2],
  ])('fails if minimumPollers (%i) exceeds maximumPollers (%i) for SQS', (minimumPollers, maximumPollers) => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      provisionedPollerConfig: { minimumPollers, maximumPollers },
    }))).toThrow(`Minimum provisioned pollers must be less than or equal to maximum provisioned pollers, got: min=${minimumPollers}, max=${maximumPollers}`);
  });

  test('fails if provisionedPollerConfig and maxConcurrency are specified together', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const fn = new TestFunction(stack, 'Fn');
    const q = new sqs.Queue(stack, 'Q');

    // WHEN/THEN
    expect(() => fn.addEventSource(new sources.SqsEventSource(q, {
      maxConcurrency: 10,
      provisionedPollerConfig: { minimumPollers: 2, maximumPollers: 10 },
    }))).toThrow('provisionedPollerConfig and maxConcurrency are mutually exclusive — specify only one');
  });
});
