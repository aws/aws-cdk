import { omitUndefined, renderParameterValueMap } from './render';
import type { CustomerProfileData } from '../actions/parameters/customer-profile-data';
import type { CustomerProfileField } from '../actions/parameters/customer-profile-field';

/**
 * Render the fields to write as the `ProfileRequestData` object, dropping the
 * ones that were not given.
 */
export function renderCustomerProfileData(data: CustomerProfileData): object {
  return omitUndefined({
    FirstName: data.firstName?.jsonValue,
    MiddleName: data.middleName?.jsonValue,
    LastName: data.lastName?.jsonValue,
    PhoneNumber: data.phoneNumber?.jsonValue,
    EmailAddress: data.emailAddress?.jsonValue,
    AccountNumber: data.accountNumber?.jsonValue,
    AdditionalInformation: data.additionalInformation?.jsonValue,
    PartyType: data.partyType?.jsonValue,
    BusinessName: data.businessName?.jsonValue,
    BirthDate: data.birthDate?.jsonValue,
    Gender: data.gender?.jsonValue,
    MobilePhoneNumber: data.mobilePhoneNumber?.jsonValue,
    HomePhoneNumber: data.homePhoneNumber?.jsonValue,
    BusinessPhoneNumber: data.businessPhoneNumber?.jsonValue,
    BusinessEmailAddress: data.businessEmailAddress?.jsonValue,
    Address1: data.address1?.jsonValue,
    Address2: data.address2?.jsonValue,
    Address3: data.address3?.jsonValue,
    Address4: data.address4?.jsonValue,
    City: data.city?.jsonValue,
    County: data.county?.jsonValue,
    Country: data.country?.jsonValue,
    PostalCode: data.postalCode?.jsonValue,
    Province: data.province?.jsonValue,
    State: data.state?.jsonValue,
    ShippingAddress1: data.shippingAddress1?.jsonValue,
    ShippingAddress2: data.shippingAddress2?.jsonValue,
    ShippingAddress3: data.shippingAddress3?.jsonValue,
    ShippingAddress4: data.shippingAddress4?.jsonValue,
    ShippingCity: data.shippingCity?.jsonValue,
    ShippingCounty: data.shippingCounty?.jsonValue,
    ShippingCountry: data.shippingCountry?.jsonValue,
    ShippingPostalCode: data.shippingPostalCode?.jsonValue,
    ShippingProvince: data.shippingProvince?.jsonValue,
    ShippingState: data.shippingState?.jsonValue,
    MailingAddress1: data.mailingAddress1?.jsonValue,
    MailingAddress2: data.mailingAddress2?.jsonValue,
    MailingAddress3: data.mailingAddress3?.jsonValue,
    MailingAddress4: data.mailingAddress4?.jsonValue,
    MailingCity: data.mailingCity?.jsonValue,
    MailingCounty: data.mailingCounty?.jsonValue,
    MailingCountry: data.mailingCountry?.jsonValue,
    MailingPostalCode: data.mailingPostalCode?.jsonValue,
    MailingProvince: data.mailingProvince?.jsonValue,
    MailingState: data.mailingState?.jsonValue,
    BillingAddress1: data.billingAddress1?.jsonValue,
    BillingAddress2: data.billingAddress2?.jsonValue,
    BillingAddress3: data.billingAddress3?.jsonValue,
    BillingAddress4: data.billingAddress4?.jsonValue,
    BillingCity: data.billingCity?.jsonValue,
    BillingCounty: data.billingCounty?.jsonValue,
    BillingCountry: data.billingCountry?.jsonValue,
    BillingPostalCode: data.billingPostalCode?.jsonValue,
    BillingProvince: data.billingProvince?.jsonValue,
    BillingState: data.billingState?.jsonValue,
    Attributes: data.attributes !== undefined ? renderParameterValueMap(data.attributes) : undefined,
  });
}

/**
 * Render the fields to read back as the `ProfileResponseData` array of names.
 */
export function renderProfileResponseFields(fields: CustomerProfileField[]): string[] {
  return fields.map((field) => field.fieldName);
}
