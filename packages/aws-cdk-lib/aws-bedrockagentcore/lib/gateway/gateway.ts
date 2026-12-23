import type { Construct } from 'constructs';
// Internal imports
import { gatewayArnPatternForName } from './gateway-arn-pattern';
import type { GatewayExceptionLevel, IGateway } from './gateway-base';
import { GatewayBase } from './gateway-base';
import type { IGatewayAuthorizerConfig } from './inbound-auth/authorizer';
import { GatewayAuthorizer, GatewayAuthorizerType } from './inbound-auth/authorizer';
import type { IInterceptor, InterceptorBindConfig } from './interceptor';
import { InterceptionPoint } from './interceptor';
import type { ICredentialProviderConfig } from './outbound-auth/credential-provider';
import { GATEWAY_KMS_KEY_PERMS } from './perms';
import type { IGatewayProtocolConfig } from './protocol';
import { McpGatewaySearchType, McpProtocolConfiguration, MCPProtocolVersion } from './protocol';
import type { IRestApi } from '../../../aws-apigateway';
import * as bedrockagentcore from '../../../aws-bedrockagentcore';
import * as cognito from '../../../aws-cognito';
import * as iam from '../../../aws-iam';
import type * as kms from '../../../aws-kms';
import type { IPolicyEngine } from '../policy/policy-engine-base';
import type { ApiSchema } from './targets/schema/api-schema';
import type { ToolSchema } from './targets/schema/tool-schema';
import { GatewayTarget } from './targets/target';
import type { ApiGatewayToolConfiguration, MetadataConfiguration } from './targets/target-configuration';
import type { IFunction } from '../../../aws-lambda';
import { Annotations, Stack, Token, Lazy, Names } from '../../../core';
import { ValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../../core/lib/metadata-resource';
import { propertyInjectable } from '../../../core/lib/prop-injectable';
import { validateStringFieldLength, validateFieldPattern } from '../common/validation-helpers';

/**
 * Host name pattern for `DomainOverride` domains, from the AgentCore control plane API reference.
 * @see https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_DomainOverride.html
 */
const DOMAIN_OVERRIDE_DOMAIN_PATTERN =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?))+$/;

/**
 * The enforcement mode for a policy engine associated with a gateway.
 *
 */

/******************************************************************************
 *                                Props
 *****************************************************************************/

/**
 * Options for adding a Lambda target to a gateway
 */
export interface AddLambdaTargetOptions {
  /**
   * The name of the gateway target
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * @default - No description
   */
  readonly description?: string;

  /**
   * The Lambda function to associate with this target
   */
  readonly lambdaFunction: IFunction;

  /**
   * The tool schema defining the available tools
   */
  readonly toolSchema: ToolSchema;

  /**
   * Credential providers for authentication
   * @default - [GatewayCredentialProvider.iamRole()]
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];
}

/**
 * Options for adding an OpenAPI target to a gateway
 */
export interface AddOpenApiTargetOptions {
  /**
   * The name of the gateway target
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * @default - No description
   */
  readonly description?: string;

  /**
   * The OpenAPI schema defining the API
   */
  readonly apiSchema: ApiSchema;

  /**
   * Whether to validate the OpenAPI schema or not
   * Note: Validation is only performed for inline and asset-based schema and  during CDK synthesis.
   * S3 schemas cannot be validated at synthesis time.
   * @default true
   */
  readonly validateOpenApiSchema?: boolean;

  /**
   * Credential providers for outbound authentication (OpenAPI targets use API Key or OAuth, not IAM).
   *
   * @default - none (no credential configuration on the target; supply providers for secured backends)
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];
}

/**
 * Options for adding a Smithy target to a gateway
 */
export interface AddSmithyTargetOptions {
  /**
   * The name of the gateway target
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * @default - No description
   */
  readonly description?: string;

  /**
   * The Smithy model defining the API
   */
  readonly smithyModel: ApiSchema;

  /**
   * Credential providers for authentication
   * @default - [GatewayCredentialProvider.iamRole()]
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];
}

/**
 * Options for adding an MCP Server target to a gateway
 */
export interface AddMcpServerTargetOptions {
  /**
   * The name of the gateway target
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * @default - No description
   */
  readonly description?: string;

  /**
   * The HTTPS endpoint URL of the MCP server
   *
   * The endpoint must:
   * - Use HTTPS protocol
   * - Be properly URL-encoded
   * - Point to an MCP server that implements tool capabilities
   */
  readonly endpoint: string;

  /**
   * Credential providers for authentication
   *
   * MCP servers require explicit authentication configuration.
   * OAuth2 is strongly recommended over NoAuth.
   */
  readonly credentialProviderConfigurations: ICredentialProviderConfig[];
}

/**
 * Options for adding an API Gateway target to a gateway
 */
export interface AddApiGatewayTargetOptions {
  /**
   * The name of the gateway target
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * @default - No description
   */
  readonly description?: string;

  /**
   * The REST API to integrate with
   * Must be in the same account and region as the gateway
   * [disable-awslint:prefer-ref-interface]
   */
  readonly restApi: IRestApi;

  /**
   * The stage name of the REST API
   * @default - Uses the deployment stage from the RestApi (restApi.deploymentStage.stageName)
   */
  readonly stage?: string;

  /**
   * Tool configuration defining which operations to expose
   */
  readonly apiGatewayToolConfiguration: ApiGatewayToolConfiguration;

  /**
   * Credential providers for authentication
   * API Gateway targets support IAM and API key authentication
   * @default - Empty array (service handles IAM automatically)
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];

  /**
   * Metadata configuration for passing headers and query parameters
   * Allows you to pass additional context through headers and query parameters
   * @default - No metadata configuration
   */
  readonly metadataConfiguration?: MetadataConfiguration;
}

/**
 * The enforcement mode for a policy engine associated with a gateway.
 *
 */
export class PolicyEngineMode {
  /**
   * Evaluates actions and adds traces but does not enforce decisions.
   * Use this mode for testing and validation before enabling enforcement.
   */
  public static readonly LOG_ONLY = new PolicyEngineMode('LOG_ONLY');

  /**
   * Enforces decisions by allowing or denying agent operations based on Cedar policies.
   */
  public static readonly ENFORCE = new PolicyEngineMode('ENFORCE');

  /**
   * A policy engine mode that this version of the CDK does not model.
   *
   * Prefer the static members above. Use this when the service has added a mode
   * that the CDK has no member for yet: the CloudFormation registry schemas that
   * validate the synthesized template ship with `aws-cdk-lib` and refresh on
   * release, while the members above are added by hand, so a released CDK can
   * accept a mode before it models one.
   *
   * @param value - the raw mode value to pass to CloudFormation
   */
  public static of(value: string): PolicyEngineMode {
    return new PolicyEngineMode(value);
  }

  /**
   * The string value of the policy engine mode.
   */
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}

/**
 * Configuration for associating a policy engine with a gateway.
 *
 * When configured, the policy engine intercepts all agent requests through this
 * gateway and evaluates them against the defined Cedar policies.
 * [disable-awslint:prefer-ref-interface]
 */
export interface GatewayPolicyEngineConfig {
  /**
   * The policy engine to associate with this gateway.
   * [disable-awslint:prefer-ref-interface]
   */
  readonly policyEngine: IPolicyEngine;

  /**
   * The enforcement mode for the policy engine.
   *
   * - `ENFORCE`: Actively allows or denies requests based on Cedar policy evaluation.
   * - `LOG_ONLY`: Evaluates and logs decisions without enforcing them. Every tool call
   *   succeeds regardless of any `forbid` policy, so this is intended for testing a policy
   *   against real traffic and is not recommended for production.
   *
   * @default PolicyEngineMode.ENFORCE
   */
  readonly mode?: PolicyEngineMode;
}

/**
 * Public domain names for a gateway that clients reach through your own proxy or custom domain.
 *
 * When set, the gateway advertises these domains instead of the inbound `Host` header in the
 * URLs that it returns for OAuth discovery, such as the protected resource metadata and the
 * `WWW-Authenticate` challenge.
 *
 * @see https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_DomainOverride.html
 */
export interface GatewayDomainOverride {
  /**
   * The default public domain name for the gateway.
   *
   * The gateway advertises this domain when a request doesn't select a specific domain.
   * Must be a host name with at least two labels (for example `mcp.example.com`),
   * 1 to 253 characters long.
   */
  readonly defaultDomain: string;

  /**
   * Additional public domain names for the gateway, up to 10.
   *
   * A request selects one of these domains, or the default domain, with the
   * `x-amzn-bedrock-agentcore-gateway-domain` header. The list must not repeat
   * `defaultDomain` or contain the same domain more than once.
   *
   * @default - No alternate domains
   */
  readonly alternateDomains?: string[];
}

/**
 * Properties for defining a Gateway
 */
export interface GatewayProps {
  /**
   * The name of the gateway
   * Valid characters are a-z, A-Z, 0-9, _ (underscore) and - (hyphen)
   * The name must be unique within your account
   * @default - auto generate
   */
  readonly gatewayName?: string;

  /**
   * Optional description for the gateway
   * Valid characters are a-z, A-Z, 0-9, _ (underscore), - (hyphen) and spaces
   * The description can have up to 200 characters
   * @default - No description
   */
  readonly description?: string;

  /**
   * The protocol configuration for the gateway
   * @default - A default protocol configuration will be created using MCP with following params
   *  supportedVersions: [MCPProtocolVersion.MCP_2025_03_26],
   *  searchType: McpGatewaySearchType.SEMANTIC,
   *  instructions: "Default gateway to connect to external MCP tools",
   */
  readonly protocolConfiguration?: IGatewayProtocolConfig;

  /**
   * The authorizer configuration for the gateway
   * @default - A default authorizer will be created using Cognito
   */
  readonly authorizerConfiguration?: IGatewayAuthorizerConfig;

  /**
   * The verbosity of exception messages
   * Use DEBUG mode to see granular exception messages from a Gateway
   * @default - Exception messages are sanitized for presentation to end users
   */
  readonly exceptionLevel?: GatewayExceptionLevel;

  /**
   * The AWS KMS key used to encrypt data associated with the gateway
   * @default - No encryption
   */
  readonly kmsKey?: kms.IKey;

  /**
   * The IAM role that provides permissions for the gateway to access AWS services
   * @default - A new role will be created
   */
  readonly role?: iam.IRole;

  /**
   * Tags for the gateway
   * A list of key:value pairs of tags to apply to this Gateway resource
   * @default - No tags
   */
  readonly tags?: { [key: string]: string };

  /**
   * Interceptor configurations for the gateway
   *
   * Interceptors allow you to run custom code during each gateway invocation:
   * - REQUEST interceptors execute before the gateway calls the target
   * - RESPONSE interceptors execute after the target responds
   *
   * A gateway can have at most one REQUEST interceptor and one RESPONSE interceptor.
   *
   * @default - No interceptors
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-interceptors.html
   */
  readonly interceptorConfigurations?: IInterceptor[];

  /**
   * The policy engine configuration for this gateway.
   *
   * When provided, the specified policy engine will be associated with this gateway.
   * All agent requests through this gateway will be evaluated against the Cedar policies
   * defined in the policy engine.
   *
   * @default - No policy engine (requests are not subject to Cedar policy authorization)
   */
  readonly policyEngineConfiguration?: GatewayPolicyEngineConfig;

  /**
   * Public domain names that the gateway advertises in its OAuth discovery URLs
   * instead of the inbound `Host` header.
   *
   * Use this when clients reach the gateway through your own proxy or custom domain,
   * for example Amazon CloudFront or an Application Load Balancer.
   *
   * @default - No domain override. The gateway advertises the inbound `Host` header.
   * @see https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateGateway.html#bedrockagentcorecontrol-CreateGateway-request-domainOverride
   */
  readonly domainOverride?: GatewayDomainOverride;
}

/**
 * Attributes for importing an existing Gateway
 */
export interface GatewayAttributes {
  /**
   * The ARN of the gateway
   */
  readonly gatewayArn: string;

  /**
   * The ID of the gateway
   */
  readonly gatewayId: string;

  /**
   * The name of the gateway
   */
  readonly gatewayName: string;

  /**
   * The IAM role that provides permissions for the gateway
   */
  readonly role: iam.IRole;
}

/******************************************************************************
 *                                Class
 *****************************************************************************/
/**
 * Gateway resource for AWS Bedrock Agent Core.
 * Serves as an integration point between your agent and external services.
 *
 * @resource AWS::BedrockAgentCore::Gateway
 * @see https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateGateway.html
 */
@propertyInjectable
export class Gateway extends GatewayBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-bedrockagentcore.Gateway';
  /**
   * Import an existing Gateway using its attributes
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param attrs - The attributes of the existing Gateway
   * @returns An IGateway instance representing the imported gateway
   */
  public static fromGatewayAttributes(
    scope: Construct,
    id: string,
    attrs: GatewayAttributes,
  ): IGateway {
    class ImportedGateway extends GatewayBase {
      public readonly gatewayArn = attrs.gatewayArn;
      public readonly gatewayId = attrs.gatewayId;
      public readonly gatewayName = attrs.gatewayName;
      public readonly description = undefined;
      public readonly protocolConfiguration: IGatewayProtocolConfig;
      public readonly authorizerConfiguration: IGatewayAuthorizerConfig;
      public readonly exceptionLevel = undefined;
      public readonly kmsKey = undefined;
      public readonly role = attrs.role;
      public readonly gatewayUrl = undefined;
      public readonly status = undefined;
      public readonly statusReason = undefined;
      public readonly createdAt = undefined;
      public readonly updatedAt = undefined;

      constructor(s: Construct, i: string) {
        super(s, i);
        // Create placeholder protocol and authorizer configurations
        this.protocolConfiguration = new McpProtocolConfiguration({
          supportedVersions: [MCPProtocolVersion.MCP_2025_03_26],
          searchType: McpGatewaySearchType.SEMANTIC,
          instructions: 'Imported gateway',
        });
        this.authorizerConfiguration = GatewayAuthorizer.usingAwsIam();
      }
    }
    return new ImportedGateway(scope, id);
  }

  /**
   * The ARN of the gateway
   * @attribute
   */
  public readonly gatewayArn: string;

  /**
   * The unique identifier of the gateway
   * @attribute
   */
  public readonly gatewayId: string;

  /**
   * The name of the gateway
   */
  public readonly gatewayName: string;

  /**
   * The description of the gateway
   */
  public readonly description?: string;

  /**
   * The protocol configuration for the gateway
   */
  public readonly protocolConfiguration: IGatewayProtocolConfig;

  /**
   * The authorizer configuration for the gateway
   */
  public readonly authorizerConfiguration: IGatewayAuthorizerConfig;

  /**
   * The exception level for the gateway
   */
  public readonly exceptionLevel?: GatewayExceptionLevel;

  /**
   * The KMS key used for encryption
   */
  public readonly kmsKey?: kms.IKey;

  /**
   * The IAM role for the gateway
   */
  public readonly role: iam.IRole;

  /**
   * The URL endpoint for the gateway
   * @attribute
   */
  public readonly gatewayUrl?: string;

  /**
   * The status of the gateway
   * @attribute
   */
  public readonly status?: string;

  /**
   * The status reasons for the gateway
   * @attribute
   */
  public readonly statusReason?: string[];

  /**
   * Timestamp when the gateway was created
   * @attribute
   */
  public readonly createdAt?: string;

  /**
   * Timestamp when the gateway was last updated
   * @attribute
   */
  public readonly updatedAt?: string;

  /**
   * Tags applied to the gateway
   */
  public readonly tags?: { [key: string]: string };

  /**
   * The Cognito User Pool created for the gateway (if using default Cognito authorizer)
   */
  public userPool?: cognito.IUserPool;

  /**
   * The Cognito User Pool Client created for the gateway (if using default Cognito authorizer)
   */
  public userPoolClient?: cognito.IUserPoolClient;

  /**
   * The REQUEST interceptor configuration
   * @internal
   */
  private requestInterceptorConfig?: InterceptorBindConfig;

  /**
   * The RESPONSE interceptor configuration
   * @internal
   */
  private responseInterceptorConfig?: InterceptorBindConfig;

  /**
   * The policy engine configuration associated with this gateway.
   */
  public readonly policyEngineConfiguration?: GatewayPolicyEngineConfig;

  /**
   * The public domain names that the gateway advertises in its OAuth discovery URLs.
   */
  public readonly domainOverride?: GatewayDomainOverride;

  /**
   * The Cognito User Pool Domain created for the gateway (if using default Cognito authorizer)
   */
  public userPoolDomain?: cognito.IUserPoolDomain;

  /**
   * The Cognito Resource Server created for the gateway (if using default Cognito authorizer)
   */
  public resourceServer?: cognito.IUserPoolResourceServer;

  /**
   * The OAuth2 token endpoint URL for client credentials flow.
   * Only available when using the default Cognito authorizer.
   */
  public readonly tokenEndpointUrl?: string;

  /**
   * The OAuth2 scope strings for client credentials flow.
   * Only available when using the default Cognito authorizer.
   */
  public readonly oauthScopes?: string[];

  constructor(scope: Construct, id: string, props: GatewayProps = {}) {
    super(scope, id, {
      // Maximum name length of 48 characters is chosen instead of 100 characters that mentioned in documentation below,
      // due to failure in CF deployment when more than 48 characters used
      // @see https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-bedrockagentcore-gateway.html#cfn-bedrockagentcore-gateway-name
      physicalName: props.gatewayName ??
        Lazy.string({ produce: () => Names.uniqueResourceName(this, { maxLength: 48 }) }),
    });

    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);
    // ------------------------------------------------------
    // Assignments
    // ------------------------------------------------------

    this.gatewayName = this.physicalName;
    this.validateGatewayName(this.gatewayName);

    this.description = props.description;
    if (this.description) {
      this.validateDescription(this.description);
    }

    this.kmsKey = props.kmsKey;
    this.role = props.role ?? this.createGatewayRole();

    if (this.kmsKey && this.role) {
      this.kmsKey.grantEncryptDecrypt(this.role);
    }

    this.protocolConfiguration = props.protocolConfiguration ?? this.createDefaultMcpProtocolConfiguration();
    if (props.authorizerConfiguration) {
      this.authorizerConfiguration = props.authorizerConfiguration;
    } else {
      const defaultCognitoAuth = this.createDefaultCognitoAuthorizerConfig();
      this.authorizerConfiguration = defaultCognitoAuth.authorizerConfig;
      this.tokenEndpointUrl = defaultCognitoAuth.tokenEndpointUrl;
      this.oauthScopes = defaultCognitoAuth.oauthScopes;
    }
    if (this.authorizerConfiguration.authorizerType === GatewayAuthorizerType.NONE) {
      Annotations.of(this).addWarningV2(
        'aws-cdk-lib.aws-bedrockagentcore:noAuthGateway',
        'This gateway has no inbound authorization. The endpoint will be publicly accessible without credentials. Ensure you have implemented compensating security controls such as Gateway Interceptors. See https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-inbound-auth.html#gateway-inbound-auth-none',
      );
    }
    this.exceptionLevel = props.exceptionLevel;

    this.tags = props.tags ?? {};

    // Validate tags
    if (props.tags) {
      for (const key of Object.keys(props.tags)) {
        if (!Token.isUnresolved(key) && key.toLowerCase().startsWith('aws:')) {
          throw new ValidationError(lit`InvalidTagKey`, `Tag key "${key}" cannot start with "aws:" as this prefix is reserved by AWS`, this);
        }
      }
    }

    // Initialize interceptors from props
    if (props.interceptorConfigurations) {
      this.validateAndInitializeInterceptors(props.interceptorConfigurations);
    }

    this.policyEngineConfiguration = props.policyEngineConfiguration;

    this.domainOverride = props.domainOverride;
    if (this.domainOverride) {
      this.validateDomainOverride(this.domainOverride);
    }

    // ------------------------------------------------------
    // L1 Instantiation
    // ------------------------------------------------------
    const _resource = new bedrockagentcore.CfnGateway(this, 'Resource', {
      authorizerConfiguration: this.authorizerConfiguration._render(),
      authorizerType: this.authorizerConfiguration.authorizerType,
      description: this.description,
      domainOverride: this.domainOverride
        ? {
          defaultDomain: this.domainOverride.defaultDomain,
          alternateDomains: this.domainOverride.alternateDomains,
        }
        : undefined,
      exceptionLevel: this.exceptionLevel?.value,
      interceptorConfigurations: Lazy.any({ produce: () => this.renderInterceptorConfigurations() }),
      kmsKeyArn: this.kmsKey?.keyArn,
      name: this.gatewayName,
      policyEngineConfiguration: this.policyEngineConfiguration
        ? {
          arn: this.policyEngineConfiguration.policyEngine.policyEngineArn,
          mode: (this.policyEngineConfiguration.mode ?? PolicyEngineMode.ENFORCE).value,
        }
        : undefined,
      protocolConfiguration: this.protocolConfiguration._render(),
      protocolType: this.protocolConfiguration.protocolType,
      roleArn: this.role?.roleArn,
      tags: this.tags,
    });

    this.gatewayId = _resource.attrGatewayIdentifier;
    this.gatewayArn = _resource.attrGatewayArn;
    this.gatewayUrl = _resource.attrGatewayUrl;
    this.status = _resource.attrStatus;
    this.createdAt = _resource.attrCreatedAt;
    this.updatedAt = _resource.attrUpdatedAt;
    this.statusReason = _resource.attrStatusReasons;

    if (this.policyEngineConfiguration) {
      this.policyEngineConfiguration.policyEngine.grantEvaluateForGateway(this.role, this);
      _resource.node.addDependency(this.role);
    }
  }

  /**
   * Add a Lambda target to this gateway
   * This is a convenience method that creates a GatewayTarget associated with this gateway
   *
   * @param id - The construct id for the target
   * @param props - Properties for the Lambda target
   * @returns The created GatewayTarget
   */
  @MethodMetadata()
  public addLambdaTarget(
    id: string,
    props: AddLambdaTargetOptions,
  ): GatewayTarget {
    // Lambda invoke permissions are automatically granted in LambdaTargetConfiguration.bind()
    // Build target props, conditionally including credentials if array has items
    const targetProps: any = {
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      gateway: this,
      lambdaFunction: props.lambdaFunction,
      toolSchema: props.toolSchema,
      ...(props.credentialProviderConfigurations && props.credentialProviderConfigurations.length > 0
        ? { credentialProviderConfigurations: props.credentialProviderConfigurations }
        : {}),
    };

    const target = GatewayTarget.forLambda(this, id, targetProps);

    return target;
  }

  /**
   * Add an OpenAPI target to this gateway
   * This is a convenience method that creates a GatewayTarget associated with this gateway
   *
   * @param id - The construct id for the target
   * @param props - Properties for the OpenAPI target
   * @returns The created GatewayTarget
   */
  @MethodMetadata()
  public addOpenApiTarget(
    id: string,
    props: AddOpenApiTargetOptions,
  ): GatewayTarget {
    const target = GatewayTarget.forOpenApi(this, id, {
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      gateway: this,
      apiSchema: props.apiSchema,
      validateOpenApiSchema: props.validateOpenApiSchema,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
    });

    return target;
  }

  /**
   * Add a Smithy target to this gateway
   * This is a convenience method that creates a GatewayTarget associated with this gateway
   *
   * @param id - The construct id for the target
   * @param props - Properties for the Smithy target
   * @returns The created GatewayTarget
   */
  @MethodMetadata()
  public addSmithyTarget(
    id: string,
    props: AddSmithyTargetOptions,
  ): GatewayTarget {
    // Build target props, conditionally including credentials if array has items
    const targetProps: any = {
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      gateway: this,
      smithyModel: props.smithyModel,
      ...(props.credentialProviderConfigurations && props.credentialProviderConfigurations.length > 0
        ? { credentialProviderConfigurations: props.credentialProviderConfigurations }
        : {}),
    };

    const target = GatewayTarget.forSmithy(this, id, targetProps);

    return target;
  }

  /**
   * Add an MCP server target to this gateway
   * This is a convenience method that creates a GatewayTarget associated with this gateway
   *
   * @param id - The construct id for the target
   * @param props - Properties for the MCP server target
   * @returns The created GatewayTarget
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-MCPservers.html
   */
  @MethodMetadata()
  public addMcpServerTarget(
    id: string,
    props: AddMcpServerTargetOptions,
  ): GatewayTarget {
    // Build target props, conditionally including credentials if array has items
    const targetProps: any = {
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      gateway: this,
      endpoint: props.endpoint,
      ...(props.credentialProviderConfigurations && props.credentialProviderConfigurations.length > 0
        ? { credentialProviderConfigurations: props.credentialProviderConfigurations }
        : {}),
    };

    const target = GatewayTarget.forMcpServer(this, id, targetProps);

    return target;
  }

  /**
   * Add an API Gateway target to this gateway
   * This is a convenience method that creates a GatewayTarget associated with this gateway
   *
   * @param id - The construct id for the target
   * @param props - Properties for the API Gateway target
   * @returns The created GatewayTarget
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-api-gateway.html
   */
  @MethodMetadata()
  public addApiGatewayTarget(
    id: string,
    props: AddApiGatewayTargetOptions,
  ): GatewayTarget {
    // API Gateway targets require explicit credential configuration or defaults to IAM
    // GetExport and execute-api:Invoke permissions are automatically granted in ApiGatewayTargetConfiguration.bind()
    const target = GatewayTarget.forApiGateway(this, id, {
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      gateway: this,
      restApi: props.restApi,
      stage: props.stage,
      apiGatewayToolConfiguration: props.apiGatewayToolConfiguration,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      metadataConfiguration: props.metadataConfiguration,
    });

    return target;
  }

  /**
   * Creates the service role for the gateway to assume
   *
   * The service role starts with minimal permissions. Additional permissions
   * are added automatically when targets are configured:
   * - KMS encryption: Automatically grants encrypt/decrypt permissions
   *
   * For other target types, manually grant permissions using standard CDK grant methods:
   * @internal
   */
  private createGatewayRole(): iam.Role {
    // The service assumes this role on behalf of the gateway and presents the gateway's ARN as
    // aws:SourceArn. The conditions sit on the only statement that trusts the service, so they
    // apply to every assumption of the role.
    // See: https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-prerequisites-permissions.html#gateway-service-role-permissions
    const role = new iam.Role(this, 'ServiceRole', {
      assumedBy: new iam.ServicePrincipal('bedrock-agentcore.amazonaws.com', {
        conditions: {
          StringEquals: { 'aws:SourceAccount': Stack.of(this).account },
          ArnLike: {
            'aws:SourceArn': gatewayArnPatternForName(this, this.gatewayName, {
              dynamicReferenceIsDeployTime: true,
              // Warn from the same decision that widens the pattern, so the warning appears exactly
              // when the trust policy cannot name this gateway.
              onDeployTimeName: () => Annotations.of(this).addWarningV2(
                'aws-cdk-lib.aws-bedrockagentcore:wildcardGatewayServiceRoleTrust',
                'The gateway name is only known at deployment, so the trust policy of the default service role cannot name this gateway ' +
                'and allows any gateway in this account and region (gateway/*) to assume the role. ' +
                'To trust only this gateway, use a literal gatewayName, ' +
                'or supply a role whose trust policy limits aws:SourceAccount and aws:SourceArn to this gateway.',
              ),
            }),
          },
        },
      }),
      description: `Service role for Bedrock AgentCore Gateway ${this.gatewayName}`,
    });

    if (this.kmsKey) {
      role.addToPrincipalPolicy(new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: GATEWAY_KMS_KEY_PERMS,
        resources: [this.kmsKey.keyArn],
      }));
    }
    return role;
  }

  /**
   * Validates the gateway name format
   * Pattern: `^([0-9a-zA-Z][-]?){1,48}$`
   * Max length: 48 characters
   * @param name - The gateway name to validate
   * @throws Error if the name is invalid
   * @internal
   */
  private validateGatewayName(name: string): void {
    if (Token.isUnresolved(name)) {
      return;
    }

    const lengthErrors = validateStringFieldLength({
      value: name,
      minLength: 1,
      maxLength: 48,
      fieldName: 'Gateway name',
    });

    if (lengthErrors.length > 0) {
      throw new ValidationError(lit`GatewayNameLengthInvalid`, lengthErrors.join('\n'), this);
    }

    const patternErrors = validateFieldPattern(
      name,
      'Gateway name',
      /^([0-9a-zA-Z][-]?){1,48}$/,
      'Gateway name must contain only alphanumeric characters and hyphens, with hyphens only between characters',
    );

    if (patternErrors.length > 0) {
      throw new ValidationError(lit`GatewayNamePatternInvalid`, patternErrors.join('\n'), this);
    }
  }

  /**
   * Validates the description format
   * Max length: 200 characters
   * @param description - The description to validate
   * @throws Error if validation fails
   * @internal
   */
  private validateDescription(description: string): void {
    if (Token.isUnresolved(description)) {
      return;
    }

    const errors = validateStringFieldLength({
      value: description,
      minLength: 1,
      maxLength: 200,
      fieldName: 'Description',
    });

    if (errors.length > 0) {
      throw new ValidationError(lit`GatewayDescriptionInvalid`, errors.join('\n'), this);
    }
  }

  /**
   * Validates the domain override.
   *
   * Follows the DomainOverride API reference: each domain is 1 to 253 characters and
   * matches the host name pattern; `alternateDomains` has 1 to 10 entries, doesn't list a
   * domain more than once and doesn't repeat the default domain. Tokens are skipped.
   * @see https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_DomainOverride.html
   * @internal
   */
  private validateDomainOverride(domainOverride: GatewayDomainOverride): void {
    const domainErrors = (value: string, fieldName: string): string[] => [
      ...validateStringFieldLength({ value, minLength: 1, maxLength: 253, fieldName }),
      ...validateFieldPattern(
        value,
        fieldName,
        DOMAIN_OVERRIDE_DOMAIN_PATTERN,
        `${fieldName} "${value}" must be a host name with at least two labels separated by dots, for example "mcp.example.com". Each label can contain only alphanumeric characters and hyphens, and can't start or end with a hyphen`,
      ),
    ];

    const defaultDomain = domainOverride.defaultDomain;
    const defaultErrors = domainErrors(defaultDomain, 'domainOverride.defaultDomain');
    if (defaultErrors.length > 0) {
      throw new ValidationError(lit`GatewayDomainOverrideDefaultDomainInvalid`, defaultErrors.join('\n'), this);
    }

    const alternateDomains = domainOverride.alternateDomains;
    if (alternateDomains === undefined || Token.isUnresolved(alternateDomains)) {
      return;
    }

    if (alternateDomains.length < 1 || alternateDomains.length > 10) {
      throw new ValidationError(
        lit`GatewayDomainOverrideAlternateDomainsCountInvalid`,
        `domainOverride.alternateDomains must contain between 1 and 10 domains, got ${alternateDomains.length}. Omit it if there are no alternate domains`,
        this,
      );
    }

    const seen = new Set<string>();
    for (const domain of alternateDomains) {
      if (Token.isUnresolved(domain)) {
        continue;
      }
      const errors = domainErrors(domain, 'domainOverride.alternateDomains entry');
      if (errors.length > 0) {
        throw new ValidationError(lit`GatewayDomainOverrideAlternateDomainInvalid`, errors.join('\n'), this);
      }
      if (!Token.isUnresolved(defaultDomain) && domain === defaultDomain) {
        throw new ValidationError(
          lit`GatewayDomainOverrideAlternateDomainRepeatsDefault`,
          `domainOverride.alternateDomains must not repeat the default domain "${domain}"`,
          this,
        );
      }
      if (seen.has(domain)) {
        throw new ValidationError(
          lit`GatewayDomainOverrideAlternateDomainDuplicate`,
          `domainOverride.alternateDomains lists "${domain}" more than once`,
          this,
        );
      }
      seen.add(domain);
    }
  }

  /**
   * Creates a default Cognito authorizer for the gateway
   * Provisions a Cognito User Pool and configures M2M (machine-to-machine) JWT authentication
   * using OAuth 2.0 client credentials grant flow
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/identity-idp-cognito.html
   * @internal
   */
  private createDefaultCognitoAuthorizerConfig(): {
    authorizerConfig: IGatewayAuthorizerConfig;
    tokenEndpointUrl: string;
    oauthScopes: string[];
  } {
    const userPool = new cognito.UserPool(this, 'UserPool', { signInCaseSensitive: false });

    const resourceServer = userPool.addResourceServer('ResourceServer', {
      identifier: Names.uniqueResourceName(this, { maxLength: 256, separator: '-' }),
      scopes: [
        {
          scopeName: 'read',
          scopeDescription: 'Read access to gateway tools',
        },
        {
          scopeName: 'write',
          scopeDescription: 'Write access to gateway tools',
        },
      ],
    });

    const oauthScopes = [
      cognito.OAuthScope.resourceServer(resourceServer, {
        scopeName: 'read',
        scopeDescription: 'Read access to gateway tools',
      }),
      cognito.OAuthScope.resourceServer(resourceServer, {
        scopeName: 'write',
        scopeDescription: 'Write access to gateway tools',
      }),
    ];

    const userPoolClient = userPool.addClient('DefaultClient', {
      generateSecret: true,
      oAuth: {
        flows: { clientCredentials: true },
        scopes: oauthScopes,
      },
    });

    // Create Cognito Domain for OAuth2 token endpoint
    // Use uniqueResourceName to generate a unique domain prefix toLowerCase() is required because the hash portion is uppercase
    const domainPrefix = Names.uniqueResourceName(this, {
      maxLength: 63, // Cognito domain prefix max length
      separator: '-',
    }).toLowerCase();

    const userPoolDomain = userPool.addDomain('Domain', {
      cognitoDomain: { domainPrefix: domainPrefix },
    });

    this.userPool = userPool;
    this.userPoolClient = userPoolClient;
    this.userPoolDomain = userPoolDomain;
    this.resourceServer = resourceServer;

    return {
      authorizerConfig: GatewayAuthorizer.usingCognito({
        userPool: userPool,
        allowedClients: [userPoolClient],
      }),
      tokenEndpointUrl: `https://${userPoolDomain.domainName}.auth.${Stack.of(this).region}.amazoncognito.com/oauth2/token`,
      oauthScopes: oauthScopes.map(scope => scope.scopeName),
    };
  }

  /**
   * Creates a default MCP protocol configuration for the gateway
   * Provides sensible defaults for MCP protocol settings
   * @internal
   */
  private createDefaultMcpProtocolConfiguration(): IGatewayProtocolConfig {
    return new McpProtocolConfiguration({
      supportedVersions: [MCPProtocolVersion.MCP_2025_03_26],
      searchType: McpGatewaySearchType.SEMANTIC,
      instructions: 'Default gateway to connect to external MCP tools',
    });
  }

  /**
   * Add an interceptor to this gateway
   *
   * Interceptors allow you to run custom code at specific points in the gateway request/response flow:
   * - REQUEST interceptors execute before the gateway calls the target
   * - RESPONSE interceptors execute after the target responds
   *
   * A gateway can have at most one REQUEST interceptor and one RESPONSE interceptor.
   * @param interceptor - The interceptor to add (use LambdaInterceptor factory methods)
   * @throws Error if an interceptor of the same type already exists
   */
  @MethodMetadata()
  public addInterceptor(interceptor: IInterceptor): void {
    const interceptionPoint = interceptor.interceptionPoint;

    if (interceptionPoint === InterceptionPoint.REQUEST) {
      if (this.requestInterceptorConfig) {
        throw new ValidationError(
          lit`RequestInterceptorAlreadyExists`,
          'Gateway already has a REQUEST interceptor configured. A gateway can have at most one REQUEST interceptor.',
          this,
        );
      }
      this.requestInterceptorConfig = interceptor.bind(this, this);
    } else if (interceptionPoint === InterceptionPoint.RESPONSE) {
      if (this.responseInterceptorConfig) {
        throw new ValidationError(
          lit`ResponseInterceptorAlreadyExists`,
          'Gateway already has a RESPONSE interceptor configured. A gateway can have at most one RESPONSE interceptor.',
          this,
        );
      }
      this.responseInterceptorConfig = interceptor.bind(this, this);
    }
  }

  /**
   * Validates and initializes interceptors from the provided configurations
   * @internal
   */
  private validateAndInitializeInterceptors(interceptors: IInterceptor[]): void {
    const requestCount = interceptors.filter(i => i.interceptionPoint === InterceptionPoint.REQUEST).length;
    const responseCount = interceptors.filter(i => i.interceptionPoint === InterceptionPoint.RESPONSE).length;

    if (requestCount > 1) {
      throw new ValidationError(
        lit`TooManyRequestInterceptors`,
        `Gateway can have at most one REQUEST interceptor. Found ${requestCount} REQUEST interceptors.`,
        this,
      );
    }

    if (responseCount > 1) {
      throw new ValidationError(
        lit`TooManyResponseInterceptors`,
        `Gateway can have at most one RESPONSE interceptor. Found ${responseCount} RESPONSE interceptors.`,
        this,
      );
    }

    for (const interceptor of interceptors) {
      this.addInterceptor(interceptor);
    }
  }

  /**
   * Renders the interceptor configurations for CloudFormation
   * Returns undefined if no interceptors are configured
   * @internal
   */
  private renderInterceptorConfigurations(): any[] | undefined {
    const configs: any[] = [];

    if (this.requestInterceptorConfig) {
      configs.push(this.requestInterceptorConfig.configuration);
    }

    if (this.responseInterceptorConfig) {
      configs.push(this.responseInterceptorConfig.configuration);
    }

    return configs.length > 0 ? configs : undefined;
  }
}
