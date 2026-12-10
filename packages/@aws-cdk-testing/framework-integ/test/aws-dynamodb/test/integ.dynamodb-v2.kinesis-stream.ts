import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { ApproximateCreationDateTimePrecision, AttributeType, TableV2 } from 'aws-cdk-lib/aws-dynamodb';
import { Stream } from 'aws-cdk-lib/aws-kinesis';

const app = new App();
const stack = new Stack(app, 'aws-cdk-dynamodb-v2-kinesis-stream');

const stream = new Stream(stack, 'Stream', { removalPolicy: RemovalPolicy.DESTROY });

const table = new TableV2(stack, 'Table', {
  partitionKey: { name: 'pk', type: AttributeType.STRING },
  removalPolicy: RemovalPolicy.DESTROY,
  kinesisStreamSpecification: {
    stream,
    approximateCreationDateTimePrecision: ApproximateCreationDateTimePrecision.MILLISECOND,
  },
});

const integ = new IntegTest(app, 'dynamodb-v2-kinesis-stream-integ-test', {
  testCases: [stack],
  regions: ['us-east-1'],
});

integ.assertions.awsApiCall('DynamoDB', 'describeKinesisStreamingDestination', {
  TableName: table.tableName,
}).expect(ExpectedResult.objectLike({
  KinesisDataStreamDestinations: [
    {
      StreamArn: stream.streamArn,
      ApproximateCreationDateTimePrecision: 'MILLISECOND',
    },
  ],
}));

app.synth();
