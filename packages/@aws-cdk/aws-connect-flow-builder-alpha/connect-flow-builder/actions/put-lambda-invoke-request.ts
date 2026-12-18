import type { Construct } from 'constructs';
import type { LambdaFunctionValue } from '../resource-values';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `PutLambdaInvokeRequest` action.
 */
export interface PutLambdaInvokeRequestProps extends ActionProps {
  /**
   * The AWS Lambda function to invoke, as its ARN or name, optionally
   * qualified with a version or alias.
   */
  readonly lambdaFunction: LambdaFunctionValue;
}

/**
 * Queues an invocation of an AWS Lambda function for the campaign participant.
 *
 * The campaign counterpart of `InvokeLambdaFunction`. Only valid in a
 * `CAMPAIGN` flow; Amazon Connect Customer rejects it in any other flow
 * type.
 *
 * Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const done: connectflows.EndFlowExecution;
 *
 * const invoke = new connectflows.PutLambdaInvokeRequest(this, 'ScoreParticipant', {
 *   lambdaFunction: connectflows.LambdaFunctionValue.fromString(
 *     'arn:aws:lambda:us-east-1:111122223333:function:score-participant',
 *   ),
 * });
 * invoke.next(done);
 */
export class PutLambdaInvokeRequest extends NonTerminalAction {
  private readonly props: PutLambdaInvokeRequestProps;

  constructor(scope: Construct, id: string, props: PutLambdaInvokeRequestProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.PUT_LAMBDA_INVOKE_REQUEST;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      LambdaFunctionArn: this.props.lambdaFunction.jsonValue,
    };
  }
}
