import type { IStageRef } from './apigateway.generated';
import type * as firehose from '../../aws-kinesisfirehose';
import { ArnFormat, FeatureFlags, Stack } from '../../core';
import { UnscopedValidationError, ValidationError } from '../../core/lib/errors';
import { lit } from '../../core/lib/private/literal-string';
import { APIGATEWAY_LOG_GROUP_DESTINATION_ARN_WITHOUT_WILDCARD } from '../../cx-api';
import type { ILogGroupRef } from '../../interfaces/generated/aws-logs-interfaces.generated';

/**
 * Access log destination for a RestApi Stage.
 */
export interface IAccessLogDestination {
  /**
   * Binds this destination to the RestApi Stage.
   */
  bind(stage: IStageRef): AccessLogDestinationConfig;
}

/**
 * Options when binding a log destination to a RestApi Stage.
 */
export interface AccessLogDestinationConfig {
  /**
   * The Amazon Resource Name (ARN) of the destination resource
   */
  readonly destinationArn: string;
}

/**
 * Use CloudWatch Logs as a custom access log destination for API Gateway.
 */
export class LogGroupLogDestination implements IAccessLogDestination {
  constructor(private readonly logGroup: ILogGroupRef) {
  }

  /**
   * Binds this destination to the CloudWatch Logs.
   */
  public bind(stage: IStageRef): AccessLogDestinationConfig {
    const isArnWithoutWildcard = FeatureFlags.of(stage).isEnabled(APIGATEWAY_LOG_GROUP_DESTINATION_ARN_WITHOUT_WILDCARD);
    if (isArnWithoutWildcard) {
      return {
        destinationArn: Stack.of(this.logGroup).formatArn({
          service: 'logs',
          account: this.logGroup.env.account,
          region: this.logGroup.env.region,
          resource: 'log-group',
          resourceName: this.logGroup.logGroupRef.logGroupName,
          arnFormat: ArnFormat.COLON_RESOURCE_NAME,
        }),
      };
    }
    return {
      destinationArn: this.logGroup.logGroupRef.logGroupArn,
    };
  }
}

/**
 * Use a Firehose delivery stream as a custom access log destination for API Gateway.
 */
export class FirehoseLogDestination implements IAccessLogDestination {
  constructor(private readonly stream: firehose.CfnDeliveryStream) {
  }

  /**
   * Binds this destination to the Firehose delivery stream.
   */
  public bind(stage: IStageRef): AccessLogDestinationConfig {
    if (!this.stream.deliveryStreamName?.startsWith('amazon-apigateway-')) {
      throw new ValidationError(lit`MustBeFirehoseDeliveryStream`, `Firehose delivery stream name for access log destination must begin with 'amazon-apigateway-', got '${this.stream.deliveryStreamName}'`, stage);
    }
    return {
      destinationArn: this.stream.attrArn,
    };
  }
}

/**
 * $context variables that can be used to customize access log pattern.
 */
export class AccessLogField {
  /**
   * The API callers AWS account ID.
   * @deprecated Use `contextCallerAccountId` or `contextOwnerAccountId` instead
   */
  public static contextAccountId() {
    return '$context.identity.accountId';
  }

  /**
   * The API callers AWS account ID.
   */
  public static contextCallerAccountId() {
    return '$context.identity.accountId';
  }

  /**
   * The API owner's AWS account ID.
   */
  public static contextOwnerAccountId() {
    return '$context.accountId';
  }

  /**
   * The identifier API Gateway assigns to your API.
   */
  public static contextApiId() {
    return '$context.apiId';
  }

  /**
   * A property of the claims returned from the Amazon Cognito user pool after the method caller is successfully authenticated.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-integrate-with-cognito.html
   *
   * @param property - A property key of the claims.
   */
  public static contextAuthorizerClaims(property: string) {
    return `$context.authorizer.claims.${property}`;
  }

  /**
   * The principal user identification associated with the token sent by the client and returned
   * from an API Gateway Lambda authorizer (formerly known as a custom authorizer).
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-use-lambda-authorizer.html
   */
  public static contextAuthorizerPrincipalId() {
    return '$context.authorizer.principalId';
  }

  /**
   * The stringified value of the specified key-value pair of the `context` map returned from an API Gateway Lambda authorizer function.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-use-lambda-authorizer.html
   * @param property - key of the context map.
   */
  public static contextAuthorizer(property: string) {
    return `$context.authorizer.${property}`;
  }

  /**
   * The AWS endpoint's request ID.
   */
  public static contextAwsEndpointRequestId() {
    return '$context.awsEndpointRequestId';
  }

  /**
   * The full domain name used to invoke the API. This should be the same as the incoming `Host` header.
   */
  public static contextDomainName() {
    return '$context.domainName';
  }

  /**
   * The first label of the `$context.domainName`. This is often used as a caller/customer identifier.
   */
  public static contextDomainPrefix() {
    return '$context.domainPrefix';
  }

  /**
   * A string containing an API Gateway error message.
   */
  public static contextErrorMessage() {
    return '$context.error.message';
  }

  /**
   * The quoted value of $context.error.message, namely "$context.error.message".
   */
  public static contextErrorMessageString() {
    return '$context.error.messageString';
  }

  /**
   * A type of GatewayResponse. This variable can only be used for simple variable substitution in a GatewayResponse body-mapping template,
   * which is not processed by the Velocity Template Language engine, and in access logging.
   *
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-logging.html
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/customize-gateway-responses.html
   */
  public static contextErrorResponseType() {
    return '$context.error.responseType';
  }

  /**
   * A string containing a detailed validation error message.
   */
  public static contextErrorValidationErrorString() {
    return '$context.error.validationErrorString';
  }

  /**
   * The extended ID that API Gateway assigns to the API request, which contains more useful information for debugging/troubleshooting.
   */
  public static contextExtendedRequestId() {
    return '$context.extendedRequestId';
  }

  /**
   * The HTTP method used. Valid values include: `DELETE`, `GET`, `HEAD`, `OPTIONS`, `PATCH`, `POST`, and `PUT`.
   */
  public static contextHttpMethod() {
    return '$context.httpMethod';
  }

  /**
   * The AWS account ID associated with the request.
   */
  public static contextIdentityAccountId() {
    return '$context.identity.accountId';
  }

  /**
   * For API methods that require an API key, this variable is the API key associated with the method request.
   * For methods that don't require an API key, this variable is
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-usage-plans.html
   */
  public static contextIdentityApiKey() {
    return '$context.identity.apiKey';
  }

  /**
   * The API key ID associated with an API request that requires an API key.
   */
  public static contextIdentityApiKeyId() {
    return '$context.identity.apiKeyId';
  }

  /**
   * The principal identifier of the caller making the request.
   */
  public static contextIdentityCaller() {
    return '$context.identity.caller';
  }

  /**
   * The Amazon Cognito authentication provider used by the caller making the request.
   * Available only if the request was signed with Amazon Cognito credentials.
   * @see https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-identity.html
   */
  public static contextIdentityCognitoAuthenticationProvider() {
    return '$context.identity.cognitoAuthenticationProvider';
  }

  /**
   * The Amazon Cognito authentication type of the caller making the request.
   * Available only if the request was signed with Amazon Cognito credentials.
   */
  public static contextIdentityCognitoAuthenticationType() {
    return '$context.identity.cognitoAuthenticationType';
  }

  /**
   * The Amazon Cognito identity ID of the caller making the request. Available only if the request was signed with Amazon Cognito credentials.
   */
  public static contextIdentityCognitoIdentityId() {
    return '$context.identity.cognitoIdentityId';
  }

  /**
   * The Amazon Cognito identity pool ID of the caller making the request.
   * Available only if the request was signed with Amazon Cognito credentials.
   */
  public static contextIdentityCognitoIdentityPoolId() {
    return '$context.identity.cognitoIdentityPoolId';
  }

  /**
   * The AWS organization ID.
   */
  public static contextIdentityPrincipalOrgId() {
    return '$context.identity.principalOrgId';
  }

  /**
   * The source IP address of the TCP connection making the request to API Gateway.
   * Warning: You should not trust this value if there is any chance that the `X-Forwarded-For` header could be forged.
   */
  public static contextIdentitySourceIp() {
    return '$context.identity.sourceIp';
  }

  /**
   * The PEM-encoded client certificate that the client presented during mutual TLS authentication.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertPem() {
    return '$context.identity.clientCert.clientCertPem';
  }

  /**
   * The distinguished name of the subject of the certificate that a client presents.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertSubjectDN() {
    return '$context.identity.clientCert.subjectDN';
  }

  /**
   * The distinguished name of the issuer of the certificate that a client presents.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertIssunerDN() {
    return '$context.identity.clientCert.issuerDN';
  }

  /**
   * The serial number of the certificate.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertSerialNumber() {
    return '$context.identity.clientCert.serialNumber';
  }

  /**
   * The date before which the certificate is invalid.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertValidityNotBefore() {
    return '$context.identity.clientCert.validity.notBefore';
  }

  /**
   * The date after which the certificate is invalid.
   * Present when a client accesses an API by using a custom domain name that has mutual TLS enabled.
   * Present only in access logs if mutual TLS authentication fails.
   */

  public static contextIdentityClientCertValidityNotAfter() {
    return '$context.identity.clientCert.validity.notAfter';
  }

  /**
   * The principal identifier of the user making the request. Used in Lambda authorizers.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-lambda-authorizer-output.html
   */
  public static contextIdentityUser() {
    return '$context.identity.user';
  }

  /**
   * The User-Agent header of the API caller.
   */
  public static contextIdentityUserAgent() {
    return '$context.identity.userAgent';
  }

  /**
   * The Amazon Resource Name (ARN) of the effective user identified after authentication.
   * @see https://docs.aws.amazon.com/IAM/latest/UserGuide/id_users.html
   */
  public static contextIdentityUserArn() {
    return '$context.identity.userArn';
  }

  /**
   * The request path.
   * For example, for a non-proxy request URL of `https://{rest-api-id}.execute-api.{region}.amazonaws.com/{stage}/root/child`,
   * this value is `/{stage}/root/child`.
   */
  public static contextPath() {
    return '$context.path';
  }

  /**
   * The request protocol, for example, HTTP/1.1.
   */
  public static contextProtocol() {
    return '$context.protocol';
  }

  /**
   * The ID that API Gateway assigns to the API request.
   */
  public static contextRequestId() {
    return '$context.requestId';
  }

  /**
   * The request header override.
   * If this parameter is defined, it contains the headers to be used instead of the HTTP Headers that are defined in the Integration Request pane.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-override-request-response-parameters.html
   */
  public static contextRequestOverrideHeader(headerName: string) {
    return `$context.requestOverride.header.${headerName}`;
  }

  /**
   * The request path override. If this parameter is defined,
   * it contains the request path to be used instead of the URL Path Parameters that are defined in the Integration Request pane.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-override-request-response-parameters.html
   */
  public static contextRequestOverridePath(pathName: string) {
    return `$context.requestOverride.path.${pathName}`;
  }

  /**
   * The request query string override.
   * If this parameter is defined, it contains the request query strings to be used instead
   * of the URL Query String Parameters that are defined in the Integration Request pane.
   */
  public static contextRequestOverrideQuerystring(querystringName: string) {
    return `$context.requestOverride.querystring.${querystringName}`;
  }

  /**
   * The response header override.
   * If this parameter is defined, it contains the header to be returned instead of the Response header
   * that is defined as the Default mapping in the Integration Response pane.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-override-request-response-parameters.html
   */
  public static contextResponseOverrideHeader(headerName: string) {
    return `$context.responseOverride.header.${headerName}`;
  }

  /**
   * The response status code override.
   * If this parameter is defined, it contains the status code to be returned instead of the Method response status
   * that is defined as the Default mapping in the Integration Response pane.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-override-request-response-parameters.html
   */
  public static contextResponseOverrideStatus() {
    return '$context.responseOverride.status';
  }

  /**
   * The CLF-formatted request time (dd/MMM/yyyy:HH:mm:ss +-hhmm).
   */
  public static contextRequestTime() {
    return '$context.requestTime';
  }

  /**
   * The Epoch-formatted request time.
   */
  public static contextRequestTimeEpoch() {
    return '$context.requestTimeEpoch';
  }

  /**
   * The identifier that API Gateway assigns to your resource.
   */
  public static contextResourceId() {
    return '$context.resourceId';
  }

  /**
   * The path to your resource.
   * For example, for the non-proxy request URI of `https://{rest-api-id.execute-api.{region}.amazonaws.com/{stage}/root/child`,
   * The $context.resourcePath value is `/root/child`.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-create-api-step-by-step.html
   */
  public static contextResourcePath() {
    return '$context.resourcePath';
  }

  /**
   * The deployment stage of the API request (for example, `Beta` or `Prod`).
   */
  public static contextStage() {
    return '$context.stage';
  }

  /**
   * The response received from AWS WAF: `WAF_ALLOW` or `WAF_BLOCK`. Will not be set if the stage is not associated with a web ACL.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-control-access-aws-waf.html
   */
  public static contextWafResponseCode() {
    return '$context.wafResponseCode';
  }

  /**
   * The complete ARN of the web ACL that is used to decide whether to allow or block the request.
   * Will not be set if the stage is not associated with a web ACL.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-control-access-aws-waf.html
   */
  public static contextWebaclArn() {
    return '$context.webaclArn';
  }

  /**
   * The trace ID for the X-Ray trace.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-enabling-xray.html
   */
  public static contextXrayTraceId() {
    return '$context.xrayTraceId';
  }

  /**
   * The authorizer latency in ms.
   */
  public static contextAuthorizerIntegrationLatency() {
    return '$context.authorizer.integrationLatency';
  }

  /**
   * The integration latency in ms.
   */
  public static contextIntegrationLatency() {
    return '$context.integrationLatency';
  }

  /**
   * For Lambda proxy integration, this parameter represents the status code returned from AWS Lambda,
   * not from the backend Lambda function.
   */
  public static contextIntegrationStatus() {
    return '$context.integrationStatus';
  }

  /**
   * The response latency in ms.
   */
  public static contextResponseLatency() {
    return '$context.responseLatency';
  }

  /**
   * The response payload length.
   */
  public static contextResponseLength() {
    return '$context.responseLength';
  }

  /**
   * The method response status.
   */
  public static contextStatus() {
    return '$context.status';
  }

  /**
   * The authorization error message.
   */
  public static contextAuthorizeError() {
    return '$context.authorize.error';
  }

  /**
   * The authorization latency in ms.
   */
  public static contextAuthorizeLatency() {
    return '$context.authorize.latency';
  }

  /**
   * The status code returned from an authorization attempt.
   */
  public static contextAuthorizeStatus() {
    return '$context.authorize.status';
  }

  /**
   * The error message returned from an authorizer.
   */
  public static contextAuthorizerError() {
    return '$context.authorizer.error';
  }

  /**
   * The status code returned from a Lambda authorizer.
   */
  public static contextAuthorizerIntegrationStatus() {
    return '$context.authorizer.integrationStatus';
  }

  /**
   * The authorizer latency in ms.
   */
  public static contextAuthorizerLatency() {
    return '$context.authorizer.latency';
  }

  /**
   * The AWS endpoint's request ID.
   */
  public static contextAuthorizerRequestId() {
    return '$context.authorizer.requestId';
  }

  /**
   * The status code returned from an authorizer.
   */
  public static contextAuthorizerStatus() {
    return '$context.authorizer.status';
  }

  /**
   * The error message returned from an authentication attempt.
   */
  public static contextAuthenticateError() {
    return '$context.authenticate.error';
  }

  /**
   * The authentication latency in ms.
   */
  public static contextAuthenticateLatency() {
    return '$context.authenticate.latency';
  }

  /**
   * The status code returned from an authentication attempt.
   */
  public static contextAuthenticateStatus() {
    return '$context.authenticate.status';
  }

  /**
   * The path for an API mapping that an incoming request matched.
   * Applicable when a client uses a custom domain name to access an API. For example if a client sends a request to
   * https://api.example.com/v1/orders/1234, and the request matches the API mapping with the path v1/orders, the value is v1/orders.
   * @see https://docs.aws.amazon.com/en_jp/apigateway/latest/developerguide/rest-api-mappings.html
   */
  public static contextCustomDomainBasePathMatched() {
    return '$context.customDomain.basePathMatched';
  }

  /**
   * A string that contains an integration error message.
   */
  public static contextIntegrationErrorMessage() {
    return '$context.integrationErrorMessage';
  }

  /**
   * The error message returned from AWS WAF.
   */
  public static contextWafError() {
    return '$context.waf.error';
  }

  /**
   * The AWS WAF latency in ms.
   */
  public static contextWafLatency() {
    return '$context.waf.latency';
  }

  /**
   * The status code returned from AWS WAF.
   */
  public static contextWafStatus() {
    return '$context.waf.status';
  }

  /**
   * The event type: CONNECT, MESSAGE, or DISCONNECT.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/websocket-api-logging.html
   */
  public static contextEventType() {
    return '$context.eventType';
  }

  /**
   * The selected route key.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/websocket-api-logging.html
   */
  public static contextRouteKey() {
    return '$context.routeKey';
  }

  /**
   * A unique ID for the connection that can be used to make a callback to the client.
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/websocket-api-logging.html
   */
  public static contextConnectionId() {
    return '$context.connectionId';
  }
}

/**
 * Properties for controlling items output in JSON standard format
 */
export interface JsonWithStandardFieldProps {
  /**
   * If this flag is enabled, the source IP of request will be output to the log
   *
   * @default true
   */
  readonly ip?: boolean;
  /**
   * If this flag is enabled, the principal identifier of the caller will be output to the log
   *
   * @default true
   */
  readonly caller?: boolean;
  /**
   * If this flag is enabled, the principal identifier of the user will be output to the log
   *
   * @default true
   */
  readonly user?: boolean;
  /**
   * If this flag is enabled, the CLF-formatted request time((dd/MMM/yyyy:HH:mm:ss +-hhmm) will be output to the log
   *
   * @default true
   */
  readonly requestTime?: boolean;
  /**
   * If this flag is enabled, the http method will be output to the log
   *
   * @default true
   */
  readonly httpMethod?: boolean;
  /**
   * If this flag is enabled, the path to your resource will be output to the log
   *
   * @default true
   */
  readonly resourcePath?: boolean;
  /**
   * If this flag is enabled, the method response status will be output to the log
   *
   * @default true
   */
  readonly status?: boolean;
  /**
   * If this flag is enabled, the request protocol will be output to the log
   *
   * @default true
   */
  readonly protocol?: boolean;
  /**
   * If this flag is enabled, the response payload length will be output to the log
   *
   * @default true
   */
  readonly responseLength?: boolean;
  /**
   * Extra fields to add to the JSON object, after the standard fields. Each key becomes a field name and each
   * value is the format string for that field, typically one of the `AccessLogField` helpers.
   *
   * A key cannot be `requestId` or the name of a standard field that is turned on. Turn the standard field off first
   * to replace it; the replacement keeps the position of the standard field.
   *
   * @default - no additional fields
   */
  readonly additionalFields?: { [key: string]: string };
}

/**
 * factory methods for access log format.
 */
export class AccessLogFormat {
  /**
   * Custom log format.
   * You can create any log format string. You can easily get the $ context variable by using the methods of AccessLogField.
   * @example
   *
   *  apigateway.AccessLogFormat.custom(JSON.stringify({
   *      requestId: apigateway.AccessLogField.contextRequestId(),
   *      sourceIp: apigateway.AccessLogField.contextIdentitySourceIp(),
   *      method: apigateway.AccessLogField.contextHttpMethod(),
   *      userContext: {
   *        sub: apigateway.AccessLogField.contextAuthorizerClaims('sub'),
   *        email: apigateway.AccessLogField.contextAuthorizerClaims('email')
   *      }
   *   }))
   */
  public static custom(format: string): AccessLogFormat {
    return new AccessLogFormat(format);
  }

  /**
   * Generate Common Log Format.
   */
  public static clf(): AccessLogFormat {
    const requester = [AccessLogField.contextIdentitySourceIp(), AccessLogField.contextIdentityCaller(), AccessLogField.contextIdentityUser()].join(' ');
    const requestTime = AccessLogField.contextRequestTime();
    const request = [AccessLogField.contextHttpMethod(), AccessLogField.contextResourcePath(), AccessLogField.contextProtocol()].join(' ');
    const status = [AccessLogField.contextStatus(), AccessLogField.contextResponseLength(), AccessLogField.contextRequestId()].join(' ');

    return new AccessLogFormat(`${requester} [${requestTime}] "${request}" ${status}`);
  }

  /**
   * Access log will be produced in the JSON format with a set of fields most useful in the access log. All fields are turned on by default with the
   * option to turn off specific fields, and extra fields can be added with `additionalFields`.
   */
  public static jsonWithStandardFields(fields: JsonWithStandardFieldProps = {}): AccessLogFormat {
    // every standard field is on unless it is switched off
    const on = (flag?: boolean) => flag ?? true;
    const standard: { [key: string]: string | undefined } = {
      requestId: AccessLogField.contextRequestId(),
      ip: on(fields.ip) ? AccessLogField.contextIdentitySourceIp() : undefined,
      user: on(fields.user) ? AccessLogField.contextIdentityUser() : undefined,
      caller: on(fields.caller) ? AccessLogField.contextIdentityCaller() : undefined,
      requestTime: on(fields.requestTime) ? AccessLogField.contextRequestTime() : undefined,
      httpMethod: on(fields.httpMethod) ? AccessLogField.contextHttpMethod() : undefined,
      resourcePath: on(fields.resourcePath) ? AccessLogField.contextResourcePath() : undefined,
      status: on(fields.status) ? AccessLogField.contextStatus() : undefined,
      protocol: on(fields.protocol) ? AccessLogField.contextProtocol() : undefined,
      responseLength: on(fields.responseLength) ? AccessLogField.contextResponseLength() : undefined,
    };
    for (const key of Object.keys(fields.additionalFields ?? {})) {
      if (Object.prototype.hasOwnProperty.call(standard, key) && standard[key] !== undefined) {
        throw new UnscopedValidationError(lit`AccessLogAdditionalFieldClash`, `additionalFields cannot contain '${key}': it is already in the log format. Turn the standard field off to replace it`);
      }
    }
    return this.custom(JSON.stringify({ ...standard, ...fields.additionalFields }));
  }

  /**
   * A API Gateway custom access log format
   */
  private readonly format: string;

  constructor(format: string) {
    this.format = format;
  }

  /**
   * Output a format string to be used with CloudFormation.
   */
  public toString(): string {
    return this.format;
  }
}
