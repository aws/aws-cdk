import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { CustomerProfileData } from './parameters/customer-profile-data';
import type { CustomerProfileField } from './parameters/customer-profile-field';
import { renderCustomerProfileData, renderProfileResponseFields } from '../private/customer-profile';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `CreateCustomerProfile` action.
 */
export interface CreateCustomerProfileProps extends ActionProps {
  /**
   * The fields to write to the new profile.
   *
   * Amazon Connect Customer creates a profile even when nothing is given, so this is
   * optional; a profile with no fields is only useful if a later
   * `UpdateCustomerProfile` fills it in.
   *
   * Rendered as `ProfileRequestData`.
   *
   * @default - a profile with no fields set
   */
  readonly profileData?: CustomerProfileData;

  /**
   * The profile fields to read back into the flow.
   *
   * Each one is stored in the customer namespace, so a later action reads it
   * with `ParameterValue.fromJsonPath('$.Customer.<FieldName>')`. Reading a field
   * back is how a flow confirms what was written.
   *
   * Rendered as `ProfileResponseData`.
   *
   * @default - no profile fields are made available to the flow
   */
  readonly responseFields?: CustomerProfileField[];
}

/**
 * Creates a customer profile in Amazon Connect Customer Profiles.
 *
 * The profile is created against the Customer Profiles domain associated with
 * the Amazon Connect Customer instance, and becomes the profile in flow context, so a
 * following `UpdateCustomerProfile` writes to it without naming it. Its id is
 * always available afterwards as `$.Customer.ProfileId`, without being asked
 * for in `responseFields`.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const createProfile = new connectflows.CreateCustomerProfile(this, 'CreateProfile', {
 *   profileData: {
 *     firstName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
 *     lastName: connectflows.ParameterValue.fromJsonPath('$.Attributes.lastName'),
 *     phoneNumber: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
 *     attributes: {
 *       loyaltyTier: connectflows.ParameterValue.fromString('bronze'),
 *     },
 *   },
 *   responseFields: [connectflows.CustomerProfileField.attribute('loyaltyTier')],
 * });
 * createProfile.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-createcustomerprofile.html
 */
export class CreateCustomerProfile extends NonTerminalAction {
  private readonly props: CreateCustomerProfileProps;

  constructor(scope: Construct, id: string, props: CreateCustomerProfileProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_CUSTOMER_PROFILE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ProfileRequestData: this.props.profileData !== undefined
        ? renderCustomerProfileData(this.props.profileData)
        : undefined,
      ProfileResponseData: this.props.responseFields !== undefined
        ? renderProfileResponseFields(this.props.responseFields)
        : undefined,
    });
  }
}
