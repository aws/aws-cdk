import type { ParameterValue } from '../../parameter-value';

/**
 * How the identifiers of a multi-identifier profile search are combined.
 */
export enum ProfileSearchLogicalOperator {
  /**
   * Only profiles matching every identifier are returned.
   */
  AND = 'AND',

  /**
   * Profiles matching any of the identifiers are returned.
   */
  OR = 'OR',
}

/**
 * One identifier to search customer profiles on.
 *
 * The name and the value are only meaningful together, which is why they are
 * grouped rather than flattened into two lists.
 */
export interface ProfileSearchCriterion {
  /**
   * The name of the profile key to search on.
   *
   * A profile key defined in the Customer Profiles domain, such as `_phone`,
   * `_email` or `_account`.
   */
  readonly identifierName: ParameterValue;

  /**
   * The value to search for under that key.
   */
  readonly identifierValue: ParameterValue;
}

/**
 * How a `GetCustomerProfile` action finds the profile it is looking for.
 *
 * Amazon Connect Customer takes either a single identifier or a list of criteria
 * combined by a logical operator, and rejects a flow that gives both, so the
 * two are factory methods rather than properties.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/interactions-getcustomerprofile.html
 */
export class ProfileSearch {
  /**
   * Find the profile whose given key holds the given value.
   *
   * @param identifierName the name of the profile key to search on, such as `_phone`
   * @param identifierValue the value to search for under that key
   *
   * @example
   * connectflows.ProfileSearch.byIdentifier(
   *   connectflows.ParameterValue.fromString('_phone'),
   *   connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
   * );
   */
  public static byIdentifier(identifierName: ParameterValue, identifierValue: ParameterValue): ProfileSearch {
    return new ProfileSearch({
      IdentifierName: identifierName.jsonValue,
      IdentifierValue: identifierValue.jsonValue,
    });
  }

  /**
   * Find the profile matching several identifiers at once.
   *
   * @param criteria the identifiers to search on, at least one
   * @param logicalOperator how the criteria are combined
   *
   * @example
   * connectflows.ProfileSearch.byCriteria([
   *   {
   *     identifierName: connectflows.ParameterValue.fromString('_phone'),
   *     identifierValue: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
   *   },
   *   {
   *     identifierName: connectflows.ParameterValue.fromString('_email'),
   *     identifierValue: connectflows.ParameterValue.fromJsonPath('$.Attributes.email'),
   *   },
   * ], connectflows.ProfileSearchLogicalOperator.OR);
   */
  public static byCriteria(
    criteria: ProfileSearchCriterion[],
    logicalOperator: ProfileSearchLogicalOperator,
  ): ProfileSearch {
    return new ProfileSearch({
      SearchCriteria: criteria.map((criterion) => ({
        IdentifierName: criterion.identifierName.jsonValue,
        IdentifierValue: criterion.identifierValue.jsonValue,
      })),
      LogicalOperator: logicalOperator,
    });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this search as the flow language properties of `ProfileRequestData`.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderProfileSearch(): object {
    return this.json;
  }
}
