import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { CustomerProfileData } from './parameters/customer-profile-data';
import type { CustomerProfileField } from './parameters/customer-profile-field';
import { renderCustomerProfileData, renderProfileResponseFields } from '../private/customer-profile';
import { omitUndefined } from '../private/render';

/**
 * Properties for an `UpdateCustomerProfile` action.
 */
export interface UpdateCustomerProfileProps extends ActionProps {
  /**
   * The fields to write to the profile.
   *
   * Fields not named here are left as they are, and Amazon Connect Customer accepts an
   * update that writes nothing at all, which is why this is optional.
   *
   * Rendered as `ProfileRequestData`.
   *
   * @default - no fields are written
   */
  readonly profileData?: CustomerProfileData;

  /**
   * The profile fields to read back into the flow after the write.
   *
   * Each one is stored in the customer namespace, so a later action reads it
   * with `ParameterValue.fromJsonPath('$.Customer.<FieldName>')`.
   *
   * Rendered as `ProfileResponseData`.
   *
   * @default - no profile fields are made available to the flow
   */
  readonly responseFields?: CustomerProfileField[];
}

/**
 * Writes fields to the customer profile the contact is already working with.
 *
 * There is no profile id to give: the action writes to the profile in flow
 * context, which an earlier `GetCustomerProfile`, `CreateCustomerProfile` or
 * `AssociateContactToCustomerProfile` put there. Amazon Connect Customer rejects a flow
 * that tries to name the profile on this action.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const recordPreference = new connectflows.UpdateCustomerProfile(this, 'RecordPreference', {
 *   profileData: {
 *     emailAddress: connectflows.ParameterValue.fromJsonPath('$.Attributes.email'),
 *     attributes: {
 *       preferredChannel: connectflows.ParameterValue.fromString('chat'),
 *     },
 *   },
 * });
 * recordPreference.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-updatecustomerprofile.html
 */
export class UpdateCustomerProfile extends NonTerminalAction {
  private readonly props: UpdateCustomerProfileProps;

  constructor(scope: Construct, id: string, props: UpdateCustomerProfileProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CUSTOMER_PROFILE;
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
