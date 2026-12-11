/**
 * A field of a customer profile object — an asset, an order or a case — that
 * `GetCustomerProfileObject` can read back into the flow.
 *
 * Amazon Connect Customer checks the names against a closed set and rejects the flow when
 * one is not recognised, so prefer the constants. The `*Attributes()` methods
 * reach a custom attribute of the object, and `of()` is the escape hatch for a
 * field this library has no constant for.
 *
 * Every field read back is stored under the customer namespace, so a later
 * action reads it with `ParameterValue.fromJsonPath('$.Customer.<FieldName>')`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofileobject.html
 */
export class CustomerProfileObjectField {
  /** The asset's name. */
  public static readonly ASSET_ASSET_NAME = new CustomerProfileObjectField('AssetAssetName');

  /** The asset's serial number. */
  public static readonly ASSET_SERIAL_NUMBER = new CustomerProfileObjectField('AssetSerialNumber');

  /** The asset's model number. */
  public static readonly ASSET_MODEL_NUMBER = new CustomerProfileObjectField('AssetModelNumber');

  /** The asset's model name. */
  public static readonly ASSET_MODEL_NAME = new CustomerProfileObjectField('AssetModelName');

  /** The asset's product sku. */
  public static readonly ASSET_PRODUCT_SKU = new CustomerProfileObjectField('AssetProductSKU');

  /** The asset's purchase date. */
  public static readonly ASSET_PURCHASE_DATE = new CustomerProfileObjectField('AssetPurchaseDate');

  /** The asset's usage end date. */
  public static readonly ASSET_USAGE_END_DATE = new CustomerProfileObjectField('AssetUsageEndDate');

  /** The asset's status. */
  public static readonly ASSET_STATUS = new CustomerProfileObjectField('AssetStatus');

  /** The asset's price. */
  public static readonly ASSET_PRICE = new CustomerProfileObjectField('AssetPrice');

  /** The asset's quantity. */
  public static readonly ASSET_QUANTITY = new CustomerProfileObjectField('AssetQuantity');

  /** The asset's description. */
  public static readonly ASSET_DESCRIPTION = new CustomerProfileObjectField('AssetDescription');

  /** The asset's additional information. */
  public static readonly ASSET_ADDITIONAL_INFORMATION = new CustomerProfileObjectField('AssetAdditionalInformation');

  /** The asset's data source. */
  public static readonly ASSET_DATA_SOURCE = new CustomerProfileObjectField('AssetDataSource');

  /** The order's customer email. */
  public static readonly ORDER_CUSTOMER_EMAIL = new CustomerProfileObjectField('OrderCustomerEmail');

  /** The order's customer phone. */
  public static readonly ORDER_CUSTOMER_PHONE = new CustomerProfileObjectField('OrderCustomerPhone');

  /** The order's created date. */
  public static readonly ORDER_CREATED_DATE = new CustomerProfileObjectField('OrderCreatedDate');

  /** The order's updated date. */
  public static readonly ORDER_UPDATED_DATE = new CustomerProfileObjectField('OrderUpdatedDate');

  /** The order's processed date. */
  public static readonly ORDER_PROCESSED_DATE = new CustomerProfileObjectField('OrderProcessedDate');

  /** The order's closed date. */
  public static readonly ORDER_CLOSED_DATE = new CustomerProfileObjectField('OrderClosedDate');

  /** The order's cancelled date. */
  public static readonly ORDER_CANCELLED_DATE = new CustomerProfileObjectField('OrderCancelledDate');

  /** The order's cancel reason. */
  public static readonly ORDER_CANCEL_REASON = new CustomerProfileObjectField('OrderCancelReason');

  /** The order's name. */
  public static readonly ORDER_NAME = new CustomerProfileObjectField('OrderName');

  /** The order's additional information. */
  public static readonly ORDER_ADDITIONAL_INFORMATION = new CustomerProfileObjectField('OrderAdditionalInformation');

  /** The order's gateway. */
  public static readonly ORDER_GATEWAY = new CustomerProfileObjectField('OrderGateway');

  /** The order's status. */
  public static readonly ORDER_STATUS = new CustomerProfileObjectField('OrderStatus');

  /** The order's status code. */
  public static readonly ORDER_STATUS_CODE = new CustomerProfileObjectField('OrderStatusCode');

  /** The order's status url. */
  public static readonly ORDER_STATUS_URL = new CustomerProfileObjectField('OrderStatusUrl');

  /** The order's credit card number. */
  public static readonly ORDER_CREDIT_CARD_NUMBER = new CustomerProfileObjectField('OrderCreditCardNumber');

  /** The order's credit card company. */
  public static readonly ORDER_CREDIT_CARD_COMPANY = new CustomerProfileObjectField('OrderCreditCardCompany');

  /** The order's fulfillment status. */
  public static readonly ORDER_FULFILLMENT_STATUS = new CustomerProfileObjectField('OrderFulfillmentStatus');

  /** The order's total price. */
  public static readonly ORDER_TOTAL_PRICE = new CustomerProfileObjectField('OrderTotalPrice');

  /** The order's total tax. */
  public static readonly ORDER_TOTAL_TAX = new CustomerProfileObjectField('OrderTotalTax');

  /** The order's total discounts. */
  public static readonly ORDER_TOTAL_DISCOUNTS = new CustomerProfileObjectField('OrderTotalDiscounts');

  /** The order's total items price. */
  public static readonly ORDER_TOTAL_ITEMS_PRICE = new CustomerProfileObjectField('OrderTotalItemsPrice');

  /** The order's total shipping price. */
  public static readonly ORDER_TOTAL_SHIPPING_PRICE = new CustomerProfileObjectField('OrderTotalShippingPrice');

  /** The order's total tip received. */
  public static readonly ORDER_TOTAL_TIP_RECEIVED = new CustomerProfileObjectField('OrderTotalTipReceived');

  /** The order's currency. */
  public static readonly ORDER_CURRENCY = new CustomerProfileObjectField('OrderCurrency');

  /** The order's total weight. */
  public static readonly ORDER_TOTAL_WEIGHT = new CustomerProfileObjectField('OrderTotalWeight');

  /** The order's billing name. */
  public static readonly ORDER_BILLING_NAME = new CustomerProfileObjectField('OrderBillingName');

  /** The order's billing address 1. */
  public static readonly ORDER_BILLING_ADDRESS1 = new CustomerProfileObjectField('OrderBillingAddress1');

  /** The order's billing address 2. */
  public static readonly ORDER_BILLING_ADDRESS2 = new CustomerProfileObjectField('OrderBillingAddress2');

  /** The order's billing address 3. */
  public static readonly ORDER_BILLING_ADDRESS3 = new CustomerProfileObjectField('OrderBillingAddress3');

  /** The order's billing address 4. */
  public static readonly ORDER_BILLING_ADDRESS4 = new CustomerProfileObjectField('OrderBillingAddress4');

  /** The order's billing city. */
  public static readonly ORDER_BILLING_CITY = new CustomerProfileObjectField('OrderBillingCity');

  /** The order's billing county. */
  public static readonly ORDER_BILLING_COUNTY = new CustomerProfileObjectField('OrderBillingCounty');

  /** The order's billing country. */
  public static readonly ORDER_BILLING_COUNTRY = new CustomerProfileObjectField('OrderBillingCountry');

  /** The order's billing postal code. */
  public static readonly ORDER_BILLING_POSTAL_CODE = new CustomerProfileObjectField('OrderBillingPostalCode');

  /** The order's billing province. */
  public static readonly ORDER_BILLING_PROVINCE = new CustomerProfileObjectField('OrderBillingProvince');

  /** The order's billing state. */
  public static readonly ORDER_BILLING_STATE = new CustomerProfileObjectField('OrderBillingState');

  /** The order's shipping name. */
  public static readonly ORDER_SHIPPING_NAME = new CustomerProfileObjectField('OrderShippingName');

  /** The order's shipping address 1. */
  public static readonly ORDER_SHIPPING_ADDRESS1 = new CustomerProfileObjectField('OrderShippingAddress1');

  /** The order's shipping address 2. */
  public static readonly ORDER_SHIPPING_ADDRESS2 = new CustomerProfileObjectField('OrderShippingAddress2');

  /** The order's shipping address 3. */
  public static readonly ORDER_SHIPPING_ADDRESS3 = new CustomerProfileObjectField('OrderShippingAddress3');

  /** The order's shipping address 4. */
  public static readonly ORDER_SHIPPING_ADDRESS4 = new CustomerProfileObjectField('OrderShippingAddress4');

  /** The order's shipping city. */
  public static readonly ORDER_SHIPPING_CITY = new CustomerProfileObjectField('OrderShippingCity');

  /** The order's shipping county. */
  public static readonly ORDER_SHIPPING_COUNTY = new CustomerProfileObjectField('OrderShippingCounty');

  /** The order's shipping country. */
  public static readonly ORDER_SHIPPING_COUNTRY = new CustomerProfileObjectField('OrderShippingCountry');

  /** The order's shipping postal code. */
  public static readonly ORDER_SHIPPING_POSTAL_CODE = new CustomerProfileObjectField('OrderShippingPostalCode');

  /** The order's shipping province. */
  public static readonly ORDER_SHIPPING_PROVINCE = new CustomerProfileObjectField('OrderShippingProvince');

  /** The order's shipping state. */
  public static readonly ORDER_SHIPPING_STATE = new CustomerProfileObjectField('OrderShippingState');

  /** The case's title. */
  public static readonly CASE_TITLE = new CustomerProfileObjectField('CaseTitle');

  /** The case's summary. */
  public static readonly CASE_SUMMARY = new CustomerProfileObjectField('CaseSummary');

  /** The case's status. */
  public static readonly CASE_STATUS = new CustomerProfileObjectField('CaseStatus');

  /** The case's reason. */
  public static readonly CASE_REASON = new CustomerProfileObjectField('CaseReason');

  /** The case's created by. */
  public static readonly CASE_CREATED_BY = new CustomerProfileObjectField('CaseCreatedBy');

  /** The case's created date. */
  public static readonly CASE_CREATED_DATE = new CustomerProfileObjectField('CaseCreatedDate');

  /** The case's updated date. */
  public static readonly CASE_UPDATED_DATE = new CustomerProfileObjectField('CaseUpdatedDate');

  /** The case's closed date. */
  public static readonly CASE_CLOSED_DATE = new CustomerProfileObjectField('CaseClosedDate');

  /** The case's additional information. */
  public static readonly CASE_ADDITIONAL_INFORMATION = new CustomerProfileObjectField('CaseAdditionalInformation');

  /** The case's data source. */
  public static readonly CASE_DATA_SOURCE = new CustomerProfileObjectField('CaseDataSource');

  /**
   * A custom attribute of the asset, by the name it was defined with.
   *
   * Renders as `AssetAttributes.<name>`.
   *
   * @param name the attribute name
   */
  public static assetAttribute(name: string): CustomerProfileObjectField {
    return new CustomerProfileObjectField(`AssetAttributes.${name}`);
  }

  /**
   * A custom attribute of the order, by the name it was defined with.
   *
   * Renders as `OrderAttributes.<name>`.
   *
   * @param name the attribute name
   */
  public static orderAttribute(name: string): CustomerProfileObjectField {
    return new CustomerProfileObjectField(`OrderAttributes.${name}`);
  }

  /**
   * A custom attribute of the case, by the name it was defined with.
   *
   * Renders as `CaseAttributes.<name>`.
   *
   * @param name the attribute name
   */
  public static caseAttribute(name: string): CustomerProfileObjectField {
    return new CustomerProfileObjectField(`CaseAttributes.${name}`);
  }

  /**
   * A custom attribute of an object that is not an asset, an order or a case.
   *
   * Renders as `ObjectAttributes.<name>`, which is how the fields of a custom
   * object type — one defined by an object type mapping of your own — are read.
   *
   * @param name the attribute name
   */
  public static objectAttribute(name: string): CustomerProfileObjectField {
    return new CustomerProfileObjectField(`ObjectAttributes.${name}`);
  }

  /**
   * Any other object field, named the way the flow language spells it.
   *
   * Use this for a field Amazon Connect Customer has added that this library has no
   * constant for yet. Connect Customer rejects a name it does not recognise.
   *
   * @param fieldName the field name, as the flow language spells it
   */
  public static of(fieldName: string): CustomerProfileObjectField {
    return new CustomerProfileObjectField(fieldName);
  }

  /**
   * The field name exactly as it appears in the flow language JSON.
   */
  public readonly fieldName: string;

  private constructor(fieldName: string) {
    this.fieldName = fieldName;
  }
}
