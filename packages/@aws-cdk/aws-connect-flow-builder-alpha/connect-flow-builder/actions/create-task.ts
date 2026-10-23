import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { TaskReference } from './parameters/task-reference';
import type { TaskSchedule } from './parameters/task-schedule';
import { omitUndefined, renderParameterValueMap } from '../private/render';
import type { ContactFlowValue } from '../resource-values';

/**
 * Properties for a `CreateTask` action.
 */
export interface CreateTaskProps extends ActionProps {
  /**
   * The name of the task, shown to the agent who works it.
   */
  readonly name: ParameterValue;

  /**
   * The flow that runs the task once it is created.
   *
   * This has to be a task flow, and it runs independently of the flow that
   * created the task. Amazon Connect Customer requires the value to be either fully
   * static or a single reference, so a template mixing text and references is
   * rejected.
   */
  readonly contactFlow: ContactFlowValue;

  /**
   * A description of the task, shown to the agent alongside the name.
   *
   * @default - no description
   */
  readonly description?: ParameterValue;

  /**
   * Contact attributes to set on the new task, keyed by attribute name.
   *
   * These belong to the task, not to the contact that created it, so this is how
   * a flow passes context to the task flow. A key may itself be a JSON path.
   *
   * @default - the task starts with no attributes
   */
  readonly attributes?: { [key: string]: ParameterValue };

  /**
   * Data to attach to the task, keyed by the label the agent sees.
   *
   * @default - no references are attached
   */
  readonly references?: { [key: string]: TaskReference };

  /**
   * When the task becomes due.
   *
   * @default - the task is due as soon as it is created
   */
  readonly schedule?: TaskSchedule;

  /**
   * The task template the task is created from.
   *
   * Amazon Connect Customer requires this to be defined statically, which is why it is a
   * plain string rather than a `ParameterValue`.
   *
   * @default - the task is created without a template
   */
  readonly taskTemplateId?: string;
}

/**
 * Creates a task contact, which runs a flow of its own.
 *
 * The task is a separate contact: it goes to a task flow, is routed and worked
 * on its own, and the flow that created it carries straight on. Use it for the
 * follow-up work a contact leaves behind — a callback to arrange, a form to
 * file — rather than for anything the current contact is waiting on.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const fileFollowUp = new connectflows.CreateTask(this, 'FileFollowUp', {
 *   name: connectflows.ParameterValue.fromString('Call the customer back'),
 *   contactFlow: connectflows.ContactFlowValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/contact-flow/22222222-2222-2222-2222-222222222222'),
 *   description: connectflows.ParameterValue.fromString('The customer could not be helped on the call.'),
 *   attributes: {
 *     orderId: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId'),
 *   },
 *   references: {
 *     'Order page': {
 *       type: connectflows.TaskReferenceType.URL,
 *       value: connectflows.ParameterValue.fromString('https://example.com/orders/1234'),
 *     },
 *   },
 *   schedule: connectflows.TaskSchedule.afterDelay(connectflows.DurationValue.of(Duration.hours(1))),
 * });
 * fileFollowUp.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createtask.html
 */
export class CreateTask extends NonTerminalAction {
  private readonly props: CreateTaskProps;

  constructor(scope: Construct, id: string, props: CreateTaskProps) {
    super(scope, id, props);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_TASK;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      Name: this.props.name.jsonValue,
      ContactFlowId: this.props.contactFlow.jsonValue,
      Description: this.props.description?.jsonValue,
      Attributes: this.props.attributes !== undefined
        ? renderParameterValueMap(this.props.attributes)
        : undefined,
      References: this.props.references !== undefined
        ? this.renderReferences(this.props.references)
        : undefined,
      TaskTemplateId: this.props.taskTemplateId,
      ...this.props.schedule?.renderSchedule(),
    });
  }

  private renderReferences(references: { [key: string]: TaskReference }): object {
    return Object.fromEntries(
      Object.entries(references).map(([label, reference]) => [
        label,
        { Type: reference.type, Value: reference.value.jsonValue },
      ]),
    );
  }
}
