import type { IConstruct } from 'constructs';
import * as sfn from '../../../../aws-stepfunctions';
import { FeatureFlags, UnscopedValidationError } from '../../../../core';
import { lit } from '../../../../core/lib/private/literal-string';
import * as cxapi from '../../../../cx-api';
import { integrationResourceArn } from '../../private/task-utils';
import type { DynamoAttributeValue } from '../shared-types';

export enum DynamoMethod {
  GET = 'Get',
  PUT = 'Put',
  DELETE = 'Delete',
  UPDATE = 'Update',
}

export function getDynamoResourceArn(method: DynamoMethod) {
  return integrationResourceArn('dynamodb', `${method.toLowerCase()}Item`, sfn.IntegrationPattern.REQUEST_RESPONSE);
}

export function transformAttributeValueMap(attrMap?: { [key: string]: DynamoAttributeValue }, isJsonPathNumberAsString = false) {
  const transformedValue: any = {};
  for (const key in attrMap) {
    if (key) {
      transformedValue[key] = renderAttributeValue(attrMap[key], isJsonPathNumberAsString);
    }
  }
  return attrMap ? transformedValue : undefined;
}

/**
 * For each attribute value whose rendering depends on the feature flag
 * `@aws-cdk/aws-stepfunctions-tasks:dynamoFromNumberJsonPathAsString`, the value that a DynamoDB task renders with
 * the flag enabled. These are the `DynamoAttributeValue.fromNumber` values for a JsonPath number at a path that
 * `isIntrinsicArgumentPath` accepts, and the Map and List values that hold one. `toObject()` returns the value as
 * before, so the flag changes only what the tasks render.
 */
const jsonPathNumberAsStringForms = new WeakMap<DynamoAttributeValue, any>();

export function setJsonPathNumberAsStringForm(attribute: DynamoAttributeValue, form: any): void {
  jsonPathNumberAsStringForms.set(attribute, form);
}

export function hasJsonPathNumberAsStringForm(attribute: DynamoAttributeValue): boolean {
  return jsonPathNumberAsStringForms.has(attribute);
}

/**
 * The value that a DynamoDB task renders for an attribute value.
 */
export function renderAttributeValue(attribute: DynamoAttributeValue, isJsonPathNumberAsString: boolean): any {
  return isJsonPathNumberAsString && jsonPathNumberAsStringForms.has(attribute)
    ? jsonPathNumberAsStringForms.get(attribute)
    : attribute.toObject();
}

/**
 * Whether the task renders a JsonPath number from `DynamoAttributeValue.fromNumber` as `States.Format('{}', <path>)`.
 * The task reads the feature flag `@aws-cdk/aws-stepfunctions-tasks:dynamoFromNumberJsonPathAsString` from its own scope.
 */
export function isJsonPathNumberAsStringEnabled(task: IConstruct): boolean {
  return FeatureFlags.of(task).isEnabled(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING) ?? false;
}

export function validateJsonPath(value: string) {
  if (!value.startsWith('$')) {
    throw new UnscopedValidationError(lit`DataJsonPathValues`, "Data JSON path values must either be exactly equal to '$' or start with '$.'");
  }
}

/**
 * Whether a JsonPath can be an argument of an intrinsic function with the same result as the path on its own.
 *
 * It returns true only when the path starts with `$`, or with `$$.` for the context object, and does not
 * end with an array index. Each part of the path must also have one of these forms:
 *
 * - A field name in dot notation starts with an ASCII letter and holds only ASCII letters, the digits 0 to 9 and underscores.
 * - An array index is a whole number written in digits with no leading zero, such as `[0]` or `[10]`.
 * - A field name in single-quoted bracket notation holds at least one character and no single quote, backslash, brace or square bracket.
 *
 * A path in these forms selects the same value in an intrinsic function argument as on its own, unless it
 * ends with an array index. Step Functions rejects a path with an array index above 2147483647, both on its
 * own and as an intrinsic function argument. It also rejects a definition with a field name such as
 * `instance-id` in dot notation inside an intrinsic function. The intrinsic function syntax reserves the
 * single quote, the backslash and the braces. When the last index is past the end of the array, a path that
 * ends with an array index selects null on its own. As an intrinsic function argument, the same path fails
 * the state.
 *
 * @see https://docs.aws.amazon.com/step-functions/latest/dg/intrinsic-functions.html#intrinsic-functions-escapes
 */
export function isIntrinsicArgumentPath(path: string): boolean {
  return /^(\$|\$\$(?=\.))(\.[A-Za-z][A-Za-z0-9_]*|\[(0|[1-9]\d*)\]|\['[^'\\{}[\]]+'\])*$/.test(path)
    && !/\[\d+\]$/.test(path);
}

/**
 * The value of the `N` field for a JsonPath number at the given path: `States.Format('{}', <path>)`. It returns a
 * number at the path as a string and returns a string unchanged.
 */
export function jsonPathNumberAsString(path: string): string {
  return sfn.JsonPath.format('{}', sfn.JsonPath.stringAt(path));
}

export function validateJsonata(value: string) {
  if (!value.startsWith('{%') || !value.endsWith('%}')) {
    throw new UnscopedValidationError(lit`DataJsonataExpressionValues`, "Data JSONata expression values must either be exactly start with '{%' and end with '%}'");
  }
}
