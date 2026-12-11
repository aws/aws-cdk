import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * The branch a flow module built by `FlowContent.forModule` exposes on
 * success.
 */
const DEFAULT_SUCCESS_TRANSITION = 'Success';

/**
 * The branch a flow module built by `FlowContent.forModule` exposes on
 * failure.
 */
const DEFAULT_ERROR_TRANSITION = 'Error';

/**
 * Properties for an `InvokeFlowModule` action.
 */
export interface InvokeFlowModuleProps extends ActionProps {
  /**
   * The flow module to run.
   *
   * A `.../flow-module/<id>` ARN or a bare module id. The module must exist on
   * the same instance and be published.
   */
  readonly flowModule: ParameterValue;
}

/**
 * Runs a flow module, then carries on with this flow based on the branch the
 * module returned through.
 *
 * A module declares the branches it exposes to its callers, and they arrive here
 * as branches to route with `whenSuccess`, `whenError` or `when` — not as error
 * transitions. A module's `Error` branch is a normal return path, so
 * `addErrorTransition(ActionErrorType.ERROR, ...)` does not exist; use
 * `whenError` instead. `addErrorTransition` still covers this action failing to
 * run the module at all.
 *
 * At least one branch is required. Amazon Connect Customer does *not* check branch names
 * against the module's declared transitions — a name that matches nothing is
 * accepted and then never taken at run time — so the names have to be right
 * here.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const apology: connectflows.MessageParticipant;
 * declare const authModule: connect.CfnContactFlowModule;
 *
 * const authenticate = new connectflows.InvokeFlowModule(this, 'Authenticate', {
 *   flowModule: connectflows.ParameterValue.fromString(authModule.attrContactFlowModuleArn),
 * });
 * authenticate.whenSuccess(end);
 * authenticate.whenError(apology);
 * authenticate.next(apology);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/flow-control-actions-invokeflowmodule.html
 */
export class InvokeFlowModule extends NonTerminalAction {
  private readonly flowModule: ParameterValue;
  private readonly branchNames = new Set<string>();

  constructor(scope: Construct, id: string, props: InvokeFlowModuleProps) {
    super(scope, id, props);
    this.flowModule = props.flowModule;
  }

  public get actionType(): ActionType {
    return ActionType.INVOKE_FLOW_MODULE;
  }

  /**
   * Continue the flow with `action` when the module returns through its
   * `Success` branch.
   *
   * Every module built with `FlowContent.forModule` exposes this branch.
   *
   * @param action the action to run when the module succeeds
   */
  public whenSuccess(action: Action): void {
    this.when(DEFAULT_SUCCESS_TRANSITION, action);
  }

  /**
   * Continue the flow with `action` when the module returns through its `Error`
   * branch.
   *
   * Every module built with `FlowContent.forModule` exposes this branch. It is
   * the module reporting a failure of its own, not this action failing to run
   * the module — route that with `addErrorTransition`.
   *
   * @param action the action to run when the module reports an error
   */
  public whenError(action: Action): void {
    this.when(DEFAULT_ERROR_TRANSITION, action);
  }

  /**
   * Continue the flow with `action` when the module returns through the branch
   * named `referenceName`.
   *
   * Use this for a module that declares branches of its own, which today means
   * one whose document was authored by hand. The name must match the module's
   * declared `ReferenceName` exactly; nothing checks it at deploy time.
   *
   * @param referenceName the module transition's reference name
   * @param action the action to run when the module returns through it
   */
  public when(referenceName: string, action: Action): void {
    if (referenceName === '') {
      throw new ValidationError(
        lit`EmptyFlowModuleTransitionName`,
        'a flow module transition reference name cannot be empty',
        this,
      );
    }

    if (this.branchNames.has(referenceName)) {
      throw new ValidationError(
        lit`DuplicateFlowModuleTransition`,
        `action ${JSON.stringify(this.identifier)} already routes the flow module transition ${JSON.stringify(referenceName)}`,
        this,
      );
    }
    this.branchNames.add(referenceName);

    this.addConditionTransition(Condition.isEqualTo(referenceName), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderTransitions(): object {
    if (!this.hasConditionTransitions) {
      throw new ValidationError(
        lit`InvokeFlowModuleWithoutTransitions`,
        `action ${JSON.stringify(this.identifier)} routes none of the flow module's branches; ` +
          'call whenSuccess(), whenError() or when() on it at least once',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      FlowModuleId: this.flowModule.jsonValue,
    };
  }
}
