import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Properties for a `CreateCase` action.
 */
export interface CreateCaseProps extends ActionProps {
  /**
   * The case template the new case is created from.
   *
   * The template decides which fields the case has, so a field written by
   * `caseFields` has to be one the template defines.
   */
  readonly caseTemplateId: ParameterValue;

  /**
   * Whether to link the new case to the contact running this flow.
   *
   * Linking is what makes the case show up on the contact in the agent's
   * workspace and what lets a later `UpdateCase` in the same flow find it
   * without a case id. Amazon Connect Customer requires the choice to be made
   * explicitly, which is why this property is not optional.
   *
   * Linking can fail on its own, after the case has already been created, so a
   * linked case adds a required `ActionErrorType.CONTACT_NOT_LINKED` transition
   * — and Connect Customer rejects that error transition when this is `false`.
   */
  readonly linkContactToCase: boolean;

  /**
   * The fields to set on the new case, keyed by field name.
   *
   * A key may itself be a JSON path — pass `'$.Attributes.fieldName'` as the
   * key — which is why the keys are plain strings rather than a stronger type.
   *
   * Amazon Connect Customer rejects an empty collection, so leave this out entirely to
   * create a case with only the values the template supplies.
   *
   * @default - only the values the case template supplies
   */
  readonly caseFields?: { [key: string]: ParameterValue };
}

/**
 * Opens a case in Amazon Connect Cases from a template.
 *
 * The instance needs a Cases domain for this to resolve at contact time; the
 * flow is accepted without one, and the action then fails at run time.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const apologise: connectflows.MessageParticipant;
 *
 * const openCase = new connectflows.CreateCase(this, 'OpenCase', {
 *   caseTemplateId: connectflows.ParameterValue.fromString('ae26b959-7a0e-40d7-8bb4-71f033761472'),
 *   linkContactToCase: true,
 *   caseFields: {
 *     title: connectflows.ParameterValue.fromString('Broken widget'),
 *     customer_id: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerId'),
 *   },
 * });
 * openCase.next(end);
 * openCase.addErrorTransition(connectflows.ActionErrorType.CONTACT_NOT_LINKED, apologise);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createcase.html
 */
export class CreateCase extends NonTerminalAction {
  private readonly props: CreateCaseProps;

  constructor(scope: Construct, id: string, props: CreateCaseProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_CASE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return this.props.linkContactToCase
      ? [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.CONTACT_NOT_LINKED]
      : [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      CaseTemplateId: this.props.caseTemplateId.jsonValue,
      LinkContactToCase: `${this.props.linkContactToCase}`,
      CaseRequestFields: this.props.caseFields !== undefined
        ? renderParameterValueMap(this.props.caseFields)
        : undefined,
    });
  }
}
