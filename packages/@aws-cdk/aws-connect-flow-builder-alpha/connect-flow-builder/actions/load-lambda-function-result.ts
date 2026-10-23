import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `LoadLambdaFunctionResult` action.
 */
export interface LoadLambdaFunctionResultProps extends ActionProps {
  /**
   * The invocation whose result to load.
   *
   * An `InvokeLambdaFunction` with `LambdaInvocationType.ASYNCHRONOUS` stores
   * its invocation id at `$.LambdaInvocation.InvocationId`, so this is usually
   * `ParameterValue.fromJsonPath('$.LambdaInvocation.InvocationId')`. Must be a
   * reference: Amazon Connect Customer rejects a literal id.
   */
  readonly invocationId: ParameterValue;
}

/**
 * Loads the result of an AWS Lambda function that an earlier
 * `InvokeLambdaFunction` started asynchronously.
 *
 * Once loaded, the function's response is readable with
 * `ParameterValue.fromJsonPath('$.External.<key>')`, as it is after a synchronous invocation.
 *
 * Amazon Connect Customer requires exactly two error transitions, and this library falls
 * them through to `next` when they are not handled explicitly:
 * `ActionErrorType.IN_PROGRESS`, taken when the function has not finished yet,
 * and `ActionErrorType.NO_MATCHING_ERROR`. Route `IN_PROGRESS` to a `Wait` that
 * loops back here to poll until the result is ready.
 *
 * @example
 * declare const waitABit: connectflows.Wait;
 * declare const useResult: connectflows.UpdateContactAttributes;
 *
 * const load = new connectflows.LoadLambdaFunctionResult(this, 'LoadResult', {
 *   invocationId: connectflows.ParameterValue.fromJsonPath('$.LambdaInvocation.InvocationId'),
 * });
 * load.addErrorTransition(connectflows.ActionErrorType.IN_PROGRESS, waitABit);
 * load.next(useResult);
 */
export class LoadLambdaFunctionResult extends NonTerminalAction {
  private readonly props: LoadLambdaFunctionResultProps;

  constructor(scope: Construct, id: string, props: LoadLambdaFunctionResultProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.LOAD_LAMBDA_FUNCTION_RESULT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.IN_PROGRESS];
  }

  public renderParameters(): object {
    return {
      LambdaInvocationId: this.props.invocationId.jsonValue,
    };
  }
}
