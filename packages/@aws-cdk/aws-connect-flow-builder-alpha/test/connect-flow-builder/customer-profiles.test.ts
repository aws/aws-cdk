import { App, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  ActionErrorType,
  AssociateContactToCustomerProfile,
  CreateCustomerProfile,
  CustomerProfileField,
  CustomerProfileObjectField,
  DisconnectParticipant,
  FlowContent,
  ParameterValue,
  GetCalculatedAttributesForCustomerProfile,
  GetCustomerProfile,
  GetCustomerProfileObject,
  ProfileObjectSearch,
  ProfileSearch,
  ProfileSearchLogicalOperator,
  UpdateCustomerProfile,
} from '../../connect-flow-builder';

const PROFILE_ID = '$.Customer.ProfileId';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render(stack)));
  return content.Actions[0];
}

describe('CreateCustomerProfile', () => {
  test('renders the fields to write and the fields to read back', () => {
    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile', {
      identifier: 'CreateProfile',
      profileData: {
        firstName: ParameterValue.fromJsonPath('$.Attributes.firstName'),
        lastName: ParameterValue.fromString('Bloggs'),
        phoneNumber: ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
        attributes: { loyaltyTier: ParameterValue.fromString('bronze') },
      },
      responseFields: [CustomerProfileField.FIRST_NAME, CustomerProfileField.attribute('loyaltyTier')],
    });
    createProfile.next(end);

    expect(renderAction(createProfile)).toEqual({
      Identifier: 'CreateProfile',
      Type: 'CreateCustomerProfile',
      Parameters: {
        ProfileRequestData: {
          FirstName: '$.Attributes.firstName',
          LastName: 'Bloggs',
          PhoneNumber: '$.CustomerEndpoint.Address',
          Attributes: { loyaltyTier: 'bronze' },
        },
        ProfileResponseData: ['FirstName', 'Attributes.loyaltyTier'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('everything is optional', () => {
    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile');
    createProfile.next(end);

    expect(renderAction(createProfile).Parameters).toEqual({});
  });

  test('the empty collections Amazon Connect accepts are rendered as given', () => {
    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile', {
      profileData: { attributes: {} },
      responseFields: [],
    });
    createProfile.next(end);

    expect(renderAction(createProfile).Parameters).toEqual({
      ProfileRequestData: { Attributes: {} },
      ProfileResponseData: [],
    });
  });

  test('renders every address family under its own prefix', () => {
    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile', {
      profileData: {
        address1: ParameterValue.fromString('1 Main St'),
        postalCode: ParameterValue.fromString('EC1A 1AA'),
        shippingAddress1: ParameterValue.fromString('2 Main St'),
        shippingPostalCode: ParameterValue.fromString('EC1A 1AB'),
        mailingAddress1: ParameterValue.fromString('3 Main St'),
        billingAddress1: ParameterValue.fromString('4 Main St'),
      },
    });
    createProfile.next(end);

    expect(renderAction(createProfile).Parameters.ProfileRequestData).toEqual({
      Address1: '1 Main St',
      PostalCode: 'EC1A 1AA',
      ShippingAddress1: '2 Main St',
      ShippingPostalCode: 'EC1A 1AB',
      MailingAddress1: '3 Main St',
      BillingAddress1: '4 Main St',
    });
  });
});

describe('UpdateCustomerProfile', () => {
  test('renders the fields to write, with no profile id, which the service rejects', () => {
    const recordPreference = new UpdateCustomerProfile(stack, 'RecordPreference', {
      identifier: 'RecordPreference',
      profileData: {
        emailAddress: ParameterValue.fromJsonPath('$.Attributes.email'),
        attributes: { preferredChannel: ParameterValue.fromString('chat') },
      },
      responseFields: [CustomerProfileField.EMAIL_ADDRESS],
    });
    recordPreference.next(end);

    expect(renderAction(recordPreference)).toEqual({
      Identifier: 'RecordPreference',
      Type: 'UpdateCustomerProfile',
      Parameters: {
        ProfileRequestData: {
          EmailAddress: '$.Attributes.email',
          Attributes: { preferredChannel: 'chat' },
        },
        ProfileResponseData: ['EmailAddress'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('everything is optional', () => {
    const recordPreference = new UpdateCustomerProfile(stack, 'RecordPreference');
    recordPreference.next(end);

    expect(renderAction(recordPreference).Parameters).toEqual({});
  });
});

describe('GetCustomerProfile', () => {
  test('renders a single identifier search and all three required errors', () => {
    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      identifier: 'FindProfile',
      search: ProfileSearch.byIdentifier(
        ParameterValue.fromString('_phone'),
        ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
      ),
      responseFields: [CustomerProfileField.FIRST_NAME, CustomerProfileField.LAST_NAME],
    });
    findProfile.next(end);

    expect(renderAction(findProfile)).toEqual({
      Identifier: 'FindProfile',
      Type: 'GetCustomerProfile',
      Parameters: {
        ProfileRequestData: {
          IdentifierName: '_phone',
          IdentifierValue: '$.CustomerEndpoint.Address',
        },
        ProfileResponseData: ['FirstName', 'LastName'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'MultipleFoundError' },
          { NextAction: 'Disconnect', ErrorType: 'NoneFoundError' },
        ],
      },
    });
  });

  test('renders a multi-criteria search and its logical operator', () => {
    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      search: ProfileSearch.byCriteria([
        {
          identifierName: ParameterValue.fromString('_phone'),
          identifierValue: ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
        },
        {
          identifierName: ParameterValue.fromString('_email'),
          identifierValue: ParameterValue.fromJsonPath('$.Attributes.email'),
        },
      ], ProfileSearchLogicalOperator.OR),
    });
    findProfile.next(end);

    expect(renderAction(findProfile).Parameters).toEqual({
      ProfileRequestData: {
        SearchCriteria: [
          { IdentifierName: '_phone', IdentifierValue: '$.CustomerEndpoint.Address' },
          { IdentifierName: '_email', IdentifierValue: '$.Attributes.email' },
        ],
        LogicalOperator: 'OR',
      },
    });
  });

  test.each([
    [ProfileSearchLogicalOperator.AND, 'AND'],
    [ProfileSearchLogicalOperator.OR, 'OR'],
  ])('renders the logical operator %p as %p', (operator, rendered) => {
    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      search: ProfileSearch.byCriteria([{
        identifierName: ParameterValue.fromString('_phone'),
        identifierValue: ParameterValue.fromString('+15551234567'),
      }], operator),
    });
    findProfile.next(end);

    expect(renderAction(findProfile).Parameters.ProfileRequestData.LogicalOperator).toEqual(rendered);
  });

  test('an explicit NoneFoundError transition wins over the fall-through', () => {
    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile', {
      identifier: 'CreateProfile',
    });
    createProfile.next(end);

    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      search: ProfileSearch.byIdentifier(ParameterValue.fromString('_phone'), ParameterValue.fromString('1')),
    });
    findProfile.next(end);
    findProfile.addErrorTransition(ActionErrorType.NONE_FOUND_ERROR, createProfile);

    expect(renderAction(findProfile).Transitions.Errors).toEqual([
      { NextAction: 'CreateProfile', ErrorType: 'NoneFoundError' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
      { NextAction: 'Disconnect', ErrorType: 'MultipleFoundError' },
    ]);
  });
});

describe('AssociateContactToCustomerProfile', () => {
  test('renders the profile and the contact', () => {
    const linkProfile = new AssociateContactToCustomerProfile(stack, 'LinkProfile', {
      identifier: 'LinkProfile',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      contactId: ParameterValue.fromJsonPath('$.ContactId'),
    });
    linkProfile.next(end);

    expect(renderAction(linkProfile)).toEqual({
      Identifier: 'LinkProfile',
      Type: 'AssociateContactToCustomerProfile',
      Parameters: {
        ProfileRequestData: {
          ProfileId: PROFILE_ID,
          ContactId: '$.ContactId',
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        ],
      },
    });
  });

  test('the profile can be chosen per contact', () => {
    const linkProfile = new AssociateContactToCustomerProfile(stack, 'LinkProfile', {
      profileId: ParameterValue.fromJsonPath('$.Attributes.profileId'),
      contactId: ParameterValue.fromJsonPath('$.Attributes.contactId'),
    });
    linkProfile.next(end);

    expect(renderAction(linkProfile).Parameters.ProfileRequestData).toEqual({
      ProfileId: '$.Attributes.profileId',
      ContactId: '$.Attributes.contactId',
    });
  });
});

describe('CustomerProfileField', () => {
  test.each([
    [CustomerProfileField.FIRST_NAME, 'FirstName'],
    [CustomerProfileField.PARTY_TYPE, 'PartyType'],
    [CustomerProfileField.BUSINESS_EMAIL_ADDRESS, 'BusinessEmailAddress'],
    [CustomerProfileField.SHIPPING_ADDRESS1, 'ShippingAddress1'],
    [CustomerProfileField.BILLING_POSTAL_CODE, 'BillingPostalCode'],
    [CustomerProfileField.MAILING_COUNTY, 'MailingCounty'],
  ])('renders the field constant %p as %p', (field, rendered) => {
    expect(field.fieldName).toEqual(rendered);
  });

  test('a custom attribute is named under the Attributes prefix', () => {
    expect(CustomerProfileField.attribute('loyaltyTier').fieldName).toEqual('Attributes.loyaltyTier');
  });

  test('any other field can be named directly', () => {
    expect(CustomerProfileField.of('SomeNewField').fieldName).toEqual('SomeNewField');
  });
});

describe('the customer profiles block end to end', () => {
  test('a flow can find a profile, create one when there is none, link it and update it', () => {
    const recordPreference = new UpdateCustomerProfile(stack, 'RecordPreference', {
      identifier: 'RecordPreference',
      profileData: { attributes: { preferredChannel: ParameterValue.fromString('voice') } },
    });
    recordPreference.next(end);

    const linkProfile = new AssociateContactToCustomerProfile(stack, 'LinkProfile', {
      identifier: 'LinkProfile',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      contactId: ParameterValue.fromJsonPath('$.ContactId'),
    });
    linkProfile.next(recordPreference);

    const createProfile = new CreateCustomerProfile(stack, 'CreateProfile', {
      identifier: 'CreateProfile',
      profileData: { phoneNumber: ParameterValue.fromJsonPath('$.CustomerEndpoint.Address') },
    });
    createProfile.next(linkProfile);

    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      identifier: 'FindProfile',
      search: ProfileSearch.byIdentifier(
        ParameterValue.fromString('_phone'),
        ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
      ),
      responseFields: [CustomerProfileField.FIRST_NAME],
    });
    findProfile.next(recordPreference);
    findProfile.addErrorTransition(ActionErrorType.NONE_FOUND_ERROR, createProfile);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(findProfile).render(stack)));
    expect(content.StartAction).toEqual('FindProfile');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'AssociateContactToCustomerProfile',
      'CreateCustomerProfile',
      'DisconnectParticipant',
      'GetCustomerProfile',
      'UpdateCustomerProfile',
    ]);
  });
});

describe('GetCustomerProfileObject', () => {
  test('renders the profile, the object type, a latest search and the fields to read back', () => {
    const lastOrder = new GetCustomerProfileObject(stack, 'LastOrder', {
      identifier: 'LastOrder',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      objectType: ParameterValue.fromString('_order'),
      search: ProfileObjectSearch.latest(),
      responseFields: [
        CustomerProfileObjectField.ORDER_STATUS,
        CustomerProfileObjectField.ORDER_TOTAL_PRICE,
      ],
    });
    lastOrder.next(end);

    expect(renderAction(lastOrder)).toEqual({
      Identifier: 'LastOrder',
      Type: 'GetCustomerProfileObject',
      Parameters: {
        ProfileRequestData: {
          ProfileId: PROFILE_ID,
          ObjectType: '_order',
          UseLatest: 'true',
        },
        ProfileResponseData: ['OrderStatus', 'OrderTotalPrice'],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoneFoundError' },
        ],
      },
    });
  });

  test('renders an identifier search instead of UseLatest', () => {
    const namedOrder = new GetCustomerProfileObject(stack, 'NamedOrder', {
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      objectType: ParameterValue.fromJsonPath('$.Attributes.objectType'),
      search: ProfileObjectSearch.byIdentifier(
        ParameterValue.fromString('_orderId'),
        ParameterValue.fromJsonPath('$.Attributes.orderId'),
      ),
    });
    namedOrder.next(end);

    expect(renderAction(namedOrder).Parameters).toEqual({
      ProfileRequestData: {
        ProfileId: PROFILE_ID,
        ObjectType: '$.Attributes.objectType',
        IdentifierName: '_orderId',
        IdentifierValue: '$.Attributes.orderId',
      },
    });
  });

  test('the fields to read back are optional, because the object id is persisted anyway', () => {
    const lastAsset = new GetCustomerProfileObject(stack, 'LastAsset', {
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      objectType: ParameterValue.fromString('_asset'),
      search: ProfileObjectSearch.latest(),
    });
    lastAsset.next(end);

    expect(renderAction(lastAsset).Parameters.ProfileResponseData).toBeUndefined();
  });
});

describe('GetCalculatedAttributesForCustomerProfile', () => {
  test('renders the profile and prefixes every attribute name', () => {
    const readHistory = new GetCalculatedAttributesForCustomerProfile(stack, 'ReadHistory', {
      identifier: 'ReadHistory',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      calculatedAttributes: ['_average_hold_time', 'ownAttribute'],
    });
    readHistory.next(end);

    expect(renderAction(readHistory)).toEqual({
      Identifier: 'ReadHistory',
      Type: 'GetCalculatedAttributesForCustomerProfile',
      Parameters: {
        ProfileRequestData: { ProfileId: PROFILE_ID },
        ProfileResponseData: [
          'CalculatedAttributes._average_hold_time',
          'CalculatedAttributes.ownAttribute',
        ],
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'NoneFoundError' },
        ],
      },
    });
  });
});

describe('CustomerProfileObjectField', () => {
  test.each([
    [CustomerProfileObjectField.ASSET_ASSET_NAME, 'AssetAssetName'],
    [CustomerProfileObjectField.ASSET_PRODUCT_SKU, 'AssetProductSKU'],
    [CustomerProfileObjectField.ORDER_SHIPPING_ADDRESS1, 'OrderShippingAddress1'],
    [CustomerProfileObjectField.ORDER_STATUS_URL, 'OrderStatusUrl'],
    [CustomerProfileObjectField.CASE_ADDITIONAL_INFORMATION, 'CaseAdditionalInformation'],
  ])('renders the field constant %p as %p', (field, rendered) => {
    expect(field.fieldName).toEqual(rendered);
  });

  test.each([
    [CustomerProfileObjectField.assetAttribute('warranty'), 'AssetAttributes.warranty'],
    [CustomerProfileObjectField.orderAttribute('giftMessage'), 'OrderAttributes.giftMessage'],
    [CustomerProfileObjectField.caseAttribute('severity'), 'CaseAttributes.severity'],
    [CustomerProfileObjectField.objectAttribute('anything'), 'ObjectAttributes.anything'],
  ])('renders the custom attribute %p as %p', (field, rendered) => {
    expect(field.fieldName).toEqual(rendered);
  });

  test('any other field can be named directly', () => {
    expect(CustomerProfileObjectField.of('OrderSomethingNew').fieldName).toEqual('OrderSomethingNew');
  });
});

describe('the profile object actions end to end', () => {
  test('a flow can find a profile, read its last order and its calculated attributes', () => {
    const readHistory = new GetCalculatedAttributesForCustomerProfile(stack, 'ReadHistory', {
      identifier: 'ReadHistory',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      calculatedAttributes: ['_frequent_caller'],
    });
    readHistory.next(end);

    const lastOrder = new GetCustomerProfileObject(stack, 'LastOrder', {
      identifier: 'LastOrder',
      profileId: ParameterValue.fromJsonPath(PROFILE_ID),
      objectType: ParameterValue.fromString('_order'),
      search: ProfileObjectSearch.latest(),
      responseFields: [CustomerProfileObjectField.ORDER_STATUS],
    });
    lastOrder.next(readHistory);

    const findProfile = new GetCustomerProfile(stack, 'FindProfile', {
      identifier: 'FindProfile',
      search: ProfileSearch.byIdentifier(
        ParameterValue.fromString('_phone'),
        ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
      ),
    });
    findProfile.next(lastOrder);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(findProfile).render(stack)));
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'DisconnectParticipant',
      'GetCalculatedAttributesForCustomerProfile',
      'GetCustomerProfile',
      'GetCustomerProfileObject',
    ]);
  });
});
