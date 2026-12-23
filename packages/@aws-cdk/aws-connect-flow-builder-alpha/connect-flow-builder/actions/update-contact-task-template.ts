import type { Construct } from 'constructs';
import type { TaskTemplateValue } from '../resource-values';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for an `UpdateContactTaskTemplate` action.
 */
export interface UpdateContactTaskTemplateProps extends ActionProps {
  /**
   * The task template to associate with the contact, as a template id or a
   * reference to one.
   */
  readonly taskTemplateId: TaskTemplateValue;
}

/**
 * Associates a task template with the current contact, so the agent sees the
 * template's fields on it.
 *
 * Amazon Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const toQueue: connectflows.TransferContactToQueue;
 *
 * const template = new connectflows.UpdateContactTaskTemplate(this, 'UseRefundTemplate', {
 *   taskTemplateId: connectflows.TaskTemplateValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE11111'),
 * });
 * template.next(toQueue);
 */
export class UpdateContactTaskTemplate extends NonTerminalAction {
  private readonly props: UpdateContactTaskTemplateProps;

  constructor(scope: Construct, id: string, props: UpdateContactTaskTemplateProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_TASK_TEMPLATE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      TaskTemplateId: this.props.taskTemplateId.jsonValue,
    };
  }
}
