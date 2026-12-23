import type { Construct } from 'constructs';
import * as iam from '../../../aws-iam';
import type { IFunction } from '../../../aws-lambda';
import * as sfn from '../../../aws-stepfunctions';
import { Annotations, FeatureFlags, Token, Duration, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { CrossRegionAwsSdkFunction, CrossRegionAwsSdkSingletonFunction } from '../../../custom-resource-handlers/dist/aws-stepfunctions-tasks/cross-region-aws-sdk-provider.generated';
import * as cxapi from '../../../cx-api';
import { integrationResourceArn, isJsonPathOrJsonataExpression } from '../private/task-utils';

/**
 * Credentials the Lambda handler uses to assume a role for the AWS SDK call.
 */
export interface CallAwsServiceCrossRegionSdkCredentials {
  /**
   * The role the Lambda handler assumes to make the AWS SDK call.
   */
  readonly role: sfn.TaskRole;
}

interface CallAwsServiceCrossRegionOptions {
  /**
   * The AWS service to call in AWS SDK for JavaScript v3 format.
   *
   * @see https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/
   * @example 's3'
   */
  readonly service: string;

  /**
   * The API action to call.
   *
   * Use camelCase.
   */
  readonly action: string;

  /**
   * Parameters for the API action call in AWS SDK for JavaScript v3 format.
   *
   * @default - no parameters
   */
  readonly parameters?: { [key: string]: any };

  /**
   * The resources for the IAM statement that will be added to the Lambda
   * function role's policy to allow the state machine to make the API call.
   *
   * This statement is always added to the Lambda function's own execution role,
   * even when `awsSdkCredentials` is set. In that case, grant the API
   * permissions on the assumed role instead; this statement alone will not
   * allow the call to succeed.
   */
  readonly iamResources: string[];

  /**
   * The action for the IAM statement that will be added to the Lambda
   * function role's policy to allow the state machine to make the API call.
   *
   * By default the action for this IAM statement will be `service:action`.
   *
   * Use in the case where the IAM action name does not match with the
   * API service/action name, e.g. `s3:ListBuckets` requires `s3:ListAllMyBuckets`.
   *
   * @default - service:action
   */
  readonly iamAction?: string;

  /**
   * Additional IAM statements that will be added to the state machine
   * role's policy.
   *
   * Use in the case where the call requires more than a single statement to
   * be executed, e.g. `rekognition:detectLabels` requires also S3 permissions
   * to read the object on which it must act.
   *
   * @default - no additional statements are added
   */
  readonly additionalIamStatements?: iam.PolicyStatement[];

  /**
   * The AWS region to call this AWS API for.
   * @example 'us-east-1'
   */
  readonly region: string;

  /**
   * The AWS API endpoint.
   *
   * Be aware that if you set this to a value from the Step Functions state
   * (e.g. `sfn.JsonPath.stringAt('$.endpoint')`), the endpoint is controlled
   * at runtime by whoever can start the state machine execution. This could
   * allow them to redirect the authenticated AWS API call to a server they
   * control, allowing them to intercept and replay that specific API call.
   *
   * @default Do not override API endpoint.
   */
  readonly endpoint?: string;

  /**
   * Whether to retry on the backend Lambda service exceptions.
   *
   * This handles `Lambda.ServiceException`, `Lambda.AWSLambdaException`,
   * `Lambda.SdkClientException`, and `Lambda.ClientExecutionTimeoutException`
   * with an interval of 2 seconds, a back-off rate
   * of 2 and 6 maximum attempts.
   *
   * @see https://docs.aws.amazon.com/step-functions/latest/dg/bp-lambda-serviceexception.html
   *
   * @default true
   */
  readonly retryOnServiceExceptions?: boolean;

  /**
   * Credentials for an IAM Role that the Lambda handler assumes to make the AWS SDK call.
   *
   * The Lambda function itself continues to run using its own execution role;
   * these credentials are only used for the AWS SDK call made inside the handler.
   * This is different from `credentials`, which controls the role Step Functions
   * assumes to invoke the Lambda function.
   *
   * The target role's trust policy must allow the Lambda function's execution
   * role (or its account) to call `sts:AssumeRole`, or the call fails at
   * runtime rather than at synthesis time. The target role must itself grant
   * the permissions for the API call; `iamResources`/`iamAction` are still
   * applied to the Lambda function's own role, not to the assumed role.
   *
   * If `role` is built with `TaskRole.fromRoleArnJsonPath()`, the target role ARN
   * is only known at runtime, so the Lambda's execution role is granted
   * `sts:AssumeRole` on all resources (`*`) instead of the specific role. In
   * that case, whoever starts the state machine execution effectively chooses
   * which role is assumed, and synthesis emits a warning.
   *
   * @default - None (the AWS SDK call is made using the Lambda's execution role)
   */
  readonly awsSdkCredentials?: CallAwsServiceCrossRegionSdkCredentials;
}

/**
 * Properties for calling an AWS service's API action using JSONPath from your
 * state machine across regions.
 */
export interface CallAwsServiceCrossRegionJsonPathProps extends sfn.TaskStateJsonPathBaseProps, CallAwsServiceCrossRegionOptions {}

/**
 * Properties for calling an AWS service's API action using JSONata from your
 * state machine across regions.
 */
export interface CallAwsServiceCrossRegionJsonataProps extends sfn.TaskStateJsonataBaseProps, CallAwsServiceCrossRegionOptions {}

/**
 * Properties for calling an AWS service's API action from your
 * state machine across regions.
 */
export interface CallAwsServiceCrossRegionProps extends sfn.TaskStateBaseProps, CallAwsServiceCrossRegionOptions {}

/**
 * A Step Functions task to call an AWS service API across regions.
 *
 * This task creates a Lambda function to call cross-region AWS API and invokes it.
 */
export class CallAwsServiceCrossRegion extends sfn.TaskStateBase {
  /**
   * A Step Functions task using JSONPath to call an AWS service API across regions.
   *
   * This task creates a Lambda function to call cross-region AWS API and invokes it.
   */
  public static jsonPath(scope: Construct, id: string, props: CallAwsServiceCrossRegionJsonPathProps) {
    return new CallAwsServiceCrossRegion(scope, id, props);
  }
  /**
   * A Step Functions task using JSONata to call an AWS service API across regions.
   *
   * This task creates a Lambda function to call cross-region AWS API and invokes it.
   */
  public static jsonata(scope: Construct, id: string, props: CallAwsServiceCrossRegionJsonataProps) {
    return new CallAwsServiceCrossRegion(scope, id, {
      ...props,
      queryLanguage: sfn.QueryLanguage.JSONATA,
    });
  }
  protected readonly taskMetrics?: sfn.TaskMetricsConfig;
  protected readonly taskPolicies?: iam.PolicyStatement[];
  protected readonly lambdaFunction: IFunction;

  private readonly integrationPattern: sfn.IntegrationPattern | undefined;

  constructor(scope: Construct, id: string, private readonly props: CallAwsServiceCrossRegionProps) {
    super(scope, id, props);

    this.integrationPattern = props.integrationPattern ?? sfn.IntegrationPattern.REQUEST_RESPONSE;

    if (props.integrationPattern === sfn.IntegrationPattern.RUN_JOB) {
      throw new ValidationError(lit`RunJobIntegrationPatternSupported`, 'The RUN_JOB integration pattern is not supported for CallAwsServiceCrossRegion', this);
    }

    if (!Token.isUnresolved(props.action) && !props.action.startsWith(props.action[0]?.toLowerCase())) {
      throw new ValidationError(lit`MustBeActionCamelCase`, `action must be camelCase, got: ${props.action}`, this);
    }

    if (props.endpoint && isJsonPathOrJsonataExpression(props.endpoint)) {
      Annotations.of(this).addWarningV2(
        '@aws-cdk/aws-stepfunctions-tasks:crossRegionEndpointSsrfRisk',
        'The endpoint property is resolved from the Step Functions state input (e.g. JsonPath or JSONata). '
        + 'This means the endpoint is controlled at runtime by whoever starts the execution. '
        + 'They could redirect the authenticated AWS API call to their own server, intercepting and replaying it. '
        + 'Only use a runtime-resolved endpoint if you trust all principals that can start executions of this state machine.',
      );
    }

    if (props.awsSdkCredentials?.role.resource === '*') {
      Annotations.of(this).addWarningV2(
        '@aws-cdk/aws-stepfunctions-tasks:crossRegionAssumeRoleRuntimeRole',
        'The awsSdkCredentials role is resolved from the Step Functions state input (TaskRole.fromRoleArnJsonPath). '
        + 'This means the role is controlled at runtime by whoever starts the execution, so they choose which role the Lambda assumes, '
        + 'and the grant widens to sts:AssumeRole on all resources (*). '
        + 'Only use a runtime-resolved role if you trust all principals that can start executions of this state machine.',
      );
    }

    // props.service expects a service name in the AWS SDK for JavaScript v3 format.
    // In some services, this format differs from the one used in IAM.
    // We try to automatically convert those formats here (not exhaustive though).
    // Users can set iamAction property to override IAM service name if necessary.
    const iamServiceMap: Record<string, string> = {
      'sfn': 'states',
      'cloudwatch-logs': 'logs',
      'mwaa': 'airflow',
    };
    const iamService = iamServiceMap[props.service] ?? props.service;

    const isDedicatedFunction = FeatureFlags.of(this).isEnabled(cxapi.STEPFUNCTIONS_TASKS_CALL_AWS_SERVICE_CROSS_REGION_DEDICATED_FUNCTION);
    if (isDedicatedFunction) {
      this.lambdaFunction = new CrossRegionAwsSdkFunction(this, 'Handler', {
        timeout: Duration.seconds(30),
        environment: allowedCallEnvironment(props.service, props.action),
      });
    } else {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-stepfunctions-tasks:callAwsServiceCrossRegionSharedFunction',
        `The feature flag '${cxapi.STEPFUNCTIONS_TASKS_CALL_AWS_SERVICE_CROSS_REGION_DEDICATED_FUNCTION}' is disabled, so all ` +
        'CallAwsServiceCrossRegion tasks in this stack share one Lambda function, including tasks in different state machines. ' +
        'The role of that function holds the permissions of every task, and every such state machine can invoke it. ' +
        'Remove the flag or set it to true to give each task its own function and role.');
      this.lambdaFunction = new CrossRegionAwsSdkSingletonFunction(this, 'Handler', {
        uuid: '8a0c93f3-dbef-4b71-ac13-7aaf2048ce7e',
        lambdaPurpose: 'CrossRegionAwsSdk',
        timeout: Duration.seconds(30),
      });
    }

    [
      new iam.PolicyStatement({
        resources: props.iamResources,
        // The prefix and the action name are case insensitive
        // https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_action.html
        actions: [props.iamAction ?? `${iamService}:${props.action}`],
      }),
      ...(props.additionalIamStatements ?? []),
      ...(props.awsSdkCredentials ? [
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['sts:AssumeRole'],
          resources: [props.awsSdkCredentials.role.resource],
        }),
      ] : []),
    ].forEach((policy) => this.lambdaFunction.addToRolePolicy(policy));

    this.taskPolicies = [
      new iam.PolicyStatement({
        resources: this.lambdaFunction.resourceArnsForGrantInvoke,
        actions: ['lambda:InvokeFunction'],
      }),
    ];

    if (props.retryOnServiceExceptions ?? true) {
      // Best practice from https://docs.aws.amazon.com/step-functions/latest/dg/bp-lambda-serviceexception.html
      this.addRetry({
        errors: ['Lambda.ClientExecutionTimeoutException', 'Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException'],
        interval: Duration.seconds(2),
        maxAttempts: 6,
        backoffRate: 2,
      });
    }
  }

  /**
   * Provides the Lambda Invoke service integration task configuration
   *
   * @internal
   */
  protected _renderTask(topLevelQueryLanguage?: sfn.QueryLanguage): any {
    const queryLanguage = sfn._getActualQueryLanguage(topLevelQueryLanguage, this.props.queryLanguage);
    const assumeRoleArn = this.props.awsSdkCredentials?.role.roleArn;
    if (queryLanguage === sfn.QueryLanguage.JSONATA && assumeRoleArn !== undefined && sfn.JsonPath.isEncodedJsonPath(assumeRoleArn)) {
      throw new ValidationError(lit`AwsSdkCredentialsJsonPathWithJsonata`, 'awsSdkCredentials created with TaskRole.fromRoleArnJsonPath() cannot be used with the JSONata query language, use TaskRole.fromRole() instead', this);
    }
    if (this.integrationPattern === sfn.IntegrationPattern.REQUEST_RESPONSE) {
      return {
        Resource: this.lambdaFunction.functionArn,
        ...this._renderParametersOrArguments({
          region: this.props.region,
          endpoint: this.props.endpoint,
          action: this.props.action,
          service: this.props.service,
          parameters: this.props.parameters,
          assumeRoleArn,
        }, queryLanguage),
      };
    } else {
      return {
        Resource: integrationResourceArn('lambda', 'invoke', this.props.integrationPattern),
        ...this._renderParametersOrArguments({
          FunctionName: this.lambdaFunction.functionArn,
          Payload: {
            region: this.props.region,
            endpoint: this.props.endpoint,
            action: this.props.action,
            service: this.props.service,
            parameters: this.props.parameters,
            assumeRoleArn,
          },
        }, queryLanguage),
      };
    }
  }
}

/**
 * Pins the task's function to the service and action of the task, unless resolved at runtime.
 */
function allowedCallEnvironment(service: string, action: string): { [key: string]: string } | undefined {
  const environment: { [key: string]: string } = {};
  if (!isJsonPathOrJsonataExpression(service)) {
    environment.ALLOWED_SERVICE = service;
  }
  if (!isJsonPathOrJsonataExpression(action)) {
    environment.ALLOWED_ACTION = action;
  }
  return Object.keys(environment).length > 0 ? environment : undefined;
}
