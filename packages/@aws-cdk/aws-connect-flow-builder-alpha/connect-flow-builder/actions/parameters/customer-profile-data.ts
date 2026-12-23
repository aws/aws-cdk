import type { ParameterValue } from '../../parameter-value';

/**
 * The fields of a customer profile to write.
 *
 * Every field is optional — Amazon Connect Customer writes the ones given and leaves the
 * rest alone — but the names are a closed set the service checks, so a field
 * this struct does not carry cannot be written. Custom attributes go in
 * `attributes`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-createcustomerprofile.html
 */
export interface CustomerProfileData {
  /**
   * The profile's first name.
   *
   * @default - not written
   */
  readonly firstName?: ParameterValue;

  /**
   * The profile's middle name.
   *
   * @default - not written
   */
  readonly middleName?: ParameterValue;

  /**
   * The profile's last name.
   *
   * @default - not written
   */
  readonly lastName?: ParameterValue;

  /**
   * The profile's phone number.
   *
   * @default - not written
   */
  readonly phoneNumber?: ParameterValue;

  /**
   * The profile's email address.
   *
   * @default - not written
   */
  readonly emailAddress?: ParameterValue;

  /**
   * The profile's account number.
   *
   * @default - not written
   */
  readonly accountNumber?: ParameterValue;

  /**
   * The profile's additional information.
   *
   * @default - not written
   */
  readonly additionalInformation?: ParameterValue;

  /**
   * The profile's party type.
   *
   * @default - not written
   */
  readonly partyType?: ParameterValue;

  /**
   * The profile's business name.
   *
   * @default - not written
   */
  readonly businessName?: ParameterValue;

  /**
   * The profile's birth date.
   *
   * @default - not written
   */
  readonly birthDate?: ParameterValue;

  /**
   * The profile's gender.
   *
   * @default - not written
   */
  readonly gender?: ParameterValue;

  /**
   * The profile's mobile phone number.
   *
   * @default - not written
   */
  readonly mobilePhoneNumber?: ParameterValue;

  /**
   * The profile's home phone number.
   *
   * @default - not written
   */
  readonly homePhoneNumber?: ParameterValue;

  /**
   * The profile's business phone number.
   *
   * @default - not written
   */
  readonly businessPhoneNumber?: ParameterValue;

  /**
   * The profile's business email address.
   *
   * @default - not written
   */
  readonly businessEmailAddress?: ParameterValue;

  /**
   * The profile's address 1.
   *
   * @default - not written
   */
  readonly address1?: ParameterValue;

  /**
   * The profile's address 2.
   *
   * @default - not written
   */
  readonly address2?: ParameterValue;

  /**
   * The profile's address 3.
   *
   * @default - not written
   */
  readonly address3?: ParameterValue;

  /**
   * The profile's address 4.
   *
   * @default - not written
   */
  readonly address4?: ParameterValue;

  /**
   * The profile's city.
   *
   * @default - not written
   */
  readonly city?: ParameterValue;

  /**
   * The profile's county.
   *
   * @default - not written
   */
  readonly county?: ParameterValue;

  /**
   * The profile's country.
   *
   * @default - not written
   */
  readonly country?: ParameterValue;

  /**
   * The profile's postal code.
   *
   * @default - not written
   */
  readonly postalCode?: ParameterValue;

  /**
   * The profile's province.
   *
   * @default - not written
   */
  readonly province?: ParameterValue;

  /**
   * The profile's state.
   *
   * @default - not written
   */
  readonly state?: ParameterValue;

  /**
   * The profile's shipping address 1.
   *
   * @default - not written
   */
  readonly shippingAddress1?: ParameterValue;

  /**
   * The profile's shipping address 2.
   *
   * @default - not written
   */
  readonly shippingAddress2?: ParameterValue;

  /**
   * The profile's shipping address 3.
   *
   * @default - not written
   */
  readonly shippingAddress3?: ParameterValue;

  /**
   * The profile's shipping address 4.
   *
   * @default - not written
   */
  readonly shippingAddress4?: ParameterValue;

  /**
   * The profile's shipping city.
   *
   * @default - not written
   */
  readonly shippingCity?: ParameterValue;

  /**
   * The profile's shipping county.
   *
   * @default - not written
   */
  readonly shippingCounty?: ParameterValue;

  /**
   * The profile's shipping country.
   *
   * @default - not written
   */
  readonly shippingCountry?: ParameterValue;

  /**
   * The profile's shipping postal code.
   *
   * @default - not written
   */
  readonly shippingPostalCode?: ParameterValue;

  /**
   * The profile's shipping province.
   *
   * @default - not written
   */
  readonly shippingProvince?: ParameterValue;

  /**
   * The profile's shipping state.
   *
   * @default - not written
   */
  readonly shippingState?: ParameterValue;

  /**
   * The profile's mailing address 1.
   *
   * @default - not written
   */
  readonly mailingAddress1?: ParameterValue;

  /**
   * The profile's mailing address 2.
   *
   * @default - not written
   */
  readonly mailingAddress2?: ParameterValue;

  /**
   * The profile's mailing address 3.
   *
   * @default - not written
   */
  readonly mailingAddress3?: ParameterValue;

  /**
   * The profile's mailing address 4.
   *
   * @default - not written
   */
  readonly mailingAddress4?: ParameterValue;

  /**
   * The profile's mailing city.
   *
   * @default - not written
   */
  readonly mailingCity?: ParameterValue;

  /**
   * The profile's mailing county.
   *
   * @default - not written
   */
  readonly mailingCounty?: ParameterValue;

  /**
   * The profile's mailing country.
   *
   * @default - not written
   */
  readonly mailingCountry?: ParameterValue;

  /**
   * The profile's mailing postal code.
   *
   * @default - not written
   */
  readonly mailingPostalCode?: ParameterValue;

  /**
   * The profile's mailing province.
   *
   * @default - not written
   */
  readonly mailingProvince?: ParameterValue;

  /**
   * The profile's mailing state.
   *
   * @default - not written
   */
  readonly mailingState?: ParameterValue;

  /**
   * The profile's billing address 1.
   *
   * @default - not written
   */
  readonly billingAddress1?: ParameterValue;

  /**
   * The profile's billing address 2.
   *
   * @default - not written
   */
  readonly billingAddress2?: ParameterValue;

  /**
   * The profile's billing address 3.
   *
   * @default - not written
   */
  readonly billingAddress3?: ParameterValue;

  /**
   * The profile's billing address 4.
   *
   * @default - not written
   */
  readonly billingAddress4?: ParameterValue;

  /**
   * The profile's billing city.
   *
   * @default - not written
   */
  readonly billingCity?: ParameterValue;

  /**
   * The profile's billing county.
   *
   * @default - not written
   */
  readonly billingCounty?: ParameterValue;

  /**
   * The profile's billing country.
   *
   * @default - not written
   */
  readonly billingCountry?: ParameterValue;

  /**
   * The profile's billing postal code.
   *
   * @default - not written
   */
  readonly billingPostalCode?: ParameterValue;

  /**
   * The profile's billing province.
   *
   * @default - not written
   */
  readonly billingProvince?: ParameterValue;

  /**
   * The profile's billing state.
   *
   * @default - not written
   */
  readonly billingState?: ParameterValue;

  /**
   * Custom attributes of the profile, keyed by the name they were defined with.
   *
   * Rendered as the nested `Attributes` object. The flow language also spells
   * these `Attributes.<name>` when *reading* them back, but writing takes the
   * nested form — see `CustomerProfileField.attribute()` for the read side.
   *
   * @default - no custom attributes are written
   */
  readonly attributes?: { [key: string]: ParameterValue };
}
