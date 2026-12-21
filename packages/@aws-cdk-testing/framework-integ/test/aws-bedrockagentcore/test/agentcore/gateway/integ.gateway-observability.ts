/**
 * Integration test for Bedrock AgentCore Gateway observability configuration
 * This test creates a gateway with tracing and application logs enabled
 */

/// !cdk-integ aws-cdk-bedrock-agentcore-gateway-observability

import * as integ from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as firehose from 'aws-cdk-lib/aws-kinesisfirehose';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as agentcore from 'aws-cdk-lib/aws-bedrockagentcore';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-bedrock-agentcore-gateway-observability');

const logGroup = new logs.LogGroup(stack, 'GatewayLogGroup', {
  removalPolicy: cdk.RemovalPolicy.DESTROY,
});

const logBucket = new s3.Bucket(stack, 'GatewayLogBucket', {
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

const firehoseStream = new firehose.DeliveryStream(stack, 'GatewayLogStream', {
  destination: new firehose.S3Bucket(logBucket, {
    dataOutputPrefix: 'firehose-logs/',
  }),
  encryption: firehose.StreamEncryption.awsOwnedKey(),
});

// Gateway with X-Ray tracing and APPLICATION_LOGS to all 3 destinations
const gateway = new agentcore.Gateway(stack, 'ObservabilityGateway', {
  gatewayName: 'integ-observability-gateway',
  description: 'Gateway with observability configuration',
  tracingEnabled: true,
  loggingConfigs: [
    {
      logType: agentcore.LogType.APPLICATION_LOGS,
      destination: agentcore.LoggingDestination.cloudWatchLogs(logGroup),
    },
    {
      logType: agentcore.LogType.APPLICATION_LOGS,
      destination: agentcore.LoggingDestination.s3(logBucket),
    },
    {
      logType: agentcore.LogType.APPLICATION_LOGS,
      destination: agentcore.LoggingDestination.firehose(firehoseStream),
    },
  ],
});

new cdk.CfnOutput(stack, 'GatewayArn', {
  value: gateway.gatewayArn,
  description: 'Gateway ARN',
});

new integ.IntegTest(app, 'BedrockAgentCoreGatewayObservabilityTest', {
  testCases: [stack],
});

app.synth();
