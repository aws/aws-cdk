import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';
import type { LambdaFunctionValue } from '../resource-values';

/**
 * Whether the flow waits for the Lambda function to return.
 */
export enum LambdaInvocationType {
  /**
   * Wait for the function to return, and make its response available to the
   * rest of the flow under `$.External`.
   */
  SYNCHRONOUS = 'SYNCHRONOUS',

  /**
   * Start the function and continue the flow immediately, without waiting for
   * a response.
   *
   * The flow never sees the result, so use this only for work the contact does
   * not depend on.
   */
  ASYNCHRONOUS = 'ASYNCHRONOUS',
}

/**
 * The shape Amazon Connect Customer requires a Lambda function's response to take.
 */
export enum LambdaResponseType {
  /**
   * A flat object whose keys and values are all strings.
   */
  STRING_MAP = 'STRING_MAP',

  /**
   * Any valid JSON, including nested objects and arrays, addressed afterwards
   * by JSONPath.
   */
  JSON = 'JSON',
}

/**
 * Properties for an `InvokeLambdaFunction` action.
 */
export interface InvokeLambdaFunctionProps extends ActionProps {
  /**
   * The Lambda function to invoke, as a function ARN.
   *
   * The function must be associated with the Amazon Connect Customer instance the flow
   * belongs to — associating it is what grants Connect permission to invoke it.
   * Neither this library nor the service checks the association at deploy time;
   * a missing one surfaces as `ActionErrorType.NO_MATCHING_ERROR` on a live
   * contact.
   */
  readonly lambdaFunction: LambdaFunctionValue;

  /**
   * How long to wait for the function to return before giving up and raising
   * `ActionErrorType.NO_MATCHING_ERROR`.
   *
   * Must be a whole number of seconds between 1 and 8. Required: Amazon Connect Customer
   * rejects a flow that leaves it out, whatever the `invocationType`, and has no
   * default of its own.
   *
   * Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of seconds.
   */
  readonly invocationTimeLimit: DurationValue;

  /**
   * Whether the flow waits for the function to return.
   *
   * @default - the service default of `LambdaInvocationType.SYNCHRONOUS`
   */
  readonly invocationType?: LambdaInvocationType;

  /**
   * Data to send to the function on top of the flow's own contact data, keyed
   * by parameter name.
   *
   * Values may be literals or references resolved at contact time, so this is
   * how you pass the function what the flow has learned so far. The function
   * reads them from `Details.Parameters`.
   *
   * @default - the function receives only the contact data
   */
  readonly invocationAttributes?: { [key: string]: ParameterValue };

  /**
   * The shape the function's response must take.
   *
   * `LambdaResponseType.STRING_MAP` accepts only a flat object of strings,
   * which is what `ParameterValue.fromJsonPath('$.External.<key>')` reads. Choose
   * `LambdaResponseType.JSON` to return nested JSON, and address it with
   * `ParameterValue.fromJsonPath`.
   *
   * @default - the service default of `LambdaResponseType.STRING_MAP`
   */
  readonly responseType?: LambdaResponseType;
}

/**
 * Invokes an AWS Lambda function, and makes what it returns available to the
 * rest of the flow.
 *
 * This is how a flow reaches anything Amazon Connect Customer does not know about —
 * looking a caller up in a CRM, checking an order, scoring a request. The
 * function is handed the flow's contact data plus whatever
 * `invocationAttributes` add, and its response is readable afterwards with
 * `ParameterValue.fromJsonPath('$.External.<key>')`.
 *
 * The action does not branch. To act on the result, follow it with a `Compare`
 * on the value you care about.
 *
 * Raises `ActionErrorType.NO_MATCHING_ERROR` when the function fails, times
 * out, cannot be invoked, or returns something that does not match
 * `responseType`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const lookup = new connectflows.InvokeLambdaFunction(this, 'LookUpCaller', {
 *   lambdaFunction: connectflows.LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:123456789012:function:LookUpCaller'),
 *   invocationTimeLimit: connectflows.DurationValue.of(Duration.seconds(3)),
 *   invocationAttributes: {
 *     callerNumber: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
 *   },
 * });
 * lookup.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-invokelambdafunction.html
 */
export class InvokeLambdaFunction extends NonTerminalAction {
  private readonly props: InvokeLambdaFunctionProps;

  constructor(scope: Construct, id: string, props: InvokeLambdaFunctionProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.INVOKE_LAMBDA_FUNCTION;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      LambdaFunctionARN: this.props.lambdaFunction.jsonValue,
      InvocationTimeLimitSeconds: renderDurationString(this.props.invocationTimeLimit, 'seconds', 'invocationTimeLimit'),
      InvocationType: this.props.invocationType,
      LambdaInvocationAttributes: this.props.invocationAttributes !== undefined
        ? Object.fromEntries(
          Object.entries(this.props.invocationAttributes).map(([name, value]) => [name, value.jsonValue]),
        )
        : undefined,
      // A single documented field, so it is a flat prop on the L2 and nested
      // only on the wire.
      ResponseValidation: this.props.responseType !== undefined
        ? { ResponseType: this.props.responseType }
        : undefined,
    });
  }
}
