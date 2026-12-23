import type { Construct } from 'constructs';
import * as iam from '../../../aws-iam';
import type * as lambda from '../../../aws-lambda';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import { ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { integrationResourceArn, validatePatternSupported } from '../private/task-utils';

interface LambdaInvokeBaseProps {
  /**
   * Lambda function to invoke
   */
  readonly lambdaFunction: lambda.IFunction;

  /**
   * The JSON that will be supplied as input to the Lambda function
   *
   * @default - The state input (JSONata: '{% $states.input %}', JSONPath: '$')
   */
  readonly payload?: sfn.TaskInput;

  /**
   * Invocation type of the Lambda function
   *
   * @default InvocationType.REQUEST_RESPONSE
   */
  readonly invocationType?: LambdaInvocationType;

  /**
   * Up to 3583 bytes of base64-encoded data about the invoking client
   * to pass to the function.
   *
   * @default - No context
   */
  readonly clientContext?: string;

  /**
   * Version or alias to invoke a published version of the function
   *
   * You only need to supply this if you want the version of the Lambda Function to depend
   * on data in the state machine state. If not, you can pass the appropriate Alias or Version object
   * directly as the `lambdaFunction` argument.
   *
   * @default - Version or alias inherent to the `lambdaFunction` object.
   * @deprecated pass a Version or Alias object as lambdaFunction instead
   */
  readonly qualifier?: string;

  /**
   * Invoke the Lambda in a way that only returns the payload response without additional metadata.
   *
   * The `payloadResponseOnly` property cannot be used if `integrationPattern`, `invocationType`,
   * `clientContext`, or `qualifier` are specified.
   * It always uses the REQUEST_RESPONSE behavior.
   *
   * If `payload` is a JSONPath (for example `TaskInput.fromJsonPathAt('$.foo')`), it is used as the
   * `InputPath` of the state. It can therefore not be combined with `inputPath`, and it cannot be an
   * intrinsic function.
   *
   * @default false
   */
  readonly payloadResponseOnly?: boolean;

  /**
   * Whether to retry on Lambda service exceptions.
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
}

/**
 * Properties for invoking a Lambda function with LambdaInvoke using JsonPath
 */
export interface LambdaInvokeJsonPathProps extends LambdaInvokeBaseProps, sfn.TaskStateJsonPathBaseProps { }

/**
 * Properties for invoking a Lambda function with LambdaInvoke using Jsonata
 */
export interface LambdaInvokeJsonataProps extends LambdaInvokeBaseProps, sfn.TaskStateJsonataBaseProps { }

/**
 * Properties for invoking a Lambda function with LambdaInvoke
 */
export interface LambdaInvokeProps extends LambdaInvokeBaseProps, sfn.TaskStateBaseProps { }

/**
 * Invoke a Lambda function as a Task
 *
 * @see https://docs.aws.amazon.com/step-functions/latest/dg/connect-lambda.html
 */
export class LambdaInvoke extends sfn.TaskStateBase {
  /**
   * Invoke a Lambda function as a Task using JSONPath
   *
   * @see https://docs.aws.amazon.com/step-functions/latest/dg/connect-lambda.html
   */
  public static jsonPath(scope: Construct, id: string, props: LambdaInvokeJsonPathProps) {
    return new LambdaInvoke(scope, id, props);
  }
  /**
   * Invoke a Lambda function as a Task using JSONata
   *
   * @see https://docs.aws.amazon.com/step-functions/latest/dg/connect-lambda.html
   */
  public static jsonata(scope: Construct, id: string, props: LambdaInvokeJsonataProps) {
    return new LambdaInvoke(scope, id, {
      ...props,
      queryLanguage: sfn.QueryLanguage.JSONATA,
    });
  }

  private static readonly SUPPORTED_INTEGRATION_PATTERNS: sfn.IntegrationPattern[] = [
    sfn.IntegrationPattern.REQUEST_RESPONSE,
    sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
  ];

  protected readonly taskMetrics?: sfn.TaskMetricsConfig;
  protected readonly taskPolicies?: iam.PolicyStatement[];

  private readonly integrationPattern: sfn.IntegrationPattern;

  /**
   * The JSONPath that selects the payload, if it must be rendered as `InputPath`
   */
  private readonly payloadInputPath?: string;

  constructor(scope: Construct, id: string, private readonly props: LambdaInvokeProps) {
    super(scope, id, props);
    this.integrationPattern = props.integrationPattern ?? sfn.IntegrationPattern.REQUEST_RESPONSE;

    validatePatternSupported(this.integrationPattern, LambdaInvoke.SUPPORTED_INTEGRATION_PATTERNS);

    if (this.integrationPattern === sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN
      && !sfn.FieldUtils.containsTaskToken(props.payload)) {
      throw new ValidationError(lit`IsRequiredTaskTokenRequired`, 'Task Token is required in `payload` for callback. Use JsonPath.taskToken to set the token.', this);
    }

    if (props.payloadResponseOnly &&
      (props.integrationPattern || props.invocationType || props.clientContext || props.qualifier)) {
      throw new ValidationError(lit`PayloadResponseOnlyRestriction`,
        "The 'payloadResponseOnly' property cannot be used if 'integrationPattern', 'invocationType', 'clientContext', or 'qualifier' are specified.", this,
      );
    }

    this.payloadInputPath = this.determinePayloadInputPath();

    this.taskMetrics = {
      metricPrefixSingular: 'LambdaFunction',
      metricPrefixPlural: 'LambdaFunctions',
      metricDimensions: {
        LambdaFunctionArn: this.props.lambdaFunction.functionArn,
        ...(this.props.qualifier && { Qualifier: this.props.qualifier }),
      },
    };

    this.taskPolicies = [
      new iam.PolicyStatement({
        resources: this.props.lambdaFunction.resourceArnsForGrantInvoke,
        actions: ['lambda:InvokeFunction'],
      }),
    ];

    if (props.retryOnServiceExceptions ?? true) {
      // Best practice from https://docs.aws.amazon.com/step-functions/latest/dg/bp-lambda-serviceexception.html
      this.addRetry({
        errors: ['Lambda.ClientExecutionTimeoutException', 'Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException'],
        interval: cdk.Duration.seconds(2),
        maxAttempts: 6,
        backoffRate: 2,
      });
    }
  }

  /**
   * Provides the Lambda Invoke service integration task configuration
   */
  /**
   * @internal
   */
  protected _renderTask(topLevelQueryLanguage?: sfn.QueryLanguage): any {
    const queryLanguage = sfn._getActualQueryLanguage(topLevelQueryLanguage, this.props.queryLanguage);

    if (this.payloadInputPath && queryLanguage === sfn.QueryLanguage.JSON_PATH) {
      return {
        Resource: this.props.lambdaFunction.functionArn,
        InputPath: this.payloadInputPath,
      };
    }

    const [resource, paramOrArg] = this.props.payloadResponseOnly ?
      [this.props.lambdaFunction.functionArn, this.props.payload?.value] :
      [integrationResourceArn('lambda', 'invoke', this.integrationPattern), {
        FunctionName: this.props.lambdaFunction.functionArn,
        Payload: this.props.payload?.value ??
          (queryLanguage === sfn.QueryLanguage.JSONATA ? '{% $states.input %}'
            : sfn.TaskInput.fromJsonPathAt('$').value),
        InvocationType: this.props.invocationType,
        ClientContext: this.props.clientContext,
        Qualifier: this.props.qualifier,
      }];
    return {
      Resource: resource,
      ...this._renderParametersOrArguments(paramOrArg, queryLanguage),
    };
  }

  /**
   * With `payloadResponseOnly`, the payload is rendered as the whole `Parameters` field
   *
   * Step Functions only evaluates paths in the keys of `Parameters` that end in `.$`, so a path
   * that makes up the whole field would reach the function as a literal string. `InputPath`
   * selects the same data, but it only supports a single path and no intrinsic functions.
   */
  private determinePayloadInputPath(): string | undefined {
    const payload = this.props.payload?.value;
    if (!this.props.payloadResponseOnly || typeof payload !== 'string' || !sfn.JsonPath.isEncodedJsonPath(payload)) {
      return undefined;
    }

    const path: string = cdk.Stack.of(this).resolve(payload);
    if (this.props.inputPath === undefined && path.startsWith('$')) {
      return path;
    }

    cdk.Annotations.of(this).addWarningV2('@aws-cdk/aws-stepfunctions-tasks:lambdaInvokePayloadPathNotEvaluated',
      `The function receives the literal string ${JSON.stringify(path)} as its input, because 'payloadResponseOnly' cannot be combined with ${this.props.inputPath !== undefined ? "both 'inputPath' and a JSONPath 'payload'" : "an intrinsic function as the 'payload'"}. ` +
      "Use 'TaskInput.fromObject()' for the payload, or remove 'payloadResponseOnly' and set 'outputPath' to '$.Payload'.");
    return undefined;
  }
}

/**
 * Invocation type of a Lambda
 */
export enum LambdaInvocationType {
  /**
   * Invoke the function synchronously.
   *
   * Keep the connection open until the function returns a response or times out.
   * The API response includes the function response and additional data.
   */
  REQUEST_RESPONSE = 'RequestResponse',

  /**
   * Invoke the function asynchronously.
   *
   * Send events that fail multiple times to the function's dead-letter queue (if it's configured).
   * The API response only includes a status code.
   */
  EVENT = 'Event',

  /**
   * Validate parameter values and verify that the user or role has permission to invoke the function.
   */
  DRY_RUN = 'DryRun',
}
