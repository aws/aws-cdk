import { addLambdaPermission } from './util';
import * as events from '../../aws-events';
import * as iam from '../../aws-iam';
import type * as lambda from '../../aws-lambda';
import { Annotations, Duration, FeatureFlags, Token } from '../../core';
import { AwsApiFunction, AwsApiSingletonFunction } from '../../custom-resource-handlers/dist/aws-events-targets/aws-api-provider.generated';
import * as metadata from '../../custom-resources/lib/helpers-internal/sdk-v3-metadata.json';
import * as cxapi from '../../cx-api';

type AwsSdkMetadataItem = { iamPrefix: string };
/**
 * AWS SDK service metadata.
 */
export type AwsSdkMetadata = {[key: string]: AwsSdkMetadataItem | {}};

const awsSdkMetadata: AwsSdkMetadata = metadata;

/**
 * Rule target input for an AwsApi target.
 */
export interface AwsApiInput {
  /**
   * The service to call
   *
   * @see https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/index.html
   */
  readonly service: string;

  /**
   * The service action to call
   *
   * @see https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/index.html
   */
  readonly action: string;

  /**
   * The parameters for the service action
   *
   * @see https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/index.html
   *
   * @default - no parameters
   */
  readonly parameters?: any;

  /**
   * The regex pattern to use to catch API errors. The `code` property of the
   * `Error` object will be tested against this pattern. If there is a match an
   * error will not be thrown.
   *
   * @default - do not catch errors
   */
  readonly catchErrorPattern?: string;

  /**
   * API version to use for the service
   *
   * @deprecated the handler code was migrated to AWS SDK for JavaScript v3, which does not support this feature anymore
   */
  readonly apiVersion?: string;
}

/**
 * Properties for an AwsApi target.
 */
export interface AwsApiProps extends AwsApiInput {
  /**
   * The IAM policy statement to allow the API call. Use only if
   * resource restriction is needed.
   *
   * @default - extract the permission from the API call
   */
  readonly policyStatement?: iam.PolicyStatement;
}

/**
 * Use an AWS Lambda function that makes API calls as an event rule target.
 */
export class AwsApi implements events.IRuleTarget {
  constructor(private readonly props: AwsApiProps) {}

  /**
   * Returns a RuleTarget that can be used to trigger this AwsApi as a
   * result from an EventBridge event.
   */
  public bind(rule: events.IRuleRef, id?: string): events.RuleTargetConfig {
    const handlerId = `${rule.node.id}${id}Handler`;
    const dedicatedFunction = FeatureFlags.of(rule as events.Rule).isEnabled(
      cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION,
    );

    let handler: lambda.IFunction;
    if (dedicatedFunction) {
      // Each target gets its own handler function and execution role. The role only
      // holds this target's permission, only this target's rule can invoke the
      // function, and the function only makes this target's call (see
      // allowedCallEnvironment).
      handler = new AwsApiFunction(rule as events.Rule, handlerId, {
        timeout: Duration.seconds(60),
        memorySize: 256,
        environment: allowedCallEnvironment(this.props.service, this.props.action),
      });
    } else {
      // Legacy behaviour: all AwsApi targets in the stack share one function and one
      // execution role, and that role collects every target's permission. Kept for
      // existing stacks; enable the feature flag to give each target its own
      // function and role.
      Annotations.of(rule as events.Rule).addWarningV2(
        '@aws-cdk/aws-events-targets:awsApiSharedFunction',
        `The feature flag '${cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION}' is set to false, so AwsApi targets in this ` +
        'stack share one Lambda function and one execution role that holds every target\'s permission. ' +
        'Remove the flag or set it to true to give each target its own function and role.',
      );
      handler = new AwsApiSingletonFunction(rule as events.Rule, handlerId, {
        timeout: Duration.seconds(60),
        memorySize: 256,
        uuid: 'b4cf1abd-4e4f-4bc6-9944-1af7ccd9ec37',
        lambdaPurpose: 'AWS',
      });
    }

    checkServiceExists(this.props.service, handler);

    if (this.props.policyStatement) {
      handler.addToRolePolicy(this.props.policyStatement);
    } else {
      handler.addToRolePolicy(new iam.PolicyStatement({
        actions: [awsSdkToIamAction(this.props.service, this.props.action)],
        resources: ['*'],
      }));
    }

    // Allow handler to be called from rule
    addLambdaPermission(rule, handler);

    const input: AwsApiInput = {
      service: this.props.service,
      action: this.props.action,
      parameters: this.props.parameters,
      catchErrorPattern: this.props.catchErrorPattern,
      apiVersion: this.props.apiVersion,
    };

    return {
      arn: handler.functionArn,
      input: events.RuleTargetInput.fromObject(input),
      targetResource: handler,
    };
  }
}

/**
 * Check if the given service exists in the AWS SDK. If not, a warning will be raised.
 * @param service - Service name
 */
function checkServiceExists(service: string, handler: lambda.IFunction) {
  const sdkService = awsSdkMetadata[service.toLowerCase()];
  if (!sdkService) {
    Annotations.of(handler).addWarningV2(`@aws-cdk/aws-events-targets:${service}DoesNotExist`, `Service ${service} does not exist in the AWS SDK. Check the list of available \
services and actions from https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/index.html`);
  }
}

/**
 * Transform SDK service/action to IAM action using metadata from aws-sdk module.
 */
function awsSdkToIamAction(service: string, action: string): string {
  const srv = service.toLowerCase();
  const iamService = (awsSdkMetadata[srv] as AwsSdkMetadataItem).iamPrefix || srv;
  const iamAction = action.charAt(0).toUpperCase() + action.slice(1);
  return `${iamService}:${iamAction}`;
}

/**
 * Pins the handler to the single AWS API call this target defines.
 *
 * The construct passes the configured service and action to the handler as the
 * ALLOWED_SERVICE and ALLOWED_ACTION environment variables, and the handler
 * rejects any invocation that asks for a different service or action. A value
 * that is only known at deploy time (a token) cannot be pinned at synth time, so
 * it is left unset; the per-target execution role still limits what that handler
 * can do.
 */
function allowedCallEnvironment(service: string, action: string): Record<string, string> | undefined {
  const env: Record<string, string> = {};
  if (!Token.isUnresolved(service)) {
    env.ALLOWED_SERVICE = service;
  }
  if (!Token.isUnresolved(action)) {
    env.ALLOWED_ACTION = action;
  }
  return Object.keys(env).length > 0 ? env : undefined;
}
