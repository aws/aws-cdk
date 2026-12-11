import * as sfn from '../../../../aws-stepfunctions';
import { UnscopedValidationError } from '../../../../core';
import { lit } from '../../../../core/lib/private/literal-string';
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

export function transformAttributeValueMap(attrMap?: { [key: string]: DynamoAttributeValue }) {
  const transformedValue: any = {};
  for (const key in attrMap) {
    if (key) {
      transformedValue[key] = attrMap[key].toObject();
    }
  }
  return attrMap ? transformedValue : undefined;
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

export function validateJsonata(value: string) {
  if (!value.startsWith('{%') || !value.endsWith('%}')) {
    throw new UnscopedValidationError(lit`DataJsonataExpressionValues`, "Data JSONata expression values must either be exactly start with '{%' and end with '%}'");
  }
}
