import { Match, Template } from '../../../../assertions';
import * as ecr from '../../../../aws-ecr';
import * as logs from '../../../../aws-logs';
import * as s3 from '../../../../aws-s3';
import * as cdk from '../../../../core';
import { Gateway } from '../../../lib/gateway/gateway';
import { LoggingDestination, LogType } from '../../../lib/runtime/observability';
import { Runtime } from '../../../lib/runtime/runtime';
import { AgentRuntimeArtifact } from '../../../lib/runtime/runtime-artifact';

describe('Gateway observability tests', () => {
  let stack: cdk.Stack;

  beforeEach(() => {
    const app = new cdk.App();
    stack = new cdk.Stack(app, 'GatewayObservabilityStack', {
      env: {
        account: '123456789012',
        region: 'us-east-1',
      },
    });
  });

  test('Should not create observability resources when not configured', () => {
    new Gateway(stack, 'Gateway', {});

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Logs::DeliverySource', 0);
    template.resourceCountIs('AWS::Logs::DeliveryDestination', 0);
    template.resourceCountIs('AWS::Logs::Delivery', 0);
    template.resourceCountIs('AWS::XRay::ResourcePolicy', 0);
    template.resourceCountIs('AWS::Logs::ResourcePolicy', 0);
  });

  test('Should configure tracing delivery with gateway ARN as source', () => {
    const gateway = new Gateway(stack, 'Gateway', {
      tracingEnabled: true,
    });

    const template = Template.fromStack(stack);
    const resolvedGatewayArn = stack.resolve(gateway.gatewayArn);

    template.hasResourceProperties('AWS::Logs::DeliverySource', {
      LogType: 'TRACES',
      ResourceArn: resolvedGatewayArn,
    });
    template.hasResourceProperties('AWS::Logs::DeliveryDestination', {
      DeliveryDestinationType: 'XRAY',
    });
    template.resourceCountIs('AWS::Logs::Delivery', 1);

    // The X-Ray resource policy is scoped to the gateway ARN
    const policies = template.findResources('AWS::XRay::ResourcePolicy');
    expect(Object.keys(policies)).toHaveLength(1);
    const policyDocument = JSON.stringify(Object.values(policies)[0].Properties.PolicyDocument);
    expect(policyDocument).toContain('xray:PutTraceSegments');
    expect(policyDocument).toContain('logs:LogGeneratingResourceArns');
    expect(policyDocument).toContain(JSON.stringify(resolvedGatewayArn));
  });

  test('Should configure application logs to CloudWatch Logs with gateway ARN as source', () => {
    const logGroup = new logs.LogGroup(stack, 'GatewayLogGroup');

    const gateway = new Gateway(stack, 'Gateway', {
      loggingConfigs: [
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
      ],
    });

    const template = Template.fromStack(stack);

    template.hasResourceProperties('AWS::Logs::DeliverySource', {
      LogType: 'APPLICATION_LOGS',
      ResourceArn: stack.resolve(gateway.gatewayArn),
    });
    template.hasResourceProperties('AWS::Logs::DeliveryDestination', {
      DeliveryDestinationType: 'CWL',
      DestinationResourceArn: stack.resolve(logGroup.logGroupArn),
    });
    template.resourceCountIs('AWS::Logs::Delivery', 1);
    template.resourceCountIs('AWS::Logs::ResourcePolicy', 1);
  });

  test('Should deliver application logs to several destinations from one source', () => {
    const logGroup = new logs.LogGroup(stack, 'GatewayLogGroup');
    const bucket = new s3.Bucket(stack, 'GatewayLogBucket');

    new Gateway(stack, 'Gateway', {
      loggingConfigs: [
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.s3(bucket),
        },
      ],
    });

    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::Logs::DeliverySource', 1);
    template.resourceCountIs('AWS::Logs::DeliveryDestination', 2);
    template.resourceCountIs('AWS::Logs::Delivery', 2);
    template.hasResourceProperties('AWS::Logs::DeliveryDestination', {
      DeliveryDestinationType: 'S3',
      DestinationResourceArn: stack.resolve(bucket.bucketArn),
    });
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Principal: { Service: 'delivery.logs.amazonaws.com' },
            Action: 's3:PutObject',
          }),
        ]),
      },
    });
  });

  test('Should reject USAGE_LOGS, which a gateway does not vend', () => {
    const logGroup = new logs.LogGroup(stack, 'GatewayLogGroup');

    expect(() => new Gateway(stack, 'Gateway', {
      loggingConfigs: [
        {
          logType: LogType.USAGE_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
      ],
    })).toThrow(/Gateway does not support USAGE_LOGS/);
  });

  test('Should not create delivery resource policies when manageDeliveryResourcePolicy is false', () => {
    const logGroup = new logs.LogGroup(stack, 'GatewayLogGroup', {
      logGroupName: '/aws/vendedlogs/bedrock-agentcore/gateway/my-gateway',
    });

    new Gateway(stack, 'Gateway', {
      tracingEnabled: true,
      loggingConfigs: [
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
      ],
      manageDeliveryResourcePolicy: false,
    });

    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::Logs::DeliverySource', 2);
    template.resourceCountIs('AWS::Logs::Delivery', 2);
    template.resourceCountIs('AWS::XRay::ResourcePolicy', 0);
    template.resourceCountIs('AWS::Logs::ResourcePolicy', 0);
  });

  test('Should share the stack resource policies between a gateway and a runtime', () => {
    const logGroup = new logs.LogGroup(stack, 'SharedLogGroup');
    const repository = new ecr.Repository(stack, 'TestRepository');

    new Gateway(stack, 'Gateway', {
      tracingEnabled: true,
      loggingConfigs: [
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
      ],
    });
    new Runtime(stack, 'Runtime', {
      runtimeName: 'observed_runtime',
      agentRuntimeArtifact: AgentRuntimeArtifact.fromEcrRepository(repository, 'latest'),
      tracingEnabled: true,
      loggingConfigs: [
        {
          logType: LogType.APPLICATION_LOGS,
          destination: LoggingDestination.cloudWatchLogs(logGroup),
        },
      ],
    });

    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::Logs::DeliverySource', 4);
    template.resourceCountIs('AWS::Logs::Delivery', 4);
    template.resourceCountIs('AWS::XRay::ResourcePolicy', 1);
    template.resourceCountIs('AWS::Logs::ResourcePolicy', 1);
  });
});
