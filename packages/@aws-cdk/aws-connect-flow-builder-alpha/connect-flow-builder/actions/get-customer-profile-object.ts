import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { CustomerProfileObjectField } from './parameters/customer-profile-object-field';
import type { ProfileObjectSearch } from './parameters/profile-object-search';
import { omitUndefined } from '../private/render';

/**
 * Properties for a `GetCustomerProfileObject` action.
 */
export interface GetCustomerProfileObjectProps extends ActionProps {
  /**
   * The profile that owns the object.
   *
   * Usually read back from an earlier `GetCustomerProfile` with
   * `ParameterValue.fromJsonPath('$.Customer.ProfileId')`.
   */
  readonly profileId: ParameterValue;

  /**
   * The type of object to read.
   *
   * One of the object types defined in the Customer Profiles domain, such as
   * `_asset`, `_order` or `_case`, or the name of an object type mapping of your
   * own.
   */
  readonly objectType: ParameterValue;

  /**
   * Which object of that type to read.
   *
   * Either the most recent one or one matching a search identifier — see
   * `ProfileObjectSearch.latest()` and `ProfileObjectSearch.byIdentifier()`.
   * Amazon Connect Customer requires one of the two, which is why this property is not
   * optional.
   */
  readonly search: ProfileObjectSearch;

  /**
   * The object fields to read back into the flow.
   *
   * Each one is stored in the customer namespace, so a later action reads it
   * with `ParameterValue.fromJsonPath('$.Customer.OrderStatus')`. Fields not named
   * here are not made available to the flow, even though the object has them.
   *
   * Rendered as `ProfileResponseData`.
   *
   * @default - only the object's own id is made available to the flow
   */
  readonly responseFields?: CustomerProfileObjectField[];
}

/**
 * Reads one object belonging to a customer profile — an asset, an order, a case
 * or an object type of your own — into the flow.
 *
 * The id of the object found is persisted whether or not it was asked for, as
 * `$.Customer.Asset.AssetId`, `$.Customer.Order.OrderId` or
 * `$.Customer.Case.CaseId`, so a flow can pick the object up in a later action
 * without naming a response field.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const lastOrder = new connectflows.GetCustomerProfileObject(this, 'LastOrder', {
 *   profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
 *   objectType: connectflows.ParameterValue.fromString('_order'),
 *   search: connectflows.ProfileObjectSearch.latest(),
 *   responseFields: [
 *     connectflows.CustomerProfileObjectField.ORDER_STATUS,
 *     connectflows.CustomerProfileObjectField.ORDER_TOTAL_PRICE,
 *   ],
 * });
 * lastOrder.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofileobject.html
 */
export class GetCustomerProfileObject extends NonTerminalAction {
  private readonly props: GetCustomerProfileObjectProps;

  constructor(scope: Construct, id: string, props: GetCustomerProfileObjectProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CUSTOMER_PROFILE_OBJECT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NONE_FOUND_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ProfileRequestData: {
        ProfileId: this.props.profileId.jsonValue,
        ObjectType: this.props.objectType.jsonValue,
        ...this.props.search.renderProfileObjectSearch(),
      },
      ProfileResponseData: this.props.responseFields?.map((field) => field.fieldName),
    });
  }
}
