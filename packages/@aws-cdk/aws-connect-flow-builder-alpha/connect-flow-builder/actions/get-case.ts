import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Properties for a `GetCase` action.
 */
export interface GetCaseProps extends ActionProps {
  /**
   * Whether to link the case that was found to the contact running this flow.
   *
   * Amazon Connect Customer requires the choice to be made explicitly, which is why this
   * property is not optional. A linked case adds a required
   * `ActionErrorType.CONTACT_NOT_LINKED` transition, and Connect Customer rejects
   * that error transition when this is `false`.
   */
  readonly linkContactToCase: boolean;

  /**
   * The customer to look the case up for.
   *
   * A customer profile id, which narrows the search to that customer's cases.
   *
   * @default - the search is not narrowed to one customer
   */
  readonly customerId?: ParameterValue;

  /**
   * Whether to take the most recently updated case when more than one matches,
   * instead of routing to `ActionErrorType.MULTIPLE_FOUND`.
   *
   * The `MULTIPLE_FOUND` transition stays required either way, because Amazon
   * Connect requires it on every `GetCase`.
   *
   * @default false
   */
  readonly useLastUpdatedCase?: boolean;

  /**
   * The field values to search for, keyed by field name.
   *
   * A case matches when every field named here holds the given value, so this is
   * how a flow finds "the open case about order 1234". A key may itself be a
   * JSON path.
   *
   * Amazon Connect Customer rejects an empty collection, so leave this out entirely to
   * search on `customerId` alone. Rendered as `CaseRequestFields`.
   *
   * @default - the search is not narrowed by field values
   */
  readonly searchFields?: { [key: string]: ParameterValue };

  /**
   * The names of the case fields to read back.
   *
   * Each one is stored in the case namespace, so a later action reads it with
   * `ParameterValue.fromJsonPath('$.Case.<fieldName>')`. Fields not named here are
   * not made available to the flow, even though the case has them.
   *
   * Amazon Connect Customer rejects an empty list, so leave this out entirely to only
   * link the case.
   *
   * @default - no case fields are made available to the flow
   */
  readonly responseFields?: string[];
}

/**
 * Finds an existing case and makes its fields available to the rest of the flow.
 *
 * The case is looked up by field values, by customer, or both, and the fields
 * named in `responseFields` are stored in the case namespace for later actions
 * to read. `$.Case.case_id` is always available once a case has been found, so
 * a following `UpdateCase` needs nothing else to write to it.
 *
 * Exactly one case has to match: no match routes to
 * `ActionErrorType.NONE_FOUND` and more than one to
 * `ActionErrorType.MULTIPLE_FOUND`, unless `useLastUpdatedCase` breaks the tie.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const openNewCase: connectflows.CreateCase;
 * declare const askWhichOne: connectflows.GetParticipantInput;
 *
 * const findCase = new connectflows.GetCase(this, 'FindCase', {
 *   linkContactToCase: true,
 *   searchFields: {
 *     order_id: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId'),
 *   },
 *   responseFields: ['title', 'status'],
 * });
 * findCase.next(end);
 * findCase.addErrorTransition(connectflows.ActionErrorType.NONE_FOUND, openNewCase);
 * findCase.addErrorTransition(connectflows.ActionErrorType.MULTIPLE_FOUND, askWhichOne);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/getcase.html
 */
export class GetCase extends NonTerminalAction {
  private readonly props: GetCaseProps;

  constructor(scope: Construct, id: string, props: GetCaseProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CASE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    const required = [
      ActionErrorType.NO_MATCHING_ERROR,
      ActionErrorType.MULTIPLE_FOUND,
      ActionErrorType.NONE_FOUND,
    ];
    return this.props.linkContactToCase ? [...required, ActionErrorType.CONTACT_NOT_LINKED] : required;
  }

  public renderParameters(): object {
    return omitUndefined({
      LinkContactToCase: `${this.props.linkContactToCase}`,
      CustomerId: this.props.customerId?.jsonValue,
      GetLastUpdatedCase: this.props.useLastUpdatedCase !== undefined
        ? `${this.props.useLastUpdatedCase}`
        : undefined,
      CaseRequestFields: this.props.searchFields !== undefined
        ? renderParameterValueMap(this.props.searchFields)
        : undefined,
      CaseResponseFields: this.props.responseFields,
    });
  }
}
