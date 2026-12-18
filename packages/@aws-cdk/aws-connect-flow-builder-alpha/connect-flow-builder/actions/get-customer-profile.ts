import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { CustomerProfileField } from './parameters/customer-profile-field';
import type { ProfileSearch } from './parameters/profile-search';
import { renderProfileResponseFields } from '../private/customer-profile';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `GetCustomerProfile` action.
 */
export interface GetCustomerProfileProps extends ActionProps {
  /**
   * How to find the profile.
   *
   * Either a single identifier or several combined by a logical operator — see
   * `ProfileSearch.byIdentifier()` and `ProfileSearch.byCriteria()`. Amazon
   * Connect requires a search, which is why this property is not optional.
   */
  readonly search: ProfileSearch;

  /**
   * The profile fields to read back into the flow.
   *
   * Each one is stored in the customer namespace, so a later action reads it
   * with `ParameterValue.fromJsonPath('$.Customer.<FieldName>')`. Fields not named
   * here are not made available to the flow, even though the profile has them.
   *
   * Rendered as `ProfileResponseData`.
   *
   * @default - no profile fields are made available to the flow
   */
  readonly responseFields?: CustomerProfileField[];
}

/**
 * Finds a customer profile and makes its fields available to the rest of the
 * flow.
 *
 * The profile found also becomes the profile in flow context, so a following
 * `UpdateCustomerProfile` writes to it without naming it.
 *
 * Exactly one profile has to match: no match routes to
 * `ActionErrorType.NONE_FOUND_ERROR` and more than one to
 * `ActionErrorType.MULTIPLE_FOUND_ERROR`. Note the `Error` suffix — the case
 * actions spell the same two errors without it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const createProfile: connectflows.CreateCustomerProfile;
 *
 * const findProfile = new connectflows.GetCustomerProfile(this, 'FindProfile', {
 *   search: connectflows.ProfileSearch.byIdentifier(
 *     connectflows.ParameterValue.fromString('_phone'),
 *     connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
 *   ),
 *   responseFields: [
 *     connectflows.CustomerProfileField.FIRST_NAME,
 *     connectflows.CustomerProfileField.LAST_NAME,
 *   ],
 * });
 * findProfile.next(end);
 * findProfile.addErrorTransition(connectflows.ActionErrorType.NONE_FOUND_ERROR, createProfile);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofile.html
 */
export class GetCustomerProfile extends NonTerminalAction {
  private readonly props: GetCustomerProfileProps;

  constructor(scope: Construct, id: string, props: GetCustomerProfileProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CUSTOMER_PROFILE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [
      ActionErrorType.NO_MATCHING_ERROR,
      ActionErrorType.MULTIPLE_FOUND_ERROR,
      ActionErrorType.NONE_FOUND_ERROR,
    ];
  }

  public renderParameters(): object {
    return omitUndefined({
      ProfileRequestData: this.props.search.renderProfileSearch(),
      ProfileResponseData: this.props.responseFields !== undefined
        ? renderProfileResponseFields(this.props.responseFields)
        : undefined,
    });
  }
}
