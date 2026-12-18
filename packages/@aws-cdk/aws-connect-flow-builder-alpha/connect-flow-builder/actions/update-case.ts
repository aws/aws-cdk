import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Properties for an `UpdateCase` action.
 */
export interface UpdateCaseProps extends ActionProps {
  /**
   * The case to write to, as a reference resolved at contact time.
   *
   * Amazon Connect Customer rejects a static case id here, so this has to be a JSON path
   * — `ParameterValue.fromJsonPath('$.Attributes.caseId')` for one an earlier action stored, or
   * `ParameterValue.fromJsonPath('$.Case.case_id')` for the case a `GetCase` or
   * `CreateCase` earlier in this flow worked on.
   */
  readonly caseId: ParameterValue;

  /**
   * Whether to link the case to the contact running this flow.
   *
   * Amazon Connect Customer requires the choice to be made explicitly, which is why this
   * property is not optional. A linked case adds a required
   * `ActionErrorType.CONTACT_NOT_LINKED` transition, and Connect Customer rejects
   * that error transition when this is `false`.
   */
  readonly linkContactToCase: boolean;

  /**
   * The fields to write onto the case, keyed by field name.
   *
   * A key may itself be a JSON path. Fields the case already has and this map
   * does not name are left alone.
   *
   * Amazon Connect Customer rejects an empty collection, so leave this out entirely to
   * only link the case to the contact.
   *
   * @default - no fields are written, so the action only links the case
   */
  readonly caseFields?: { [key: string]: ParameterValue };
}

/**
 * Writes fields onto an existing case in Amazon Connect Cases.
 *
 * The case has to be found first. Put a `GetCase` or a `CreateCase` earlier in
 * the flow and pass its case through `caseId`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const noteCall = new connectflows.UpdateCase(this, 'NoteCall', {
 *   caseId: connectflows.ParameterValue.fromJsonPath('$.Case.case_id'),
 *   linkContactToCase: false,
 *   caseFields: {
 *     last_contact_channel: connectflows.ParameterValue.fromString('VOICE'),
 *   },
 * });
 * noteCall.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/updatecase.html
 */
export class UpdateCase extends NonTerminalAction {
  private readonly props: UpdateCaseProps;

  constructor(scope: Construct, id: string, props: UpdateCaseProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CASE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return this.props.linkContactToCase
      ? [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.CONTACT_NOT_LINKED]
      : [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      CaseId: this.props.caseId.jsonValue,
      LinkContactToCase: `${this.props.linkContactToCase}`,
      CaseRequestFields: this.props.caseFields !== undefined
        ? renderParameterValueMap(this.props.caseFields)
        : undefined,
    });
  }
}
