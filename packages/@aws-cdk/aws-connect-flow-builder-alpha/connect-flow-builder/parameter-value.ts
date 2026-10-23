import { UnscopedValidationError } from 'aws-cdk-lib/core/lib/errors';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';

/**
 * Matches every JSONPath reference embedded in a flow language value, for
 * example the two references in `"Hi $.Attributes.name, id $.ContactId"`.
 *
 * A reference starts with `$.`, which is how Amazon Connect Customer tells one apart
 * from literal text, so a literal such as `$5.00` is not mistaken for one.
 */
const REFERENCE_PATTERN = /\$\.[A-Za-z0-9._[\]']*/g;

/**
 * The value of a flow action parameter.
 *
 * On the wire every flow language parameter is a string, but a value is either
 * a literal ("set manually" in the flow designer) or a reference to data
 * resolved at contact time ("set dynamically"), such as
 * `$.Attributes.orderId`.
 *
 * Parameters that Amazon Connect Customer requires to be static are typed as plain
 * `string` or `number` rather than `ParameterValue`, so the compiler rejects a
 * dynamic reference outright.
 *
 * Common references:
 *
 * - `$.Attributes.<name>`: a contact attribute
 * - `$.FlowAttributes.<name>`: an attribute of the running flow, which does
 *   not follow the contact into another flow
 * - `$.External.<key>`: the result of the most recent Lambda function
 * - `$.ContactId`: the current contact's ID
 * - `$.Metrics.Queue.<metric>` and `$.Metrics.Agents.<metric>`: real time
 *   metrics fetched by `GetMetricData`, which lists them
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/connect-attrib-list.html
 */
export class ParameterValue {
  /**
   * A literal string.
   *
   * The text may embed references, for example `'Hello $.Attributes.firstName'`,
   * which Amazon Connect Customer fills in at contact time. Only embed them where the
   * parameter accepts dynamic values.
   *
   * @param value the text
   */
  public static fromString(value: string): ParameterValue {
    return new ParameterValue(value);
  }

  /**
   * A literal number.
   *
   * The flow language represents all values as strings, so the number is
   * stringified on the wire.
   *
   * @param value the number
   */
  public static fromNumber(value: number): ParameterValue {
    return new ParameterValue(`${value}`);
  }

  /**
   * A reference to data resolved at contact time, by its JSONPath, for example
   * `$.Attributes.orderId` or `$.CustomerEndpoint.Address`.
   *
   * @param jsonPath the JSONPath, which must begin with `$.`
   */
  public static fromJsonPath(jsonPath: string): ParameterValue {
    if (!jsonPath.startsWith('$.')) {
      throw new UnscopedValidationError(
        lit`InvalidJsonPath`,
        `a JSONPath reference must begin with '$.', got ${JSON.stringify(jsonPath)}; ` +
          'a value without it renders as literal text that Amazon Connect accepts, ' +
          'so the flow would deploy and read the wrong value',
      );
    }
    return new ParameterValue(jsonPath);
  }

  /**
   * The value exactly as it appears in the flow language JSON.
   */
  public readonly jsonValue: string;

  /**
   * Every JSONPath reference embedded in this value.
   *
   * Empty for a fully static value.
   */
  public readonly references: string[];

  private constructor(jsonValue: string) {
    this.jsonValue = jsonValue;
    this.references = jsonValue.match(REFERENCE_PATTERN) ?? [];
  }

  /**
   * Whether this value contains no references and so resolves to the same
   * text for every contact.
   */
  public get isStatic(): boolean {
    return this.references.length === 0;
  }
}
