import type { ParameterValue } from '../../parameter-value';

/**
 * How a `GetCustomerProfileObject` action picks the object to read.
 *
 * Amazon Connect Customer wants either "the most recent one" or a search identifier, and
 * treats `UseLatest: "false"` as if it were not there at all, so the choice is
 * made through factory methods rather than a boolean that only means something
 * in one of its two states.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofileobject.html
 */
export class ProfileObjectSearch {
  /**
   * Read the most recent object of the type asked for.
   */
  public static latest(): ProfileObjectSearch {
    return new ProfileObjectSearch({ UseLatest: 'true' });
  }

  /**
   * Read the object whose given identifier holds the given value.
   *
   * @param identifierName the name of the search identifier, such as `_orderId`
   * @param identifierValue the value to search for under that identifier
   *
   * @example
   * connectflows.ProfileObjectSearch.byIdentifier(
   *   connectflows.ParameterValue.fromString('_orderId'),
   *   connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId'),
   * );
   */
  public static byIdentifier(identifierName: ParameterValue, identifierValue: ParameterValue): ProfileObjectSearch {
    return new ProfileObjectSearch({
      IdentifierName: identifierName.jsonValue,
      IdentifierValue: identifierValue.jsonValue,
    });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this search as flow language properties of `ProfileRequestData`.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderProfileObjectSearch(): object {
    return this.json;
  }
}
