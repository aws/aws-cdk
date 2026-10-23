/**
 * A customer profile field that a Customer Profiles action can read back into
 * the flow.
 *
 * Amazon Connect Customer checks the field names against a closed set and rejects the
 * flow when one is not recognised, so prefer the constants: a typo is a deploy
 * failure rather than a run-time one. `attribute()` reaches a custom attribute
 * and `of()` is the escape hatch for a field this library has no constant for.
 *
 * Every field read back is stored under the customer namespace, so a later
 * action reads it with `ParameterValue.fromJsonPath('$.Customer.<FieldName>')`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofile.html
 */
export class CustomerProfileField {
  /** The profile's first name. */
  public static readonly FIRST_NAME = new CustomerProfileField('FirstName');

  /** The profile's middle name. */
  public static readonly MIDDLE_NAME = new CustomerProfileField('MiddleName');

  /** The profile's last name. */
  public static readonly LAST_NAME = new CustomerProfileField('LastName');

  /** The profile's phone number. */
  public static readonly PHONE_NUMBER = new CustomerProfileField('PhoneNumber');

  /** The profile's email address. */
  public static readonly EMAIL_ADDRESS = new CustomerProfileField('EmailAddress');

  /** The profile's account number. */
  public static readonly ACCOUNT_NUMBER = new CustomerProfileField('AccountNumber');

  /** The profile's additional information. */
  public static readonly ADDITIONAL_INFORMATION = new CustomerProfileField('AdditionalInformation');

  /** The profile's party type. */
  public static readonly PARTY_TYPE = new CustomerProfileField('PartyType');

  /** The profile's business name. */
  public static readonly BUSINESS_NAME = new CustomerProfileField('BusinessName');

  /** The profile's birth date. */
  public static readonly BIRTH_DATE = new CustomerProfileField('BirthDate');

  /** The profile's gender. */
  public static readonly GENDER = new CustomerProfileField('Gender');

  /** The profile's mobile phone number. */
  public static readonly MOBILE_PHONE_NUMBER = new CustomerProfileField('MobilePhoneNumber');

  /** The profile's home phone number. */
  public static readonly HOME_PHONE_NUMBER = new CustomerProfileField('HomePhoneNumber');

  /** The profile's business phone number. */
  public static readonly BUSINESS_PHONE_NUMBER = new CustomerProfileField('BusinessPhoneNumber');

  /** The profile's business email address. */
  public static readonly BUSINESS_EMAIL_ADDRESS = new CustomerProfileField('BusinessEmailAddress');

  /** The profile's address 1. */
  public static readonly ADDRESS1 = new CustomerProfileField('Address1');

  /** The profile's address 2. */
  public static readonly ADDRESS2 = new CustomerProfileField('Address2');

  /** The profile's address 3. */
  public static readonly ADDRESS3 = new CustomerProfileField('Address3');

  /** The profile's address 4. */
  public static readonly ADDRESS4 = new CustomerProfileField('Address4');

  /** The profile's city. */
  public static readonly CITY = new CustomerProfileField('City');

  /** The profile's county. */
  public static readonly COUNTY = new CustomerProfileField('County');

  /** The profile's country. */
  public static readonly COUNTRY = new CustomerProfileField('Country');

  /** The profile's postal code. */
  public static readonly POSTAL_CODE = new CustomerProfileField('PostalCode');

  /** The profile's province. */
  public static readonly PROVINCE = new CustomerProfileField('Province');

  /** The profile's state. */
  public static readonly STATE = new CustomerProfileField('State');

  /** The profile's shipping address 1. */
  public static readonly SHIPPING_ADDRESS1 = new CustomerProfileField('ShippingAddress1');

  /** The profile's shipping address 2. */
  public static readonly SHIPPING_ADDRESS2 = new CustomerProfileField('ShippingAddress2');

  /** The profile's shipping address 3. */
  public static readonly SHIPPING_ADDRESS3 = new CustomerProfileField('ShippingAddress3');

  /** The profile's shipping address 4. */
  public static readonly SHIPPING_ADDRESS4 = new CustomerProfileField('ShippingAddress4');

  /** The profile's shipping city. */
  public static readonly SHIPPING_CITY = new CustomerProfileField('ShippingCity');

  /** The profile's shipping county. */
  public static readonly SHIPPING_COUNTY = new CustomerProfileField('ShippingCounty');

  /** The profile's shipping country. */
  public static readonly SHIPPING_COUNTRY = new CustomerProfileField('ShippingCountry');

  /** The profile's shipping postal code. */
  public static readonly SHIPPING_POSTAL_CODE = new CustomerProfileField('ShippingPostalCode');

  /** The profile's shipping province. */
  public static readonly SHIPPING_PROVINCE = new CustomerProfileField('ShippingProvince');

  /** The profile's shipping state. */
  public static readonly SHIPPING_STATE = new CustomerProfileField('ShippingState');

  /** The profile's mailing address 1. */
  public static readonly MAILING_ADDRESS1 = new CustomerProfileField('MailingAddress1');

  /** The profile's mailing address 2. */
  public static readonly MAILING_ADDRESS2 = new CustomerProfileField('MailingAddress2');

  /** The profile's mailing address 3. */
  public static readonly MAILING_ADDRESS3 = new CustomerProfileField('MailingAddress3');

  /** The profile's mailing address 4. */
  public static readonly MAILING_ADDRESS4 = new CustomerProfileField('MailingAddress4');

  /** The profile's mailing city. */
  public static readonly MAILING_CITY = new CustomerProfileField('MailingCity');

  /** The profile's mailing county. */
  public static readonly MAILING_COUNTY = new CustomerProfileField('MailingCounty');

  /** The profile's mailing country. */
  public static readonly MAILING_COUNTRY = new CustomerProfileField('MailingCountry');

  /** The profile's mailing postal code. */
  public static readonly MAILING_POSTAL_CODE = new CustomerProfileField('MailingPostalCode');

  /** The profile's mailing province. */
  public static readonly MAILING_PROVINCE = new CustomerProfileField('MailingProvince');

  /** The profile's mailing state. */
  public static readonly MAILING_STATE = new CustomerProfileField('MailingState');

  /** The profile's billing address 1. */
  public static readonly BILLING_ADDRESS1 = new CustomerProfileField('BillingAddress1');

  /** The profile's billing address 2. */
  public static readonly BILLING_ADDRESS2 = new CustomerProfileField('BillingAddress2');

  /** The profile's billing address 3. */
  public static readonly BILLING_ADDRESS3 = new CustomerProfileField('BillingAddress3');

  /** The profile's billing address 4. */
  public static readonly BILLING_ADDRESS4 = new CustomerProfileField('BillingAddress4');

  /** The profile's billing city. */
  public static readonly BILLING_CITY = new CustomerProfileField('BillingCity');

  /** The profile's billing county. */
  public static readonly BILLING_COUNTY = new CustomerProfileField('BillingCounty');

  /** The profile's billing country. */
  public static readonly BILLING_COUNTRY = new CustomerProfileField('BillingCountry');

  /** The profile's billing postal code. */
  public static readonly BILLING_POSTAL_CODE = new CustomerProfileField('BillingPostalCode');

  /** The profile's billing province. */
  public static readonly BILLING_PROVINCE = new CustomerProfileField('BillingProvince');

  /** The profile's billing state. */
  public static readonly BILLING_STATE = new CustomerProfileField('BillingState');

  /**
   * A custom attribute of the profile, by the name it was defined with.
   *
   * Renders as `Attributes.<name>`; the value arrives in the flow under
   * `$.Customer.Attributes.<name>`.
   *
   * @param name the attribute name
   */
  public static attribute(name: string): CustomerProfileField {
    return new CustomerProfileField(`Attributes.${name}`);
  }

  /**
   * Any other profile field, named the way the flow language spells it.
   *
   * Use this for a field Amazon Connect Customer has added that this library has no
   * constant for yet. Connect Customer rejects a name it does not recognise.
   *
   * @param fieldName the field name, as the flow language spells it
   */
  public static of(fieldName: string): CustomerProfileField {
    return new CustomerProfileField(fieldName);
  }

  /**
   * The field name exactly as it appears in the flow language JSON.
   */
  public readonly fieldName: string;

  private constructor(fieldName: string) {
    this.fieldName = fieldName;
  }
}
