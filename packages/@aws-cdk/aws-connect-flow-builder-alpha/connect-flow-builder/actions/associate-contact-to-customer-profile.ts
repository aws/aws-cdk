import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for an `AssociateContactToCustomerProfile` action.
 */
export interface AssociateContactToCustomerProfileProps extends ActionProps {
  /**
   * The customer profile to link the contact to.
   *
   * Usually read back from an earlier `GetCustomerProfile` or
   * `CreateCustomerProfile` with `ParameterValue.fromJsonPath('$.Customer.ProfileId')`.
   */
  readonly profileId: ParameterValue;

  /**
   * The contact to link to that profile.
   *
   * Amazon Connect Customer requires the contact to be named even when it is the one
   * running the flow, which is `ParameterValue.fromJsonPath('$.ContactId')`.
   */
  readonly contactId: ParameterValue;
}

/**
 * Links a contact to a customer profile.
 *
 * Amazon Connect Customer links the contact that arrived on a known endpoint to its
 * profile on its own; use this action when the flow worked out who the customer
 * is some other way — from an account number the customer keyed in, say — or
 * when it just created the profile.
 *
 * Unlike the other Customer Profiles actions this one reads nothing back into
 * the flow.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const linkProfile = new connectflows.AssociateContactToCustomerProfile(this, 'LinkProfile', {
 *   profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
 *   contactId: connectflows.ParameterValue.fromJsonPath('$.ContactId'),
 * });
 * linkProfile.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-associatecontacttocustomerprofile.html
 */
export class AssociateContactToCustomerProfile extends NonTerminalAction {
  private readonly props: AssociateContactToCustomerProfileProps;

  constructor(scope: Construct, id: string, props: AssociateContactToCustomerProfileProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.ASSOCIATE_CONTACT_TO_CUSTOMER_PROFILE;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      ProfileRequestData: {
        ProfileId: this.props.profileId.jsonValue,
        ContactId: this.props.contactId.jsonValue,
      },
    };
  }
}
