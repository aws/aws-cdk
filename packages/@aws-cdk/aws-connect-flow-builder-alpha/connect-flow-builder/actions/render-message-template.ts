import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `RenderMessageTemplate` action.
 */
export interface RenderMessageTemplateProps extends ActionProps {
  /**
   * The message template to render, as its ARN, optionally qualified with a
   * version or alias.
   */
  readonly template: ParameterValue;

  /**
   * The Amazon Q in Connect knowledge base the template belongs to, as its ARN.
   *
   * @default - the knowledge base associated with the instance
   */
  readonly knowledgeBase?: ParameterValue;
}

/**
 * Renders an Amazon Connect Customer message template, filling in its attributes, so
 * the action that follows can send the result.
 *
 * Follow it with a `CreateContact` and a `StartOutboundEmailContact` whose
 * message is `OutboundEmailMessage.fromRenderedTemplate()`.
 *
 * Connect Customer requires exactly two error transitions,
 * `ActionErrorType.NO_MATCHING_ERROR` and
 * `ActionErrorType.TEMPLATE_RENDERING_ERROR`, and this library falls them
 * through to `next` when they are not handled explicitly.
 *
 * @example
 * declare const createEmail: connectflows.CreateContact;
 *
 * const render = new connectflows.RenderMessageTemplate(this, 'RenderReceipt', {
 *   template: connectflows.ParameterValue.fromString(
 *     'arn:aws:wisdom:us-east-1:111122223333:message-template/a1b2c3d4-5678-90ab-cdef-EXAMPLE11111/a1b2c3d4-5678-90ab-cdef-EXAMPLE22222',
 *   ),
 * });
 * render.next(createEmail);
 */
export class RenderMessageTemplate extends NonTerminalAction {
  private readonly props: RenderMessageTemplateProps;

  constructor(scope: Construct, id: string, props: RenderMessageTemplateProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.RENDER_MESSAGE_TEMPLATE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.TEMPLATE_RENDERING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      WisdomKnowledgeBaseArn: this.props.knowledgeBase?.jsonValue,
      WisdomMessageTemplateArn: this.props.template.jsonValue,
    });
  }
}
