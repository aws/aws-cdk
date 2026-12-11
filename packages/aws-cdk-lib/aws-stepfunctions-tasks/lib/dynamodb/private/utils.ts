import type { IConstruct } from 'constructs';
import * as sfn from '../../../../aws-stepfunctions';
import { Annotations, FeatureFlags, UnscopedValidationError, ValidationError } from '../../../../core';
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

/**
 * Checks the integration pattern of a DynamoDB task.
 *
 * The DynamoDB tasks use the Step Functions optimized integration for DynamoDB, which only supports the
 * Request Response integration pattern, and they always render the Request Response resource ARN.
 * With the feature flag `@aws-cdk/aws-stepfunctions-tasks:dynamoRejectUnsupportedIntegrationPattern`
 * enabled, another pattern throws an error. With the flag disabled, it adds a warning.
 */
export function validateDynamoIntegrationPattern(scope: IConstruct, integrationPattern?: sfn.IntegrationPattern) {
  if (integrationPattern === undefined || integrationPattern === sfn.IntegrationPattern.REQUEST_RESPONSE) {
    return;
  }
  if (FeatureFlags.of(scope).isEnabled(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_REJECT_UNSUPPORTED_INTEGRATION_PATTERN)) {
    throw new ValidationError(lit`DynamoUnsupportedIntegrationPattern`,
      `integrationPattern ${JSON.stringify(integrationPattern)} is not supported by the DynamoDB optimized integration, ` +
      `which only supports ${JSON.stringify(sfn.IntegrationPattern.REQUEST_RESPONSE)}; remove integrationPattern, ` +
      'or use CallAwsService with service \'dynamodb\' to wait for a task token', scope);
  }
  Annotations.of(scope).addWarningV2('@aws-cdk/aws-stepfunctions-tasks:dynamoIntegrationPatternIgnored',
    `integrationPattern ${JSON.stringify(integrationPattern)} is ignored. The DynamoDB optimized integration only supports ` +
    'REQUEST_RESPONSE, so this task runs with the REQUEST_RESPONSE pattern. Remove integrationPattern, or use ' +
    'CallAwsService with service \'dynamodb\' to wait for a task token. Set the feature flag ' +
    `'${cxapi.STEPFUNCTIONS_TASKS_DYNAMO_REJECT_UNSUPPORTED_INTEGRATION_PATTERN}' to true to make this an error.`);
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

export function validateJsonata(value: string) {
  if (!value.startsWith('{%') || !value.endsWith('%}')) {
    throw new UnscopedValidationError(lit`DataJsonataExpressionValues`, "Data JSONata expression values must either be exactly start with '{%' and end with '%}'");
  }
}
