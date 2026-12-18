import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `GetCalculatedAttributesForCustomerProfile` action.
 */
export interface GetCalculatedAttributesForCustomerProfileProps extends ActionProps {
  /**
   * The profile to read the calculated attributes of.
   *
   * Usually read back from an earlier `GetCustomerProfile` with
   * `ParameterValue.fromJsonPath('$.Customer.ProfileId')`.
   */
  readonly profileId: ParameterValue;

  /**
   * The names of the calculated attributes to read, without the
   * `CalculatedAttributes.` prefix the flow language wants.
   *
   * Either the ones Amazon Connect Customer defines — `_average_hold_time`,
   * `_frequent_caller` — or ones defined in the Customer Profiles domain. Each
   * is stored in the customer namespace, so a later action reads it with
   * `ParameterValue.fromJsonPath('$.Customer.CalculatedAttributes._frequent_caller')`.
   *
   * Connect Customer rejects an action that asks for none, so at least one name is
   * required — unlike the other Customer Profiles actions, where the fields to
   * read back are optional.
   */
  readonly calculatedAttributes: string[];
}

/**
 * Reads calculated attributes of a customer profile into the flow.
 *
 * A calculated attribute is a value Customer Profiles works out from the
 * customer's history — how long they usually wait on hold, whether they call
 * often — so this is how a flow treats a repeat caller differently without
 * computing anything itself.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const offerCallback: connectflows.CreateCallbackContact;
 *
 * const readHistory = new connectflows.GetCalculatedAttributesForCustomerProfile(this, 'ReadHistory', {
 *   profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
 *   calculatedAttributes: ['_average_hold_time', '_frequent_caller'],
 * });
 *
 * const isFrequentCaller = new connectflows.Compare(this, 'IsFrequentCaller', {
 *   comparisonValue: connectflows.ParameterValue.fromJsonPath('$.Customer.CalculatedAttributes._frequent_caller'),
 * });
 * isFrequentCaller.when(connectflows.Condition.isEqualTo('true'), offerCallback);
 * isFrequentCaller.next(end);
 *
 * readHistory.next(isFrequentCaller);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcalculatedattributesforcustomerprofile.html
 */
export class GetCalculatedAttributesForCustomerProfile extends NonTerminalAction {
  private readonly props: GetCalculatedAttributesForCustomerProfileProps;

  constructor(scope: Construct, id: string, props: GetCalculatedAttributesForCustomerProfileProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CALCULATED_ATTRIBUTES_FOR_CUSTOMER_PROFILE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NONE_FOUND_ERROR];
  }

  public renderParameters(): object {
    return {
      ProfileRequestData: { ProfileId: this.props.profileId.jsonValue },
      ProfileResponseData: this.props.calculatedAttributes.map((name) => `CalculatedAttributes.${name}`),
    };
  }
}
