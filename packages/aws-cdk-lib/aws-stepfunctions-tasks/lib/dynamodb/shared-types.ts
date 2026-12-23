import {
  hasJsonPathNumberAsStringForm,
  isIntrinsicArgumentPath,
  jsonPathNumberAsString,
  renderAttributeValue,
  setJsonPathNumberAsStringForm,
  transformAttributeValueMap,
  validateJsonata,
  validateJsonPath,
} from './private/utils';
import { jsonPathFromAny } from '../../../aws-stepfunctions/lib/private/json-path';
import { UnscopedValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';

/**
 * Determines the level of detail about provisioned throughput consumption that is returned.
 */
export enum DynamoConsumedCapacity {
  /**
   * The response includes the aggregate ConsumedCapacity for the operation,
   * together with ConsumedCapacity for each table and secondary index that was accessed
   */
  INDEXES = 'INDEXES',

  /**
   * The response includes only the aggregate ConsumedCapacity for the operation.
   */
  TOTAL = 'TOTAL',

  /**
   * No ConsumedCapacity details are included in the response.
   */
  NONE = 'NONE',
}

/**
 * Determines whether item collection metrics are returned.
 */
export enum DynamoItemCollectionMetrics {
  /**
   * If set to SIZE, the response includes statistics about item collections,
   * if any, that were modified during the operation.
   */
  SIZE = 'SIZE',

  /**
   * If set to NONE, no statistics are returned.
   */
  NONE = 'NONE',
}

/**
 * Use ReturnValues if you want to get the item attributes as they appear before or after they are changed
 */
export enum DynamoReturnValues {
  /**
   * Nothing is returned
   */
  NONE = 'NONE',

  /**
   * Returns all of the attributes of the item
   */
  ALL_OLD = 'ALL_OLD',

  /**
   * Returns only the updated attributes
   */
  UPDATED_OLD = 'UPDATED_OLD',

  /**
   * Returns all of the attributes of the item
   */
  ALL_NEW = 'ALL_NEW',

  /**
   * Returns only the updated attributes
   */
  UPDATED_NEW = 'UPDATED_NEW',
}

/**
 * Class to generate projection expression
 */
export class DynamoProjectionExpression {
  private expression: string[] = [];

  /**
   * Adds the passed attribute to the chain
   *
   * @param attr - Attribute name
   */
  public withAttribute(attr: string): DynamoProjectionExpression {
    if (this.expression.length) {
      this.expression.push(`.${attr}`);
    } else {
      this.expression.push(attr);
    }
    return this;
  }

  /**
   * Adds the array literal access for passed index
   *
   * @param index - array index
   */
  public atIndex(index: number): DynamoProjectionExpression {
    if (!this.expression.length) {
      throw new UnscopedValidationError(lit`ExpressionStartAttribute`, 'Expression must start with an attribute');
    }

    this.expression.push(`[${index}]`);
    return this;
  }

  /**
   * converts and return the string expression
   */
  public toString(): string {
    return this.expression.join('');
  }
}

/**
 * Represents the data for an attribute.
 * Each attribute value is described as a name-value pair.
 * The name is the data type, and the value is the data itself.
 *
 * @see https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_AttributeValue.html
 */
export class DynamoAttributeValue {
  /**
   * Sets an attribute of type String. For example:  "S": "Hello"
   * Strings may be literal values or as JSONata expression or as JsonPath. Example values:
   *
   * - `DynamoAttributeValue.fromString('someValue')`
   * - `DynamoAttributeValue.fromString('{% $bar %}')`
   * - `DynamoAttributeValue.fromString(JsonPath.stringAt('$.bar'))`
   */
  public static fromString(value: string) {
    return new DynamoAttributeValue({ S: value });
  }

  /**
   * Sets an attribute of type Number from a number. For example:  "N": "1234"
   * Numbers are sent across the network to DynamoDB as strings,
   * to maximize compatibility across languages and libraries.
   * However, DynamoDB treats them as number type attributes for mathematical operations.
   *
   * In a state that uses JSONPath, the number may also be a JsonPath reference, for example
   * `DynamoAttributeValue.fromNumber(JsonPath.numberAt('$.count'))`.
   * `DynamoGetItem`, `DynamoPutItem`, `DynamoUpdateItem` and `DynamoDeleteItem` render the reference as
   * `States.Format('{}', <path>)`, which converts the value at the path to a string at run time. The `N` field
   * of a DynamoDB attribute value must be a string. The tasks also convert a reference in a value from
   * `fromMap` or `fromList`. `toObject()` returns the reference unchanged, and it renders as the path itself.
   * For a number in a value that you pass to another state with `toObject()`, use
   * `numberFromString(JsonPath.format('{}', JsonPath.stringAt(path)))`. The path must start with `$`, or with `$$.`,
   * and its parts must have the forms below.
   *
   * The conversion applies when the path starts with `$`, or with `$$.` for the context object, and does
   * not end with an array index. Each part of the path must also have one of these forms:
   *
   * - A field name in dot notation starts with an ASCII letter and holds only ASCII letters, the digits 0 to 9 and underscores.
   * - An array index is a whole number written in digits with no leading zero, such as `[0]` or `[10]`.
   * - A field name in single-quoted bracket notation holds at least one character and no single quote, backslash, brace or square bracket.
   *
   * Other paths, such as `$.detail.instance-id`, `$.items[0]` or `$.items[*]`, render as the path itself.
   * That form works only when the value at the path is a string. For a field name such as `instance-id`,
   * use bracket notation, for example `JsonPath.numberAt("$.detail['instance-id']")`. For a number at a
   * path that ends with an array index, such as `$.items[0]`, use
   * `numberFromString(JsonPath.format('{}', JsonPath.stringAt('$.items[0]')))`. In that form, an index past
   * the end of the array fails the execution with `States.Runtime`, which a `Retry` or `Catch` on
   * `States.ALL` does not match. The other parts of the path must have the forms above.
   *
   * The task reads the feature flag `@aws-cdk/aws-stepfunctions-tasks:dynamoFromNumberJsonPathAsString` from
   * its own scope. With the flag set to `false`, the task renders every JsonPath reference as the path itself.
   * In that case, for a number at a path that meets the conditions above, use
   * `numberFromString(JsonPath.format('{}', JsonPath.stringAt(path)))`.
   */
  public static fromNumber(value: number) {
    const attribute = new DynamoAttributeValue({ N: value.toString() });
    const path = jsonPathFromAny(value);
    if (path !== undefined && isIntrinsicArgumentPath(path)) {
      setJsonPathNumberAsStringForm(attribute, { N: jsonPathNumberAsString(path) });
    }
    return attribute;
  }

  /**
   * Sets an attribute of type Number. For example:  "N": "123.45"
   * Numbers are sent across the network to DynamoDB as strings,
   * to maximize compatibility across languages and libraries.
   * However, DynamoDB treats them as number type attributes for mathematical operations.
   *
   * Numbers may be expressed as literal strings or as JSONata expression or as JsonPath
   *
   * With a JsonPath such as `JsonPath.stringAt('$.count')`, the value at the path must be a JSON string.
   * For a JSON number, use `fromNumber(JsonPath.numberAt('$.count'))`. The `fromNumber` doc lists the
   * paths that the DynamoDB tasks convert, and what to write for a number at other paths.
   */
  public static numberFromString(value: string) {
    return new DynamoAttributeValue({ N: value.toString() });
  }

  /**
   * Sets an attribute of type Binary. For example:  "B": "dGhpcyB0ZXh0IGlzIGJhc2U2NC1lbmNvZGVk"
   *
   * @param value - base-64 encoded string
   */
  public static fromBinary(value: string) {
    return new DynamoAttributeValue({ B: value });
  }

  /**
   * Sets an attribute of type String Set. For example:  "SS": ["Giraffe", "Hippo" ,"Zebra"]
   *
   * This method only accepts static arrays defined at CDK synthesis time.
   * Dynamic value resolution via JSONata or JsonPath is not supported for Set types.
   */
  public static fromStringSet(value: string[]) {
    return new DynamoAttributeValue({ SS: value });
  }

  /**
   * Sets an attribute of type Number Set. For example:  "NS": ["42.2", "-19", "7.5", "3.14"]
   * Numbers are sent across the network to DynamoDB as strings,
   * to maximize compatibility across languages and libraries.
   * However, DynamoDB treats them as number type attributes for mathematical operations.
   */
  public static fromNumberSet(value: number[]) {
    return new DynamoAttributeValue({ NS: value.map(String) });
  }

  /**
   * Sets an attribute of type Number Set. For example:  "NS": ["42.2", "-19", "7.5", "3.14"]
   * Numbers are sent across the network to DynamoDB as strings,
   * to maximize compatibility across languages and libraries.
   * However, DynamoDB treats them as number type attributes for mathematical operations.
   *
   * Numbers may be expressed as literal strings or as JsonPath
   */
  public static numberSetFromStrings(value: string[]) {
    return new DynamoAttributeValue({ NS: value });
  }

  /**
   * Sets an attribute of type Binary Set. For example:  "BS": ["U3Vubnk=", "UmFpbnk=", "U25vd3k="]
   */
  public static fromBinarySet(value: string[]) {
    return new DynamoAttributeValue({ BS: value });
  }

  /**
   * Sets an attribute of type Map. For example:  "M": `{"Name": {"S": "Joe"}, "Age": {"N": "35"}}`
   */
  public static fromMap(value: { [key: string]: DynamoAttributeValue }) {
    const attribute = new DynamoAttributeValue({ M: transformAttributeValueMap(value) });
    if (Object.values(value ?? {}).some(hasJsonPathNumberAsStringForm)) {
      setJsonPathNumberAsStringForm(attribute, { M: transformAttributeValueMap(value, true) });
    }
    return attribute;
  }

  /**
   * Sets an attribute of type Map. For example:  "M": `{"Name": {"S": "Joe"}, "Age": {"N": "35"}}`
   *
   * @param value - JSONata expression that specifies state input to be used
   */
  public static mapFromJsonata(value: string) {
    validateJsonata(value);
    return new DynamoAttributeValue({ M: value });
  }

  /**
   * Sets an attribute of type Map. For example:  "M": `{"Name": {"S": "Joe"}, "Age": {"N": "35"}}`
   *
   * @param value - Json path that specifies state input to be used
   */
  public static mapFromJsonPath(value: string) {
    validateJsonPath(value);
    return new DynamoAttributeValue({ 'M.$': value });
  }

  /**
   * Sets an attribute of type List. For example:  "L": [ `{"S": "Cookies"}` , `{"S": "Coffee"}`, `{"N", "3.14159"}`]
   */
  public static fromList(value: DynamoAttributeValue[]) {
    const attribute = new DynamoAttributeValue({ L: value.map((val) => val.toObject()) });
    if (value.some(hasJsonPathNumberAsStringForm)) {
      setJsonPathNumberAsStringForm(attribute, { L: value.map((val) => renderAttributeValue(val, true)) });
    }
    return attribute;
  }

  /**
   * Sets an attribute of type List. For example:  "L": [ `{"S": "Cookies"}` , `{"S": "Coffee"}`, `{"S", "Veggies"}`]
   *
   * @param value - JSONata expression that specifies state input to be used
   */
  public static listFromJsonata(value: string) {
    validateJsonata(value);
    return new DynamoAttributeValue({ L: value });
  }

  /**
   * Sets an attribute of type List. For example:  "L": [ `{"S": "Cookies"}` , `{"S": "Coffee"}`, `{"S", "Veggies"}`]
   *
   * @param value - Json path that specifies state input to be used
   */
  public static listFromJsonPath(value: string) {
    validateJsonPath(value);
    return new DynamoAttributeValue({ L: value });
  }

  /**
   * Sets an attribute of type Null. For example:  "NULL": true
   */
  public static fromNull(value: boolean) {
    return new DynamoAttributeValue({ NULL: value });
  }

  /**
   * Sets an attribute of type Boolean. For example:  "BOOL": true
   */
  public static fromBoolean(value: boolean) {
    return new DynamoAttributeValue({ BOOL: value });
  }

  /**
   * Sets an attribute of type Boolean from state input through JSONata expression.
   * For example:  "BOOL": true
   *
   * @param value - JSONata expression that specifies state input to be used
   */
  public static booleanFromJsonata(value: string) {
    validateJsonata(value);
    return new DynamoAttributeValue({ BOOL: value });
  }

  /**
   * Sets an attribute of type Boolean from state input through Json path.
   * For example:  "BOOL": true
   *
   * @param value - Json path that specifies state input to be used
   */
  public static booleanFromJsonPath(value: string) {
    validateJsonPath(value);
    return new DynamoAttributeValue({ BOOL: value.toString() });
  }

  /**
   * Represents the data for the attribute. Data can be
   * i.e. "S": "Hello"
   */
  public readonly attributeValue: any;

  private constructor(value: any) {
    this.attributeValue = value;
  }

  /**
   * Returns the DynamoDB attribute value
   */
  public toObject() {
    return this.attributeValue;
  }
}
