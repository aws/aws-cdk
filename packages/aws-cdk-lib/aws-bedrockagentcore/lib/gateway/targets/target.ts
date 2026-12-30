import type { Construct } from 'constructs';
import type { CertificateConfiguration } from './certificate';
import type { PrivateEndpoint } from './private-endpoint';
import type { IRestApi } from '../../../../aws-apigateway';
import * as bedrockagentcore from '../../../../aws-bedrockagentcore';
import * as iam from '../../../../aws-iam';
import type { IFunction } from '../../../../aws-lambda';
import { ValidationError } from '../../../../core/lib/errors';
import { lit } from '../../../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../../../core/lib/metadata-resource';
import { propertyInjectable } from '../../../../core/lib/prop-injectable';
import { validateStringFieldLength, validateFieldPattern } from '../../common/validation-helpers';
import type { IGateway } from '../gateway-base';
import { GATEWAY_SYNC_PERMS } from '../perms';
import type { ApiSchema } from './schema/api-schema';
import type { ToolSchema } from './schema/tool-schema';
import type { IGatewayTarget, IMcpGatewayTarget } from './target-base';
import { GatewayTargetBase, GatewayTargetProtocolType, McpTargetType } from './target-base';
import type { ApiGatewayToolConfiguration, ITargetConfiguration, MetadataConfiguration } from './target-configuration';
import { ApiGatewayTargetConfiguration, LambdaTargetConfiguration, McpServerTargetConfiguration, OpenApiTargetConfiguration, SmithyTargetConfiguration } from './target-configuration';
import { Lazy, Token, Names } from '../../../../core';
import type { ICredentialProviderConfig } from '../outbound-auth/credential-provider';
import { GatewayCredentialProvider } from '../outbound-auth/credential-provider';
import { GatewayIamRoleCredentialProviderConfig } from '../outbound-auth/iam-role';

/******************************************************************************
 *                                Props
 *****************************************************************************/

/**
 * Common properties for all Gateway Target types
 */
export interface GatewayTargetCommonProps {
  /**
   * The name of the gateway target
   * The name must be unique within the gateway
   * Pattern: `^([0-9a-zA-Z][-]?){1,100}$`
   * @default - auto generate
   */
  readonly gatewayTargetName?: string;

  /**
   * Optional description for the gateway target
   * The description can have up to 200 characters
   * @default - No description
   */
  readonly description?: string;
}

/**
 * Properties for creating a Gateway Target resource
 */
export interface GatewayTargetProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

  /**
   * The target configuration (Lambda, OpenAPI, or Smithy)
   * Use one of the configuration helper classes:
   * - LambdaTargetConfiguration.create()
   * - OpenApiTargetConfiguration.create()
   * - SmithyTargetConfiguration.create()
   */
  readonly targetConfiguration: ITargetConfiguration;

  /**
   * Credential providers for authentication
   * @default - [GatewayCredentialProvider.fromIamRole()]
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];

  /**
   * Private certificate authority (CA) certificates that the gateway trusts when it
   * establishes TLS connections to the target endpoint.
   *
   * Use this when the target endpoint presents a certificate issued by a private CA.
   * The gateway's execution role is granted read access to each certificate.
   * Currently at most one certificate can be specified, and `privateEndpoint`
   * must also be specified.
   *
   * @default - no private CA certificate; the endpoint certificate is verified against publicly trusted CAs
   */
  readonly certificateConfigurations?: CertificateConfiguration[];

  /**
   * The private endpoint that the gateway uses to reach the target in your VPC
   * through Amazon VPC Lattice.
   *
   * Required when `certificateConfigurations` is specified.
   *
   * @default - the gateway reaches the target endpoint over the internet
   */
  readonly privateEndpoint?: PrivateEndpoint;
}

/**
 * Properties for creating a Lambda-based Gateway Target
 * Convenience interface for the most common use case
 */
export interface GatewayTargetLambdaProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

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
   * Lambda targets only support IAM role authentication
   * @default - [GatewayCredentialProvider.fromIamRole()]
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];
}

/**
 * Properties for creating an OpenAPI-based Gateway Target
 */
export interface GatewayTargetOpenApiProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

  /**
   * The OpenAPI schema defining the API
   */
  readonly apiSchema: ApiSchema;

  /**
   * Whether to validate the OpenAPI schema (only applies to inline schemas)
   * Note: Validation is only performed for inline schemas during CDK synthesis.
   * S3 and asset-based schemas cannot be validated at synthesis time.
   * @default true
   */
  readonly validateOpenApiSchema?: boolean;

  /**
   * Credential providers for authentication
   * OpenAPI targets support API key and OAuth authentication (not IAM)
   * @default - If not provided, defaults to IAM role which will fail at runtime
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];

  /**
   * Private certificate authority (CA) certificates that the gateway trusts when it
   * establishes TLS connections to the target endpoint.
   *
   * Use this when the target endpoint presents a certificate issued by a private CA.
   * The gateway's execution role is granted read access to each certificate.
   * Currently at most one certificate can be specified, and `privateEndpoint`
   * must also be specified.
   *
   * @default - no private CA certificate; the endpoint certificate is verified against publicly trusted CAs
   */
  readonly certificateConfigurations?: CertificateConfiguration[];

  /**
   * The private endpoint that the gateway uses to reach the target in your VPC
   * through Amazon VPC Lattice.
   *
   * Required when `certificateConfigurations` is specified.
   *
   * @default - the gateway reaches the target endpoint over the internet
   */
  readonly privateEndpoint?: PrivateEndpoint;
}

/**
 * Properties for creating a Smithy-based Gateway Target
 */
export interface GatewayTargetSmithyProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

  /**
   * The Smithy model defining the API
   */
  readonly smithyModel: ApiSchema;

  /**
   * Credential providers for authentication
   * Smithy targets only support IAM role authentication
   * @default - [GatewayCredentialProvider.fromIamRole()]
   */
  readonly credentialProviderConfigurations?: ICredentialProviderConfig[];
}

/**
 * Properties for creating an MCP Server-based Gateway Target
 */
export interface GatewayTargetMcpServerProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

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
   */
  readonly credentialProviderConfigurations: ICredentialProviderConfig[];

  /**
   * Private certificate authority (CA) certificates that the gateway trusts when it
   * establishes TLS connections to the target endpoint.
   *
   * Use this when the target endpoint presents a certificate issued by a private CA.
   * The gateway's execution role is granted read access to each certificate.
   * Currently at most one certificate can be specified, and `privateEndpoint`
   * must also be specified.
   *
   * @default - no private CA certificate; the endpoint certificate is verified against publicly trusted CAs
   */
  readonly certificateConfigurations?: CertificateConfiguration[];

  /**
   * The private endpoint that the gateway uses to reach the target in your VPC
   * through Amazon VPC Lattice.
   *
   * Required when `certificateConfigurations` is specified.
   *
   * @default - the gateway reaches the target endpoint over the internet
   */
  readonly privateEndpoint?: PrivateEndpoint;
}

/**
 * Properties for creating an API Gateway-based Gateway Target
 */
export interface GatewayTargetApiGatewayProps extends GatewayTargetCommonProps {
  /**
   * The gateway this target belongs to
   * [disable-awslint:prefer-ref-interface]
   */
  readonly gateway: IGateway;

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
 * Attributes for importing an existing Gateway Target
 */
export interface GatewayTargetAttributes {
  /**
   * The ARN of the gateway target
   */
  readonly targetArn: string;

  /**
   * The ID of the gateway target
   */
  readonly targetId: string;

  /**
   * The name of the gateway target
   */
  readonly gatewayTargetName: string;

  /**
   * The gateway this target belongs to
   */
  readonly gateway: IGateway;

  /**
   * Optional status of the target
   * @default - No status
   */
  readonly status?: string;

  /**
   * Optional creation timestamp
   * @default - No creation timestamp
   */
  readonly createdAt?: string;

  /**
   * Optional last update timestamp
   * @default - No update timestamp
   */
  readonly updatedAt?: string;
}

/******************************************************************************
 *                                Class
 *****************************************************************************/

/**
 *
 * Defines tools that your gateway will host. Supports multiple target types:
 * - Lambda: Wraps a Lambda function as MCP tools
 * - OpenAPI: Exposes an OpenAPI/REST API as MCP tools
 * - Smithy: Exposes a Smithy-modeled API as MCP tools
 *
 * @resource AWS::BedrockAgentCore::GatewayTarget
 * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-building-adding-targets.html
 */
@propertyInjectable
export class GatewayTarget extends GatewayTargetBase implements IMcpGatewayTarget {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-bedrockagentcore.GatewayTarget';
  /**
   * Import an existing Gateway Target using its attributes
   * This allows you to reference a Gateway Target that was created outside of CDK
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param attrs - The attributes of the existing Gateway Target
   * @returns An IGatewayTarget instance representing the imported target
   */
  public static fromGatewayTargetAttributes(
    scope: Construct,
    id: string,
    attrs: GatewayTargetAttributes,
  ): IGatewayTarget {
    class ImportedGatewayTarget extends GatewayTargetBase {
      public readonly targetArn = attrs.targetArn;
      public readonly targetId = attrs.targetId;
      public readonly gatewayTargetName = attrs.gatewayTargetName;
      public readonly description = attrs.status;
      public readonly gateway = attrs.gateway;
      public readonly credentialProviderConfigurations = [];
      public readonly targetProtocolType = GatewayTargetProtocolType.MCP;
      public readonly status = attrs.status;
      public readonly statusReasons = undefined;
      public readonly createdAt = attrs.createdAt;
      public readonly updatedAt = attrs.updatedAt;

      constructor(s: Construct, i: string) {
        super(s, i);
      }
    }
    return new ImportedGatewayTarget(scope, id);
  }

  /**
   * Create a Lambda-based MCP target
   * Convenience method for creating a target that wraps a Lambda function
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param props - The properties for the Lambda target
   * @returns A new GatewayTarget instance
   */
  public static forLambda(
    scope: Construct,
    id: string,
    props: GatewayTargetLambdaProps,
  ): GatewayTarget {
    return new GatewayTarget(scope, id, {
      gateway: props.gateway,
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      targetConfiguration: LambdaTargetConfiguration.create(
        props.lambdaFunction,
        props.toolSchema,
      ),
    });
  }

  /**
   * Create an OpenAPI-based MCP target
   * Convenience method for creating a target that exposes an OpenAPI/REST API
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param props - The properties for the OpenAPI target
   * @returns A new GatewayTarget instance
   *
   */
  public static forOpenApi(
    scope: Construct,
    id: string,
    props: GatewayTargetOpenApiProps,
  ): GatewayTarget {
    return new GatewayTarget(scope, id, {
      gateway: props.gateway,
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      certificateConfigurations: props.certificateConfigurations,
      privateEndpoint: props.privateEndpoint,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      targetConfiguration: OpenApiTargetConfiguration.create(props.apiSchema, props.validateOpenApiSchema),
    });
  }

  /**
   * Create a Smithy-based MCP target
   * Convenience method for creating a target that exposes a Smithy-modeled API
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param props - The properties for the Smithy target
   * @returns A new GatewayTarget instance
   */
  public static forSmithy(
    scope: Construct,
    id: string,
    props: GatewayTargetSmithyProps,
  ): GatewayTarget {
    return new GatewayTarget(scope, id, {
      gateway: props.gateway,
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      targetConfiguration: SmithyTargetConfiguration.create(props.smithyModel),
    });
  }

  /**
   * Create an MCP Server-based target
   * Convenience method for creating a target that connects to an external MCP server
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param props - The properties for the MCP server target
   * @returns A new GatewayTarget instance
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-MCPservers.html
   */
  public static forMcpServer(
    scope: Construct,
    id: string,
    props: GatewayTargetMcpServerProps,
  ): GatewayTarget {
    return new GatewayTarget(scope, id, {
      gateway: props.gateway,
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      certificateConfigurations: props.certificateConfigurations,
      privateEndpoint: props.privateEndpoint,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      targetConfiguration: McpServerTargetConfiguration.create(props.endpoint),
    });
  }

  /**
   * Create an API Gateway-based target
   * Convenience method for creating a target that connects to an API Gateway REST API
   *
   * @param scope - The construct scope
   * @param id - The construct id
   * @param props - The properties for the API Gateway target
   * @returns A new GatewayTarget instance
   * @see https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-api-gateway.html
   */
  public static forApiGateway(
    scope: Construct,
    id: string,
    props: GatewayTargetApiGatewayProps,
  ): GatewayTarget {
    return new GatewayTarget(scope, id, {
      gateway: props.gateway,
      gatewayTargetName: props.gatewayTargetName,
      description: props.description,
      credentialProviderConfigurations: props.credentialProviderConfigurations,
      targetConfiguration: ApiGatewayTargetConfiguration.create({
        restApi: props.restApi,
        stage: props.stage,
        apiGatewayToolConfiguration: props.apiGatewayToolConfiguration,
        metadataConfiguration: props.metadataConfiguration,
      }),
    });
  }

  /**
   * The ARN of the gateway target
   * @attribute
   */
  public readonly targetArn;

  /**
   * The unique identifier of the gateway target
   * @attribute
   */
  public readonly targetId;

  /**
   * The name of the gateway target
   */
  public readonly gatewayTargetName;

  /**
   * Optional description for the gateway target
   */
  public readonly description;

  /**
   * The gateway this target belongs to
   */
  public readonly gateway;

  /**
   * The credential providers for this target
   */
  public readonly credentialProviderConfigurations: ICredentialProviderConfig[] | undefined;

  /**
   * The protocol type (always MCP for now)
   */
  public readonly targetProtocolType = GatewayTargetProtocolType.MCP;

  /**
   * The specific MCP target type (Lambda, OpenAPI, Smithy, or MCP Server)
   */
  public readonly targetType: McpTargetType;

  /**
   * The status of the gateway target
   * @attribute
   */
  public readonly status?;

  /**
   * The status reasons for the gateway target
   * @attribute
   */
  public readonly statusReasons?: string[];

  /**
   * Timestamp when the gateway target was created
   * @attribute
   */
  public readonly createdAt?;

  /**
   * Timestamp when the gateway target was last updated
   * @attribute
   */
  public readonly updatedAt?;

  /**
   * The private CA certificates that the gateway trusts for this target
   */
  public readonly certificateConfigurations?: CertificateConfiguration[];

  /**
   * The private endpoint that the gateway uses to reach this target
   */
  public readonly privateEndpoint?: PrivateEndpoint;

  private readonly targetResource: bedrockagentcore.CfnGatewayTarget;
  private readonly targetConfiguration: ITargetConfiguration;

  constructor(scope: Construct, id: string, props: GatewayTargetProps) {
    super(scope, id, {
      // Maximum name length of 100 characters
      // @see https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-bedrockagentcore-gatewaytarget.html#cfn-bedrockagentcore-gatewaytarget-name
      physicalName: props.gatewayTargetName ??
        Lazy.string({ produce: () => Names.uniqueResourceName(this, { maxLength: 100 }) }),
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    // Validate and assign properties
    this.gatewayTargetName = this.physicalName;
    this.validateGatewayTargetName(this.gatewayTargetName);

    this.description = props.description;
    if (this.description) {
      this.validateDescription(this.description);
    }

    this.gateway = props.gateway;
    this.targetConfiguration = props.targetConfiguration;
    this.targetType = this.targetConfiguration.targetType;

    // Get target-specific credential configurations
    this.credentialProviderConfigurations = this._getTargetSpecificCredentials(
      props.credentialProviderConfigurations,
    );

    this.validateIamCredentialProviderTargetType();

    this.certificateConfigurations = props.certificateConfigurations;
    this.privateEndpoint = props.privateEndpoint;
    this.validateCertificateConfigurations();

    // Bind the target configuration
    // This sets up permissions and dependencies
    this.targetConfiguration.bind(this, this.gateway);

    // Create the L1 construct
    const cfnProps: bedrockagentcore.CfnGatewayTargetProps = {
      gatewayIdentifier: this.gateway.gatewayId,
      name: this.gatewayTargetName,
      description: this.description,
      credentialProviderConfigurations: Lazy.any({ produce: () => this._renderCredentialProviderConfigurations() }),

      targetConfiguration: Lazy.any({ produce: () => this.targetConfiguration._render() }),

      certificateConfigurations: this.certificateConfigurations?.length
        ? this.certificateConfigurations.map(certificate => certificate._render())
        : undefined,

      privateEndpoint: this.privateEndpoint?._render(),

      // Add metadata configuration for API Gateway targets
      metadataConfiguration: this.targetType === McpTargetType.API_GATEWAY &&
        (this.targetConfiguration as ApiGatewayTargetConfiguration).metadataConfiguration
        ? {
          allowedQueryParameters: (this.targetConfiguration as ApiGatewayTargetConfiguration).metadataConfiguration!.allowedQueryParameters,
          allowedRequestHeaders: (this.targetConfiguration as ApiGatewayTargetConfiguration).metadataConfiguration!.allowedRequestHeaders,
          allowedResponseHeaders: (this.targetConfiguration as ApiGatewayTargetConfiguration).metadataConfiguration!.allowedResponseHeaders,
        }
        : undefined,
    };

    this.targetResource = new bedrockagentcore.CfnGatewayTarget(
      this,
      'Resource',
      cfnProps,
    );

    if (this.credentialProviderConfigurations) {
      for (const provider of this.credentialProviderConfigurations) {
        provider
          .grantNeededPermissionsToRole(this.gateway)
          ?.applyBefore(this.targetResource);
      }
    }

    // The gateway reads the private CA certificates when it creates the target,
    // so the read permissions must exist before the target resource.
    for (const certificate of this.certificateConfigurations ?? []) {
      certificate._grantRead(this.gateway.role).applyBefore(this.targetResource);
    }

    this.targetId = this.targetResource.attrTargetId;
    this.targetArn = this.targetResource.ref;
    this.status = this.targetResource.attrStatus;
    this.statusReasons = this.targetResource.attrStatusReasons;
    this.createdAt = this.targetResource.attrCreatedAt;
    this.updatedAt = this.targetResource.attrUpdatedAt;
  }

  /**
   * Grants permission to synchronize this gateway's targets
   *
   * This method grants the `SynchronizeGatewayTargets` permission, which is primarily
   * needed for MCP Server targets when you need to refresh the tool catalog after the
   * MCP server's tools have changed.
   *
   * [disable-awslint:no-grants]
   */
  @MethodMetadata()
  public grantSync(grantee: iam.IGrantable): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee: grantee,
      actions: GATEWAY_SYNC_PERMS,
      resourceArns: [this.gateway.gatewayArn],
    });
  }

  /**
   * Determines the credential provider configurations based on target type
   *
   * - Lambda & Smithy: Default to IAM role if not provided
   * - MCP Server: Return undefined if not provided (service handles NoAuth)
   * - OpenAPI & API Gateway: Return as-is (must be explicitly provided, service handles automatically)
   *
   * @param providedCredentials - The credentials from props
   * @returns The credential configurations to use, or undefined
   * @internal
   */
  private _getTargetSpecificCredentials(
    providedCredentials: ICredentialProviderConfig[] | undefined,
  ): ICredentialProviderConfig[] | undefined {
    if (providedCredentials && providedCredentials.length > 0) {
      return providedCredentials;
    }
    // Apply target-specific defaults when not provided
    switch (this.targetType) {
      case McpTargetType.LAMBDA:
      case McpTargetType.SMITHY_MODEL:
        return [GatewayCredentialProvider.fromIamRole()];

      case McpTargetType.MCP_SERVER:
        // Return empty array, - service handles NoAuth automatically
        return undefined;

      case McpTargetType.OPENAPI_SCHEMA:
      case McpTargetType.API_GATEWAY:
        // No default - must be explicitly provided, service handles automatically
        return undefined;

      default:
        return [GatewayCredentialProvider.fromIamRole()];
    }
  }

  /**
   * Renders credential provider configurations for CloudFormation
   * @internal
   */
  private _renderCredentialProviderConfigurations(): any {
    return this.credentialProviderConfigurations?.map(provider => provider._render());
  }

  /**
   * Validates that explicit SigV4 service / region on the IAM credential provider is only
   * used with the MCP Server and OpenAPI target types. The Bedrock AgentCore service rejects
   * `IamCredentialProvider` (with service / region) for every other target type at deploy time
   * (Lambda, API Gateway and Smithy). Surface that as a synthesis-time error so users
   * get fail-fast feedback.
   */
  private validateIamCredentialProviderTargetType(): void {
    if (!this.credentialProviderConfigurations) {
      return;
    }
    const hasExplicitIamCredentialProvider = this.credentialProviderConfigurations.some(
      (c) => c instanceof GatewayIamRoleCredentialProviderConfig && c.service !== undefined,
    );
    if (!hasExplicitIamCredentialProvider) {
      return;
    }
    const iamCredentialProviderTargetTypes = [
      McpTargetType.MCP_SERVER,
      McpTargetType.OPENAPI_SCHEMA,
    ];
    if (!iamCredentialProviderTargetTypes.includes(this.targetType)) {
      throw new ValidationError(
        lit`IamCredentialProviderUnsupportedTargetType`,
        `IamCredentialProvider with explicit service/region is only supported for MCP Server and OpenAPI targets, got target type "${this.targetType}"`,
        this,
      );
    }
  }

  /**
   * Validates that at most one private CA certificate is configured, which is the
   * current limit of the Bedrock AgentCore service, that the target type supports it
   * (MCP server and OpenAPI; HTTP passthrough targets are not modeled by this L2),
   * and that a private endpoint is configured with it. The service fails the target with "Certificate configuration
   * is only supported for targets with a private endpoint" otherwise.
   */
  private validateCertificateConfigurations(): void {
    const count = this.certificateConfigurations?.length ?? 0;
    if (count > 1) {
      throw new ValidationError(
        lit`GatewayTargetTooManyCertificates`,
        `at most 1 certificate configuration can be specified for a gateway target, got ${count}`,
        this,
      );
    }
    const certificateTargetTypes = [McpTargetType.MCP_SERVER, McpTargetType.OPENAPI_SCHEMA];
    if (count > 0 && !certificateTargetTypes.includes(this.targetType)) {
      throw new ValidationError(
        lit`GatewayTargetCertificateUnsupportedTargetType`,
        `certificateConfigurations is only supported for MCP Server and OpenAPI targets, got target type "${this.targetType}"`,
        this,
      );
    }
    if (count > 0 && this.privateEndpoint === undefined) {
      throw new ValidationError(
        lit`GatewayTargetCertificateRequiresPrivateEndpoint`,
        'certificateConfigurations can only be specified for a gateway target with a privateEndpoint, specify privateEndpoint (for example PrivateEndpoint.fromVpc()) or remove certificateConfigurations',
        this,
      );
    }
  }

  /**
   * Validates the gateway target name format
   * Pattern: `^([0-9a-zA-Z][-]?){1,100}$`
   * Max length: 100 characters
   * @param gatewayTargetName - The gateway target name to validate
   * @throws Error if the name is invalid
   * @internal
   */
  private validateGatewayTargetName(gatewayTargetName: string): void {
    if (Token.isUnresolved(gatewayTargetName)) {
      return;
    }

    const lengthErrors = validateStringFieldLength({
      value: gatewayTargetName,
      fieldName: 'Gateway target name',
      minLength: 1,
      maxLength: 100,
    });

    const patternErrors = validateFieldPattern(
      gatewayTargetName,
      'Gateway target name',
      /^([0-9a-zA-Z][-]?){1,100}$/,
      'Gateway target name must contain only alphanumeric characters and hyphens, with hyphens only between characters',
    );

    const allErrors = [...lengthErrors, ...patternErrors];
    if (allErrors.length > 0) {
      throw new ValidationError(lit`GatewayTargetNameInvalid`, allErrors.join('\n'), this);
    }
  }

  /**
   * Validates the description format
   * Must be between 1 and 200 characters
   * @throws Error if validation fails
   * @internal
   */
  private validateDescription(description: string): void {
    if (Token.isUnresolved(description)) {
      return;
    }

    const errors = validateStringFieldLength({
      value: description,
      fieldName: 'Gateway target description',
      minLength: 1,
      maxLength: 200,
    });

    if (errors.length > 0) {
      throw new ValidationError(lit`GatewayTargetDescriptionInvalid`, errors.join('\n'), this);
    }
  }
}
