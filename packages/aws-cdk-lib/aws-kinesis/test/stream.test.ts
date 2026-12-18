import { Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as kms from '../../aws-kms';
import { App, Duration, Size, Stack, CfnParameter, RemovalPolicy, CfnDeletionPolicy } from '../../core';
import { ShardLevelMetrics, Stream, StreamEncryption, StreamMode } from '../lib';

describe('Kinesis data streams', () => {
  describe('shard level metrics', () => {
    test('configure all shard level metrics', () => {
      const stack = new Stack();
      new Stream(stack, 'MyStream', {
        shardLevelMetrics: [ShardLevelMetrics.ALL],
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
        DesiredShardLevelMetrics: [
          'ALL',
        ],
      });
    });

    test('configure explicit shard level metrics', () => {
      const stack = new Stack();
      new Stream(stack, 'MyStream', {
        shardLevelMetrics: [
          ShardLevelMetrics.INCOMING_BYTES,
          ShardLevelMetrics.INCOMING_RECORDS,
          ShardLevelMetrics.ITERATOR_AGE_MILLISECONDS,
          ShardLevelMetrics.OUTGOING_BYTES,
          ShardLevelMetrics.OUTGOING_RECORDS,
          ShardLevelMetrics.WRITE_PROVISIONED_THROUGHPUT_EXCEEDED,
          ShardLevelMetrics.READ_PROVISIONED_THROUGHPUT_EXCEEDED,
        ],
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
        DesiredShardLevelMetrics: [
          'IncomingBytes',
          'IncomingRecords',
          'IteratorAgeMilliseconds',
          'OutgoingBytes',
          'OutgoingRecords',
          'WriteProvisionedThroughputExceeded',
          'ReadProvisionedThroughputExceeded',
        ],
      });
    });

    test('throw error for configuring both ALL and explicit metrics', () => {
      const stack = new Stack();
      expect(() => {
        new Stream(stack, 'MyStream', {
          shardLevelMetrics: [ShardLevelMetrics.ALL, ShardLevelMetrics.INCOMING_BYTES],
        });
      }).toThrow('`shardLevelMetrics` cannot include `ShardLevelMetrics.ALL` together with individual metrics, use either `ShardLevelMetrics.ALL` alone or specify individual metrics.');
    });

    test('throw error for configuring duplicate metrics', () => {
      const stack = new Stack();
      expect(() => {
        new Stream(stack, 'MyStream', {
          shardLevelMetrics: [
            ShardLevelMetrics.INCOMING_BYTES,
            ShardLevelMetrics.INCOMING_BYTES,
          ],
        });
      }).toThrow('shardLevelMetrics cannot contain duplicate items.');
    });
  });

  describe('max record size', () => {
    test.each<[Size, number]>([
      [Size.kibibytes(1024), 1024],
      [Size.kibibytes(1536), 1536],
      [Size.mebibytes(10), 10240],
    ])('configure max record size %s', (maxRecordSize, expected) => {
      const stack = new Stack();
      new Stream(stack, 'MyStream', {
        maxRecordSize,
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
        MaxRecordSizeInKiB: expected,
      });
    });

    test('max record size is not rendered when not specified', () => {
      const stack = new Stack();
      new Stream(stack, 'MyStream');

      Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
        MaxRecordSizeInKiB: Match.absent(),
      });
    });

    test.each([1023, 10241])('fails for max record size of %d KiB', (kibibytes) => {
      expect(() => {
        new Stream(new Stack(), 'MyStream', {
          maxRecordSize: Size.kibibytes(kibibytes),
        });
      }).toThrow(`maxRecordSize must be between 1024 and 10240 KiB. Received Size.kibibytes(${kibibytes})`);
    });

    test('fails for max record size that is not a whole number of kibibytes', () => {
      expect(() => {
        new Stream(new Stack(), 'MyStream', {
          maxRecordSize: Size.bytes(1500),
        });
      }).toThrow("'1500 bytes' cannot be converted into a whole number of kibibytes.");
    });

    test('fails for a fractional number of kibibytes', () => {
      expect(() => {
        new Stream(new Stack(), 'MyStream', {
          maxRecordSize: Size.kibibytes(1536.5),
        });
      }).toThrow('maxRecordSize must be a whole number of kibibytes. Received Size.kibibytes(1536.5)');
    });

    test('accepts if maxRecordSize is a Token', () => {
      const stack = new Stack();
      const parameter = new CfnParameter(stack, 'my-max-record-size', {
        type: 'Number',
        default: 10240,
        minValue: 1024,
        maxValue: 10240,
      });

      new Stream(stack, 'MyStream', {
        maxRecordSize: Size.kibibytes(parameter.valueAsNumber),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
        MaxRecordSizeInKiB: { Ref: 'mymaxrecordsize' },
      });
    });
  });

  test('default stream', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream');

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('multiple default streams only have one condition for encryption', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream');
    new Stream(stack, 'MyOtherStream');

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
        MyOtherStream86FCC9CE: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('stream from attributes', () => {
    const stack = new Stack();
    const s = Stream.fromStreamAttributes(stack, 'MyStream', {
      streamArn: 'arn:aws:kinesis:region:account-id:stream/stream-name',
    });

    expect(s.streamArn).toEqual('arn:aws:kinesis:region:account-id:stream/stream-name');
  }),

  test('sets account for imported stream env by fromStreamAttributes', () => {
    const stack = new Stack();
    const imported = Stream.fromStreamAttributes(stack, 'Imported', {
      streamArn: 'arn:aws:kinesis:us-west-2:999999999999:stream/imported-stream',
    });

    expect(imported.env.account).toEqual('999999999999');
  });

  test('sets region for imported stream env by fromStreamAttributes', () => {
    const stack = new Stack();
    const imported = Stream.fromStreamAttributes(stack, 'Imported', {
      streamArn: 'arn:aws:kinesis:us-west-2:999999999999:stream/imported-stream',
    });

    expect(imported.env.region).toEqual('us-west-2');
  });

  test('sets account for imported stream env by fromStreamArn', () => {
    const stack = new Stack();
    const imported = Stream.fromStreamArn(stack, 'Imported', 'arn:aws:kinesis:us-west-2:999999999999:stream/imported-stream');

    expect(imported.env.account).toEqual('999999999999');
  });

  test('sets region for imported stream env by fromStreamArn', () => {
    const stack = new Stack();
    const imported = Stream.fromStreamArn(stack, 'Imported', 'arn:aws:kinesis:us-west-2:123456789012:stream/imported-stream');

    expect(imported.env.region).toEqual('us-west-2');
  });

  test('uses explicit shard count', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream', {
      shardCount: 2,
    });

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 2,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('uses explicit retention period', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream', {
      retentionPeriod: Duration.hours(168),
    });

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 168,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('retention period must be between 24 and 8760 hours', () => {
    expect(() => {
      new Stream(new Stack(), 'MyStream', {
        retentionPeriod: Duration.hours(8761),
      });
    }).toThrow(/retentionPeriod must be between 24 and 8760 hours. Received 8761/);

    expect(() => {
      new Stream(new Stack(), 'MyStream', {
        retentionPeriod: Duration.hours(23),
      });
    }).toThrow(/retentionPeriod must be between 24 and 8760 hours. Received 23/);
  }),

  test('uses Kinesis master key if MANAGED encryption type is provided', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new Stream(stack, 'MyStream', {
      encryption: StreamEncryption.MANAGED,
    });

    // THEN
    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              EncryptionType: 'KMS',
              KeyId: 'alias/aws/kinesis',
            },
          },
        },
      },
    });
  }),

  test('encryption key cannot be supplied with UNENCRYPTED as the encryption type', () => {
    const stack = new Stack();
    const key = new kms.Key(stack, 'myKey');

    expect(() => {
      new Stream(stack, 'MyStream', {
        encryptionKey: key,
        encryption: StreamEncryption.UNENCRYPTED,
      });
    }).toThrow(/encryptionKey is specified, so 'encryption' must be set to KMS/);
  }),

  test('if a KMS key is supplied, infers KMS as the encryption type', () => {
    // GIVEN
    const stack = new Stack();
    const key = new kms.Key(stack, 'myKey');

    // WHEN
    new Stream(stack, 'myStream', {
      encryptionKey: key,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
      ShardCount: 1,
      RetentionPeriodHours: 24,
      StreamEncryption: {
        EncryptionType: 'KMS',
        KeyId: {
          'Fn::GetAtt': ['myKey441A1E73', 'Arn'],
        },
      },
    });
  }),

  test('auto-creates KMS key if encryption type is KMS but no key is provided', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream', {
      encryption: StreamEncryption.KMS,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
      Description: 'Created by Default/MyStream',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
      StreamEncryption: {
        EncryptionType: 'KMS',
        KeyId: stack.resolve(stream.encryptionKey?.keyArn),
      },
    });
  }),

  test('uses explicit KMS key if encryption type is KMS and a key is provided', () => {
    const stack = new Stack();
    const explicitKey = new kms.Key(stack, 'ExplicitKey', {
      description: 'Explicit Key',
    });
    new Stream(stack, 'MyStream', {
      encryption: StreamEncryption.KMS,
      encryptionKey: explicitKey,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::KMS::Key', {
      Description: 'Explicit Key',
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
      ShardCount: 1,
      RetentionPeriodHours: 24,
      StreamEncryption: {
        EncryptionType: 'KMS',
        KeyId: stack.resolve(explicitKey.keyArn),
      },
    });
  }),

  test('uses explicit provisioned streamMode', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream', {
      streamMode: StreamMode.PROVISIONED,
    });

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            RetentionPeriodHours: 24,
            ShardCount: 1,
            StreamModeDetails: {
              StreamMode: StreamMode.PROVISIONED,
            },
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  });

  test('uses explicit on-demand streamMode', () => {
    const stack = new Stack();
    new Stream(stack, 'MyStream', {
      streamMode: StreamMode.ON_DEMAND,
    });

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            RetentionPeriodHours: 24,
            StreamModeDetails: {
              StreamMode: StreamMode.ON_DEMAND,
            },
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  });

  test('throws when using shardCount with on-demand streamMode', () => {
    const stack = new Stack();

    expect(() => {
      new Stream(stack, 'MyStream', {
        shardCount: 2,
        streamMode: StreamMode.ON_DEMAND,
      });
    }).toThrow(`streamMode must be set to ${StreamMode.PROVISIONED} (default) when specifying shardCount`);
  });

  test('grantRead creates and attaches a policy with read only access to the principal', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream', {
      encryption: StreamEncryption.KMS,
    });
    const user = new iam.User(stack, 'MyUser');
    stream.grantRead(user);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{
          Action: 'kms:Decrypt',
          Effect: 'Allow',
          Resource: stack.resolve(stream.encryptionKey?.keyArn),
        }]),
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
      StreamEncryption: {
        KeyId: stack.resolve(stream.encryptionKey?.keyArn),
      },
    });
  });

  test('grantReadWrite creates and attaches a policy to the principal', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream', {
      encryption: StreamEncryption.KMS,
    });
    const user = new iam.User(stack, 'MyUser');
    stream.grantReadWrite(user);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{
          Action: ['kms:Decrypt', 'kms:Encrypt', 'kms:ReEncrypt*', 'kms:GenerateDataKey*'],
          Effect: 'Allow',
          Resource: stack.resolve(stream.encryptionKey?.keyArn),
        }]),
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::Stream', {
      StreamEncryption: {
        KeyId: stack.resolve(stream.encryptionKey?.keyArn),
      },
    });
  });

  test('grantRead creates and associates a policy with read only access to Stream', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream');
    const user = new iam.User(stack, 'MyUser');
    stream.grantRead(user);

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
        MyUserDC45028B: {
          Type: 'AWS::IAM::User',
        },
        MyUserDefaultPolicy7B897426: {
          Type: 'AWS::IAM::Policy',
          Properties: {
            PolicyDocument: {
              Statement: [
                {
                  Action: [
                    'kinesis:DescribeStreamSummary',
                    'kinesis:GetRecords',
                    'kinesis:GetShardIterator',
                    'kinesis:ListShards',
                    'kinesis:SubscribeToShard',
                    'kinesis:DescribeStream',
                    'kinesis:ListStreams',
                    'kinesis:DescribeStreamConsumer',
                  ],
                  Effect: 'Allow',
                  Resource: {
                    'Fn::GetAtt': ['MyStream5C050E93', 'Arn'],
                  },
                },
              ],
              Version: '2012-10-17',
            },
            PolicyName: 'MyUserDefaultPolicy7B897426',
            Users: [
              {
                Ref: 'MyUserDC45028B',
              },
            ],
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('grantWrite creates and attaches a policy with write only access to Stream', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream');
    const user = new iam.User(stack, 'MyUser');
    stream.grantWrite(user);

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
        MyUserDC45028B: {
          Type: 'AWS::IAM::User',
        },
        MyUserDefaultPolicy7B897426: {
          Type: 'AWS::IAM::Policy',
          Properties: {
            PolicyDocument: {
              Statement: [
                {
                  Action: ['kinesis:ListShards', 'kinesis:PutRecord', 'kinesis:PutRecords'],
                  Effect: 'Allow',
                  Resource: {
                    'Fn::GetAtt': ['MyStream5C050E93', 'Arn'],
                  },
                },
              ],
              Version: '2012-10-17',
            },
            PolicyName: 'MyUserDefaultPolicy7B897426',
            Users: [
              {
                Ref: 'MyUserDC45028B',
              },
            ],
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('grantReadWrite creates and attaches a policy with write only access to Stream', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream');
    const user = new iam.User(stack, 'MyUser');
    stream.grantReadWrite(user);

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
        MyUserDC45028B: {
          Type: 'AWS::IAM::User',
        },
        MyUserDefaultPolicy7B897426: {
          Type: 'AWS::IAM::Policy',
          Properties: {
            PolicyDocument: {
              Statement: [
                {
                  Action: [
                    'kinesis:DescribeStreamSummary',
                    'kinesis:GetRecords',
                    'kinesis:GetShardIterator',
                    'kinesis:ListShards',
                    'kinesis:SubscribeToShard',
                    'kinesis:DescribeStream',
                    'kinesis:ListStreams',
                    'kinesis:DescribeStreamConsumer',
                    'kinesis:PutRecord',
                    'kinesis:PutRecords',
                  ],
                  Effect: 'Allow',
                  Resource: {
                    'Fn::GetAtt': ['MyStream5C050E93', 'Arn'],
                  },
                },
              ],
              Version: '2012-10-17',
            },
            PolicyName: 'MyUserDefaultPolicy7B897426',
            Users: [
              {
                Ref: 'MyUserDC45028B',
              },
            ],
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  }),

  test('grant creates and attaches a policy to Stream which includes supplied permissions', () => {
    const stack = new Stack();
    const stream = new Stream(stack, 'MyStream');
    const user = new iam.User(stack, 'MyUser');
    stream.grant(user, 'kinesis:DescribeStream');

    Template.fromStack(stack).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
        MyUserDC45028B: {
          Type: 'AWS::IAM::User',
        },
        MyUserDefaultPolicy7B897426: {
          Type: 'AWS::IAM::Policy',
          Properties: {
            PolicyDocument: {
              Statement: [
                {
                  Action: 'kinesis:DescribeStream',
                  Effect: 'Allow',
                  Resource: {
                    'Fn::GetAtt': ['MyStream5C050E93', 'Arn'],
                  },
                },
              ],
              Version: '2012-10-17',
            },
            PolicyName: 'MyUserDefaultPolicy7B897426',
            Users: [
              {
                Ref: 'MyUserDC45028B',
              },
            ],
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
    Template.fromStack(stack).resourceCountIs('AWS::Kinesis::ResourcePolicy', 0);
  }),
  test('grant when stream/consumer and grantee are in different accounts', () => {
    const stackA = new Stack(undefined, 'StackA', { env: { account: '123456789012' } });
    const streamFromStackA = new Stream(stackA, 'Stream', {
      streamName: 'MyStream',
    });

    const stackB = new Stack(undefined, 'StackB', { env: { account: '234567890123' } });
    const roleFromStackB = new iam.Role(stackB, 'MyRole', {
      assumedBy: new iam.AccountPrincipal('234567890123'),
      roleName: 'MyRole',
    });

    streamFromStackA.grant(roleFromStackB, 'kinesis:GetRecords');

    Template.fromStack(stackA).hasResourceProperties('AWS::Kinesis::ResourcePolicy', {
      ResourceArn: stackA.resolve(streamFromStackA.streamArn),
      ResourcePolicy: {
        Version: '2012-10-17',
        Statement: [
          {
            Action: 'kinesis:GetRecords',
            Effect: 'Allow',
            Principal: {
              AWS: stackA.resolve(roleFromStackB.roleArn),
            },
            Resource: stackA.resolve(streamFromStackA.streamArn),
          },
        ],
      },
    });

    Template.fromStack(stackB).hasResourceProperties('AWS::IAM::Policy', {
      Roles: [stackB.resolve(roleFromStackB.roleName)],
      PolicyDocument: {
        Statement: Match.arrayWith([
          // stream read permissions
          {
            Action: 'kinesis:GetRecords',
            Effect: 'Allow',
            Resource: stackB.resolve(streamFromStackA.streamArn),
          },
        ]),
      },
    });
  }),

  test('cross-stack permissions - no encryption', () => {
    const app = new App();
    const stackA = new Stack(app, 'stackA');
    const streamFromStackA = new Stream(stackA, 'MyStream');

    const stackB = new Stack(app, 'stackB');
    const user = new iam.User(stackB, 'UserWhoNeedsAccess');
    streamFromStackA.grantRead(user);

    Template.fromStack(stackA).templateMatches({
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: 24,
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
      Outputs: {
        ExportsOutputFnGetAttMyStream5C050E93Arn4ABF30CD: {
          Value: {
            'Fn::GetAtt': ['MyStream5C050E93', 'Arn'],
          },
          Export: {
            Name: 'stackA:ExportsOutputFnGetAttMyStream5C050E93Arn4ABF30CD',
          },
        },
      },
    });
  }),

  test('cross stack permissions - with encryption', () => {
    const app = new App();
    const stackA = new Stack(app, 'stackA');
    const streamFromStackA = new Stream(stackA, 'MyStream', {
      encryption: StreamEncryption.KMS,
    });

    const stackB = new Stack(app, 'stackB');
    const user = new iam.User(stackB, 'UserWhoNeedsAccess');
    streamFromStackA.grantRead(user);

    Template.fromStack(stackB).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{
          Action: 'kms:Decrypt',
          Effect: 'Allow',
          Resource: {
            'Fn::ImportValue': 'stackA:ExportsOutputFnGetAttMyStreamKey76F3300EArn190947B4',
          },
        }]),
      },
    });
  });

  test('accepts if retentionPeriodHours is a Token', () => {
    const stack = new Stack();
    const parameter = new CfnParameter(stack, 'my-retention-period', {
      type: 'Number',
      default: 48,
      minValue: 24,
      maxValue: 8760,
    });

    new Stream(stack, 'MyStream', {
      retentionPeriod: Duration.hours(parameter.valueAsNumber),
    });

    Template.fromStack(stack).templateMatches({
      Parameters: {
        myretentionperiod: {
          Type: 'Number',
          Default: 48,
          MaxValue: 8760,
          MinValue: 24,
        },
      },
      Resources: {
        MyStream5C050E93: {
          Type: 'AWS::Kinesis::Stream',
          Properties: {
            ShardCount: 1,
            RetentionPeriodHours: {
              Ref: 'myretentionperiod',
            },
            StreamEncryption: {
              'Fn::If': [
                'AwsCdkKinesisEncryptedStreamsUnsupportedRegions',
                {
                  Ref: 'AWS::NoValue',
                },
                {
                  EncryptionType: 'KMS',
                  KeyId: 'alias/aws/kinesis',
                },
              ],
            },
          },
        },
      },
      Conditions: {
        AwsCdkKinesisEncryptedStreamsUnsupportedRegions: {
          'Fn::Or': [
            {

              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-north-1',
              ],
            },
            {
              'Fn::Equals': [
                {
                  Ref: 'AWS::Region',
                },
                'cn-northwest-1',
              ],
            },
          ],
        },
      },
    });
  });

  test('basic stream-level metrics (StreamName dimension only)', () => {
    // GIVEN
    const stack = new Stack();
    const fiveMinutes = {
      amount: 5,
      unit: {
        label: 'minutes',
        isoLabel: 'M',
        inMillis: 60000,
      },
    };

    // WHEN
    const stream = new Stream(stack, 'MyStream');

    // THEN
    // should resolve the basic metrics (source https://docs.aws.amazon.com/streams/latest/dev/monitoring-with-cloudwatch.html#kinesis-metrics-stream)
    expect(stack.resolve(stream.metricGetRecordsBytes())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Bytes',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricGetRecordsIteratorAgeMilliseconds())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.IteratorAgeMilliseconds',
      period: fiveMinutes,
      statistic: 'Maximum',
    });

    expect(stack.resolve(stream.metricGetRecordsLatency())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Latency',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricGetRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Records',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricGetRecordsSuccess())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Success',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricIncomingBytes())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'IncomingBytes',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricIncomingRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'IncomingRecords',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsBytes())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.Bytes',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsLatency())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.Latency',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsSuccess())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.Success',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsTotalRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.TotalRecords',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsSuccessfulRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.SuccessfulRecords',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsFailedRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.FailedRecords',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricPutRecordsThrottledRecords())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'PutRecords.ThrottledRecords',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricReadProvisionedThroughputExceeded())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'ReadProvisionedThroughputExceeded',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricWriteProvisionedThroughputExceeded())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'WriteProvisionedThroughputExceeded',
      period: fiveMinutes,
      statistic: 'Average',
    });
  });

  test('allow to overide metric options', () => {
    // GIVEN
    const stack = new Stack();
    const fiveMinutes = {
      amount: 5,
      unit: {
        label: 'minutes',
        isoLabel: 'M',
        inMillis: 60000,
      },
    };

    // WHEN
    const stream = new Stream(stack, 'MyStream');

    // THEN
    expect(stack.resolve(stream.metricGetRecordsBytes())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Bytes',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricGetRecordsBytes({
      period: Duration.minutes(1),
      statistic: 'Maximum',
    }))).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'GetRecords.Bytes',
      period: { ...fiveMinutes, amount: 1 },
      statistic: 'Maximum',
    });

    expect(stack.resolve(stream.metricIncomingBytes())).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'IncomingBytes',
      period: fiveMinutes,
      statistic: 'Average',
    });

    expect(stack.resolve(stream.metricIncomingBytes({
      period: Duration.minutes(1),
      statistic: 'Sum',
    }))).toEqual({
      dimensions: { StreamName: { Ref: 'MyStream5C050E93' } },
      namespace: 'AWS/Kinesis',
      metricName: 'IncomingBytes',
      period: { ...fiveMinutes, amount: 1 },
      statistic: 'Sum',
    });
  });

  test('with default removal policy', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new Stream(stack, 'Stream');

    // THEN
    Template.fromStack(stack).hasResource('AWS::Kinesis::Stream', {
      DeletionPolicy: CfnDeletionPolicy.RETAIN,
    });
  });

  test('with removal policy as DESTROY', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new Stream(stack, 'Stream', {
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // THEN
    Template.fromStack(stack).hasResource('AWS::Kinesis::Stream', {
      DeletionPolicy: CfnDeletionPolicy.DELETE,
    });
  });

  test('addToResourcePolicy will automatically create a policy for this stream', () => {
    // GIVEN
    const stack = new Stack();
    const stream = new Stream(stack, 'Stream', {});

    // WHEN
    stream.addToResourcePolicy(new iam.PolicyStatement({
      actions: ['kinesis:GetRecords'],
      principals: [new iam.AnyPrincipal()],
      resources: [stream.streamArn],
    }));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Kinesis::ResourcePolicy', {
      ResourceArn: stack.resolve(stream.streamArn),
      ResourcePolicy: {
        Version: '2012-10-17',
        Statement: [
          {
            Action: 'kinesis:GetRecords',
            Effect: 'Allow',
            Principal: { AWS: '*' },
            Resource: stack.resolve(stream.streamArn),
          },
        ],
      },
    });
  });
});
