import { Construct } from 'constructs';
import { ApiGatewayMetrics } from './apigateway-canned-metrics.generated';
import type { CfnMethodProps, IStageRef } from './apigateway.generated';
import { CfnMethod } from './apigateway.generated';
import type { IAuthorizer } from './authorizer';
import { Authorizer } from './authorizer';
import type { Integration, IntegrationConfig } from './integration';
import { MockIntegration } from './integrations/mock';
import type { MethodResponse } from './methodresponse';
import type { IModel } from './model';
import type { IRequestValidator, RequestValidatorOptions } from './requestvalidator';
import type { IResource } from './resource';
import type { IRestApi, RestApi } from './restapi';
import { RestApiBase } from './restapi';
import { validateHttpMethod } from './util';
import * as cloudwatch from '../../aws-cloudwatch';
import * as iam from '../../aws-iam';
import type { IResolvable } from '../../core';
import { Annotations, ArnFormat, FeatureFlags, Names, Resource, Stack, Token } from '../../core';
import { ValidationError } from '../../core/lib/errors';
import type { IArrayBox } from '../../core/lib/helpers-internal';
import { Box } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { noBoxStackTraces } from '../../core/lib/no-box-stack-traces';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';
import { APIGATEWAY_REQUEST_VALIDATOR_UNIQUE_ID } from '../../cx-api';
/**
 * Method request parameters that must be declared on the method before an
 * integration can map them. `method.request.body` is never declared.
 */
const DECLARABLE_METHOD_REQUEST_PARAMETER = /^method\.request\.(path|querystring|multivaluequerystring|header|multivalueheader)\.([^.]+)$/;

/**
 * A multi-value source is declared on the method with its single-value key.
 * API Gateway rejects a `multivalue*` key in the method's `requestParameters`.
 */
const SINGLE_VALUE_LOCATIONS: Record<string, string> = {
  multivaluequerystring: 'querystring',
  multivalueheader: 'header',
};

export interface MethodOptions {
  /**
   * A friendly operation name for the method. For example, you can assign the
   * OperationName of ListPets for the GET /pets method.
   */
  readonly operationName?: string;

  /**
   * Method authorization.
   * If the value is set of `Custom`, an `authorizer` must also be specified.
   *
   * If you're using one of the authorizers that are available via the `Authorizer` class, such as `Authorizer#token()`,
   * it is recommended that this option not be specified. The authorizer will take care of setting the correct authorization type.
   * However, specifying an authorization type using this property that conflicts with what is expected by the `Authorizer`
   * will result in an error.
   *
   * @default - open access unless `authorizer` is specified
   */
  readonly authorizationType?: AuthorizationType;

  /**
   * If `authorizationType` is `Custom`, this specifies the ID of the method
   * authorizer resource.
   * If specified, the value of `authorizationType` must be set to `Custom`
   */
  readonly authorizer?: IAuthorizer;

  /**
   * Indicates whether the method requires clients to submit a valid API key.
   * @default false
   */
  readonly apiKeyRequired?: boolean;

  /**
   * The responses that can be sent to the client who calls the method.
   * @default None
   *
   * This property is not required, but if these are not supplied for a Lambda
   * proxy integration, the Lambda function must return a value of the correct format,
   * for the integration response to be correctly mapped to a response to the client.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-settings-method-response.html
   */
  readonly methodResponses?: MethodResponse[];

  /**
   * The request parameters that API Gateway accepts. Specify request parameters
   * as key-value pairs (string-to-Boolean mapping), with a source as the key and
   * a Boolean as the value. The Boolean specifies whether a parameter is required.
   * A source must match the format method.request.location.name, where the location
   * is querystring, path, or header, and name is a valid, unique parameter name.
   * @default None
   */
  readonly requestParameters?: { [param: string]: boolean };

  /**
   * The models which describe data structure of request payload. When
   * combined with `requestValidator` or `requestValidatorOptions`, the service
   * will validate the API request payload before it reaches the API's Integration (including proxies).
   * Specify `requestModels` as key-value pairs, with a content type
   * (e.g. `'application/json'`) as the key and an API Gateway Model as the value.
   *
   * @example
   *
   *     declare const api: apigateway.RestApi;
   *     declare const userLambda: lambda.Function;
   *
   *     const userModel: apigateway.Model = api.addModel('UserModel', {
   *         schema: {
   *             type: apigateway.JsonSchemaType.OBJECT,
   *             properties: {
   *                 userId: {
   *                     type: apigateway.JsonSchemaType.STRING
   *                 },
   *                 name: {
   *                     type: apigateway.JsonSchemaType.STRING
   *                 }
   *             },
   *             required: ['userId']
   *         }
   *     });
   *     api.root.addResource('user').addMethod('POST',
   *         new apigateway.LambdaIntegration(userLambda), {
   *             requestModels: {
   *                 'application/json': userModel
   *             }
   *         }
   *     );
   *
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-settings-method-request.html#setup-method-request-model
   */
  readonly requestModels?: { [param: string]: IModel };

  /**
   * The ID of the associated request validator.
   * Only one of `requestValidator` or `requestValidatorOptions` must be specified.
   * Works together with `requestModels` or `requestParameters` to validate
   * the request before it reaches integration like Lambda Proxy Integration.
   * @default - No default validator
   */
  readonly requestValidator?: IRequestValidator;

  /**
   * A list of authorization scopes configured on the method. The scopes are used with
   * a COGNITO_USER_POOLS authorizer to authorize the method invocation.
   * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-resource-apigateway-method.html#cfn-apigateway-method-authorizationscopes
   * @default - no authorization scopes
   */
  readonly authorizationScopes?: string[];

  /**
   * Request validator options to create new validator
   * Only one of `requestValidator` or `requestValidatorOptions` must be specified.
   * Works together with `requestModels` or `requestParameters` to validate
   * the request before it reaches integration like Lambda Proxy Integration.
   * @default - No default validator
   */
  readonly requestValidatorOptions?: RequestValidatorOptions;
}

export interface MethodProps {
  /**
   * The resource this method is associated with. For root resource methods,
   * specify the `RestApi` object.
   */
  readonly resource: IResource;

  /**
   * The HTTP method ("GET", "POST", "PUT", ...) that clients use to call this method.
   */
  readonly httpMethod: string;

  /**
   * The backend system that the method calls when it receives a request.
   *
   * @default - a new `MockIntegration`.
   */
  readonly integration?: Integration;

  /**
   * Method options.
   *
   * @default - No options.
   */
  readonly options?: MethodOptions;
}

@propertyInjectable
@noBoxStackTraces
export class Method extends Resource {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-apigateway.Method';

  /** @attribute */
  public readonly methodId: string;

  public readonly httpMethod: string;
  public readonly resource: IResource;
  /**
   * The API Gateway RestApi associated with this method.
   */
  public readonly api: IRestApi;

  private readonly methodResponses: IArrayBox<MethodResponse> = Box.fromArray();

  constructor(scope: Construct, id: string, props: MethodProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.resource = props.resource;
    this.api = props.resource.api;
    this.httpMethod = props.httpMethod.toUpperCase();

    validateHttpMethod(this.httpMethod);

    const options = props.options || {};
    const defaultMethodOptions = props.resource.defaultMethodOptions || {};

    // do not use the default authorizer config in case if the provided authorizer type is None
    const authorizer =
      options.authorizationType === AuthorizationType.NONE
        && options.authorizer == undefined ? undefined : options.authorizer || defaultMethodOptions.authorizer;
    const authorizerId = authorizer?.authorizerId ? authorizer.authorizerId : undefined;

    /**
     * Get and validate authorization type from the values set by API resource and method.
     *
     * REST API Resource
     * └── defaultMethodOptions: Method options to use as a default for all methods created within this API unless custom options are specified.
     *    ├── authorizationType: Specifies the default authorization type unless custom options are specified, recommended to not be specified.
     *    └── authorizer: Specifies the default authorizer for all methods created within this API unless custom options are specified.
     *        └── authorizerType: The default authorization type of this authorizer.
     *
     * REST API Method
     * └── options: Method options.
     *    ├── authorizationType: Specifies the authorization type, recommended to not be specified.
     *    └── authorizer: Specifies an authorizer to use for this method.
     *        └── authorizerType: The authorization type of this authorizer.
     *
     * Authorization type is first set to "authorizer.authorizerType", falling back to method's "authorizationType",
     * falling back to API resource's default "authorizationType", and lastly "Authorizer.NONE".
     *
     * Note that "authorizer.authorizerType" should match method or resource's "authorizationType" if exists.
     */
    const authorizationType = this.getMethodAuthorizationType(options, defaultMethodOptions, authorizer);

    // AuthorizationScope should only be applied to COGNITO_USER_POOLS AuthorizationType.
    const defaultScopes = options.authorizationScopes ?? defaultMethodOptions.authorizationScopes;
    const authorizationScopes = authorizationType === AuthorizationType.COGNITO ? defaultScopes : undefined;
    if (authorizationType !== AuthorizationType.COGNITO && defaultScopes) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-apigateway:invalidAuthScope', '\'AuthorizationScopes\' can only be set when \'AuthorizationType\' sets \'COGNITO_USER_POOLS\'. Default to ignore the values set in \'AuthorizationScopes\'.');
    }

    if (Authorizer.isAuthorizer(authorizer)) {
      authorizer._attachToApi(this.api);
    }

    for (const mr of options.methodResponses ?? defaultMethodOptions.methodResponses ?? []) {
      this.addMethodResponse(mr);
    }

    const integration = props.integration ?? this.resource.defaultIntegration ?? new MockIntegration();
    const bindResult = integration.bind(this);

    const methodProps: CfnMethodProps = {
      resourceId: props.resource.resourceId,
      restApiId: this.api.restApiId,
      httpMethod: this.httpMethod,
      operationName: options.operationName || defaultMethodOptions.operationName,
      apiKeyRequired: options.apiKeyRequired ?? defaultMethodOptions.apiKeyRequired,
      authorizationType,
      authorizerId,
      requestParameters: options.requestParameters || defaultMethodOptions.requestParameters,
      integration: this.renderIntegration(bindResult),
      methodResponses: this.methodResponses.derive(mrs => this.renderMethodResponses(mrs)),
      requestModels: this.renderRequestModels(options.requestModels),
      requestValidatorId: this.requestValidatorId(options),
      authorizationScopes: authorizationScopes,
    };

    const resource = new CfnMethod(this, 'Resource', methodProps);
    // Check the final L1 state, so parameters declared later on the L1 (e.g. by
    // a Mixin or by setting `requestParameters` on the default child) count.
    this.node.addValidation({ validate: () => this.warnUndeclaredRequestParameters(resource) });

    this.methodId = resource.ref;

    if (RestApiBase._isRestApiBase(props.resource.api)) {
      props.resource.api._attachMethod(this);
    }

    const deployment = props.resource.api.latestDeployment;
    if (deployment) {
      deployment.node.addDependency(resource);
      deployment.addToLogicalId({
        method: {
          ...methodProps,
          integrationToken: bindResult?.deploymentToken,
        },
      });
    }
  }

  /**
   * Returns an execute-api ARN for this method:
   *
   *   arn:aws:execute-api:{region}:{account}:{restApiId}/{stage}/{method}/{path}
   *
   * NOTE: {stage} will refer to the `restApi.deploymentStage`, which will
   * automatically set if auto-deploy is enabled, or can be explicitly assigned.
   * When not configured, {stage} will be set to '*', as a shorthand for 'all stages'.
   *
   * @attribute
   */
  public get methodArn(): string {
    const stage = this.api.deploymentStage?.stageName;
    return this.api.arnForExecuteApi(this.httpMethod, pathForArn(this.resource.path), stage);
  }

  /**
   * Returns an execute-api ARN for this method's "test-invoke-stage" stage.
   * This stage is used by the AWS Console UI when testing the method.
   */
  public get testMethodArn(): string {
    return this.api.arnForExecuteApi(this.httpMethod, pathForArn(this.resource.path), 'test-invoke-stage');
  }

  /**
   * Add a method response to this method
   *
   * You should only add one method reponse for every status code. The API allows it
   * for historical reasons, but will add a warning if this happens. If you do, your Method
   * will nondeterministically use one of the responses, and ignore the rest.
   */
  @MethodMetadata()
  public addMethodResponse(methodResponse: MethodResponse): void {
    const mr = this.methodResponses.find((x) => x.statusCode === methodResponse.statusCode);
    if (mr) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-apigateway:duplicateStatusCodes', `addMethodResponse called multiple times with statusCode=${methodResponse.statusCode}, deployment will be nondeterministic. Use a single addMethodResponse call to configure the entire response.`);
    }
    this.methodResponses.push(methodResponse);
  }

  /**
   * Get API Gateway Method's authorization type
   * @param options API Gateway Method's options to use
   * @param defaultMethodOptions API Gateway resource's default Method's options to use
   * @param authorizer Authorizer used for API Gateway Method
   * @returns API Gateway Method's authorizer type
   */
  private getMethodAuthorizationType(options: MethodOptions, defaultMethodOptions: MethodOptions, authorizer?: IAuthorizer): string {
    const authorizerAuthType = authorizer?.authorizationType;
    const optionsAuthType = options.authorizationType || defaultMethodOptions.authorizationType;
    const finalAuthType = authorizerAuthType || optionsAuthType || AuthorizationType.NONE;

    // if the authorizer defines an authorization type and we also have an explicit option set, check that they are the same
    if (authorizerAuthType && optionsAuthType && authorizerAuthType !== optionsAuthType) {
      throw new ValidationError(lit`AuthorizationTypeMismatch`, `${this.resource}/${this.httpMethod} - Authorization type is set to ${optionsAuthType} ` +
        `which is different from what is required by the authorizer [${authorizerAuthType}]`, this);
    }

    return finalAuthType;
  }

  /**
   * Warn when the integration maps a method request parameter that the method
   * does not declare. API Gateway rejects such a mapping at deploy time with
   * "Invalid mapping expression parameter specified".
   */
  private warnUndeclaredRequestParameters(resource: CfnMethod): string[] {
    const integration = resource.integration;
    if (!integration || Token.isUnresolved(integration)) {
      return [];
    }
    const integrationRequestParameters = (integration as CfnMethod.IntegrationProperty).requestParameters;
    if (!integrationRequestParameters || Token.isUnresolved(integrationRequestParameters)) {
      return [];
    }
    const methodRequestParameters = resource.requestParameters;
    if (methodRequestParameters && Token.isUnresolved(methodRequestParameters)) {
      return [];
    }

    for (const source of Object.values(integrationRequestParameters as Record<string, string>)) {
      if (typeof source !== 'string' || Token.isUnresolved(source)) {
        continue;
      }
      const match = DECLARABLE_METHOD_REQUEST_PARAMETER.exec(source);
      if (!match) {
        continue;
      }
      const [, location, name] = match;
      const declaration = `method.request.${SINGLE_VALUE_LOCATIONS[location] ?? location}.${name}`;
      if ((methodRequestParameters as Record<string, boolean | IResolvable> | undefined)?.[declaration] === undefined) {
        const proxyHint = source === 'method.request.path.proxy'
          ? ' For a proxy resource, you can also set \'autoConfigurePathParameter: true\' to configure both sides.'
          : '';
        Annotations.of(this).addWarningV2('@aws-cdk/aws-apigateway:undeclaredMethodRequestParameter', `the integration maps ${JSON.stringify(source)}, but the method does not declare it in 'requestParameters'. Deployment will fail with "Invalid mapping expression parameter specified". Add ${JSON.stringify(declaration)} to the method's 'requestParameters'.${proxyHint}`);
      }
    }
    return [];
  }

  private renderIntegration(bindResult: IntegrationConfig): CfnMethod.IntegrationProperty {
    const options = bindResult.options ?? {};
    let credentials;
    if (options.credentialsRole) {
      credentials = options.credentialsRole.roleArn;
    } else if (options.credentialsPassthrough) {
      // arn:aws:iam::*:user/*

      credentials = Stack.of(this).formatArn({ service: 'iam', region: '', account: '*', resource: 'user', arnFormat: ArnFormat.SLASH_RESOURCE_NAME, resourceName: '*' });
    }

    return {
      type: bindResult.type,
      uri: bindResult.uri,
      cacheKeyParameters: options.cacheKeyParameters,
      cacheNamespace: options.cacheNamespace,
      contentHandling: options.contentHandling,
      integrationHttpMethod: bindResult.integrationHttpMethod,
      requestParameters: options.requestParameters,
      requestTemplates: options.requestTemplates,
      passthroughBehavior: options.passthroughBehavior,
      integrationResponses: options.integrationResponses,
      connectionType: options.connectionType,
      connectionId: options.vpcLink ? options.vpcLink.vpcLinkId : undefined,
      credentials,
      timeoutInMillis: options.timeout?.toMilliseconds(),
      responseTransferMode: options.responseTransferMode,
    };
  }

  private renderMethodResponses(methodResponses: readonly MethodResponse[] | undefined): CfnMethod.MethodResponseProperty[] | undefined {
    if (!methodResponses) {
      // Fall back to nothing
      return undefined;
    }

    return methodResponses.map(mr => {
      let responseModels: {[contentType: string]: string} | undefined;

      if (mr.responseModels) {
        responseModels = Object.fromEntries(Object.entries(mr.responseModels)
          .map(([contentType, rm]) => [contentType, rm.modelId]));
      }

      const methodResponseProp = {
        statusCode: mr.statusCode,
        responseParameters: mr.responseParameters,
        responseModels,
      };

      return methodResponseProp;
    });
  }

  private renderRequestModels(requestModels: { [param: string]: IModel } | undefined): { [param: string]: string } | undefined {
    if (!requestModels) {
      // Fall back to nothing
      return undefined;
    }

    const models: {[param: string]: string} = {};
    for (const contentType in requestModels) {
      if (requestModels.hasOwnProperty(contentType)) {
        models[contentType] = requestModels[contentType].modelId;
      }
    }

    return models;
  }

  private requestValidatorId(options: MethodOptions): string | undefined {
    if (options.requestValidator && options.requestValidatorOptions) {
      throw new ValidationError(lit`MustBeOnlyRequestValidatorRequestValidatorOptions`, 'Only one of \'requestValidator\' or \'requestValidatorOptions\' must be specified.', this);
    }

    if (options.requestValidatorOptions) {
      const useUniqueId = FeatureFlags.of(this).isEnabled(APIGATEWAY_REQUEST_VALIDATOR_UNIQUE_ID);
      const id = useUniqueId
        ? `${Names.uniqueResourceName(new Construct(this, 'Validator'), {})}`
        : 'validator';
      const validator = (this.api as RestApi).addRequestValidator(id, options.requestValidatorOptions);
      return validator.requestValidatorId;
    }

    // For backward compatibility
    return options.requestValidator?.requestValidatorId;
  }

  /**
   * Returns the given named metric for this API method
   */
  @MethodMetadata()
  public metric(metricName: string, stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return new cloudwatch.Metric({
      namespace: 'AWS/ApiGateway',
      metricName,
      dimensionsMap: { ApiName: this.api.restApiName, Method: this.httpMethod, Resource: this.resource.path, Stage: stage.stageRef.stageName },
      ...props,
    }).attachTo(this);
  }

  /**
   * Metric for the number of client-side errors captured in a given period.
   *
   * @default - sum over 5 minutes
   */
  @MethodMetadata()
  public metricClientError(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics._4XxErrorSum, stage, props);
  }

  /**
   * Metric for the number of server-side errors captured in a given period.
   *
   * @default - sum over 5 minutes
   */
  @MethodMetadata()
  public metricServerError(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics._5XxErrorSum, stage, props);
  }

  /**
   * Metric for the number of requests served from the API cache in a given period.
   *
   * @default - sum over 5 minutes
   */
  @MethodMetadata()
  public metricCacheHitCount(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics.cacheHitCountSum, stage, props);
  }

  /**
   * Metric for the number of requests served from the backend in a given period,
   * when API caching is enabled.
   *
   * @default - sum over 5 minutes
   */
  @MethodMetadata()
  public metricCacheMissCount(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics.cacheMissCountSum, stage, props);
  }

  /**
   * Metric for the total number API requests in a given period.
   *
   * @default - sample count over 5 minutes
   */
  @MethodMetadata()
  public metricCount(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics.countSum, stage, {
      statistic: 'SampleCount',
      ...props,
    });
  }

  /**
   * Metric for the time between when API Gateway relays a request to the backend
   * and when it receives a response from the backend.
   *
   * @default - average over 5 minutes.
   */
  @MethodMetadata()
  public metricIntegrationLatency(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics.integrationLatencyAverage, stage, props);
  }

  /**
   * The time between when API Gateway receives a request from a client
   * and when it returns a response to the client.
   * The latency includes the integration latency and other API Gateway overhead.
   *
   * @default - average over 5 minutes.
   */
  @MethodMetadata()
  public metricLatency(stage: IStageRef, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.cannedMetric(ApiGatewayMetrics.latencyAverage, stage, props);
  }

  /**
   * Grants an IAM principal permission to invoke this method.
   * [disable-awslint:no-grants]
   *
   * @param grantee the principal
   */
  @MethodMetadata()
  public grantExecute(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions: ['execute-api:Invoke'],
      resourceArns: [this.methodArn],
    });
  }

  private cannedMetric(fn: (dims: {
    ApiName: string;
    Method: string;
    Resource: string;
    Stage: string;
  }) => cloudwatch.MetricProps, stage: IStageRef, props?: cloudwatch.MetricOptions) {
    return new cloudwatch.Metric({
      ...fn({ ApiName: this.api.restApiName, Method: this.httpMethod, Resource: this.resource.path, Stage: stage.stageRef.stageName }),
      ...props,
    }).attachTo(this);
  }
}

export enum AuthorizationType {
  /**
   * Open access.
   */
  NONE = 'NONE',

  /**
   * Use AWS IAM permissions.
   */
  IAM = 'AWS_IAM',

  /**
   * Use a custom authorizer.
   */
  CUSTOM = 'CUSTOM',

  /**
   * Use an AWS Cognito user pool.
   */
  COGNITO = 'COGNITO_USER_POOLS',
}

function pathForArn(path: string): string {
  return path.replace(/\{[^\}]*\}/g, '*'); // replace path parameters (like '{bookId}') with asterisk
}
