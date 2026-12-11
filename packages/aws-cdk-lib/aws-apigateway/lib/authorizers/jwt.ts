import type { Construct } from 'constructs';
import { IdentitySource } from './identity-source';
import { FeatureFlags, Names, Stack, Token } from '../../../core';
import { ValidationError } from '../../../core/lib/errors';
import type { IBox } from '../../../core/lib/helpers-internal';
import { Box } from '../../../core/lib/helpers-internal';
import { addConstructMetadata } from '../../../core/lib/metadata-resource';
import { noBoxStackTraces } from '../../../core/lib/no-box-stack-traces';
import { lit } from '../../../core/lib/private/literal-string';
import { propertyInjectable } from '../../../core/lib/prop-injectable';
import { APIGATEWAY_AUTHORIZER_CHANGE_DEPLOYMENT_LOGICAL_ID } from '../../../cx-api';
import type { CfnAuthorizerProps } from '../apigateway.generated';
import { CfnAuthorizer } from '../apigateway.generated';
import type { IAuthorizer } from '../authorizer';
import { Authorizer } from '../authorizer';
import { AuthorizationType } from '../method';
import type { IRestApi } from '../restapi';

/**
 * Signing algorithms that a JWT authorizer can accept.
 */
export enum JwtAlgorithm {
  /** RSASSA-PKCS1-v1_5 using SHA-256 */
  RS256 = 'RS256',
  /** RSASSA-PKCS1-v1_5 using SHA-384 */
  RS384 = 'RS384',
  /** RSASSA-PKCS1-v1_5 using SHA-512 */
  RS512 = 'RS512',
  /** ECDSA using P-256 and SHA-256 */
  ES256 = 'ES256',
  /** ECDSA using P-384 and SHA-384 */
  ES384 = 'ES384',
  /** ECDSA using P-521 and SHA-512 */
  ES512 = 'ES512',
}

/**
 * An additional claim that a JWT authorizer checks in the token.
 *
 * The claim is always read as a single string.
 */
export interface JwtAdditionalClaim {
  /**
   * The name of the claim. Must be unique within the issuer.
   *
   * Can't be one of the claims that API Gateway checks itself:
   * `iss`, `aud`, `exp`, `nbf`, `iat`, `scope` or `scp`.
   */
  readonly claimName: string;

  /**
   * Whether the token must carry the claim.
   *
   * When `false`, API Gateway checks the claim only if the token carries it,
   * and only when `expectedValues` is set.
   *
   * @default false
   */
  readonly required?: boolean;

  /**
   * The value that the claim must have. At most one value, matched exactly.
   *
   * @default - the value is not checked; the claim must be present only if `required` is `true`
   */
  readonly expectedValues?: string[];
}

/**
 * A token issuer that a JWT authorizer accepts.
 */
export interface JwtIssuer {
  /**
   * The HTTPS URL that the token's `iss` claim must match exactly, including any trailing slash.
   * No query string or fragment.
   *
   * API Gateway reads the OpenID Connect discovery document of this issuer
   * when the authorizer is created.
   */
  readonly issuer: string;

  /**
   * The audiences that the token's `aud` claim must contain at least one of.
   * Between 1 and 100 values.
   */
  readonly audiences: string[];

  /**
   * Rules for other claims in the token. Up to 10.
   *
   * @default - no additional claims are checked
   */
  readonly additionalClaims?: JwtAdditionalClaim[];
}

/**
 * Properties for JwtAuthorizer
 */
export interface JwtAuthorizerProps {
  /**
   * An optional human friendly name for the authorizer. Note that, this is not the primary identifier of the authorizer.
   *
   * @default - the unique construct ID
   */
  readonly authorizerName?: string;

  /**
   * The request header mapping expression for the bearer token. This must be a single
   * request header, such as `method.request.header.Authorization`.
   *
   * @see https://docs.aws.amazon.com/apigateway/latest/api/API_CreateAuthorizer.html#apigw-CreateAuthorizer-request-identitySource
   * @default `IdentitySource.header('Authorization')`
   */
  readonly identitySource?: string;

  /**
   * The signing algorithms that the authorizer accepts.
   */
  readonly defaultAlgorithms: JwtAlgorithm[];

  /**
   * The token issuers that the authorizer accepts. Between 1 and 10, each with a unique URL.
   */
  readonly issuers: JwtIssuer[];
}

/**
 * JSON Web Token (JWT) authorizer
 *
 * API Gateway validates the token's signature, issuer, audience, time claims
 * and the configured additional claims itself, without a Lambda function.
 *
 * API Gateway doesn't support `authorizerResultTtlInSeconds` for JWT authorizers,
 * so there is no `resultsCacheTtl` property.
 *
 * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/rest-api-jwt-authorizer.html
 * @resource AWS::ApiGateway::Authorizer
 */
@propertyInjectable
@noBoxStackTraces
export class JwtAuthorizer extends Authorizer implements IAuthorizer {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-apigateway.JwtAuthorizer';

  /**
   * The id of the authorizer.
   * @attribute
   */
  public readonly authorizerId: string;

  /**
   * The ARN of the authorizer to be used in permission policies, such as IAM and resource-based grants.
   * @attribute
   */
  public readonly authorizerArn: string;

  /**
   * The authorization type of this authorizer.
   */
  public readonly authorizationType?: AuthorizationType;

  /**
   * The id of the REST API this authorizer is attached to. Empty until attached:
   * a derived box skips its function for `undefined`, and the derived value must
   * still run to report an unattached authorizer.
   */
  private readonly restApiIdBox: IBox<string> = Box.fromValue('');

  private readonly authorizerProps: CfnAuthorizerProps;

  constructor(scope: Construct, id: string, props: JwtAuthorizerProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.validateProps(props);

    const restApiId = this.lazyRestApiId();

    const authorizerProps: CfnAuthorizerProps = {
      name: props.authorizerName ?? Names.uniqueId(this),
      restApiId,
      type: AuthorizationType.JWT,
      identitySource: props.identitySource || IdentitySource.header('Authorization'),
      jwtConfiguration: {
        defaultAlgorithms: props.defaultAlgorithms,
        issuers: props.issuers.map(issuer => ({
          issuer: issuer.issuer,
          audiences: issuer.audiences,
          additionalClaims: issuer.additionalClaims?.map(claim => ({
            claimName: claim.claimName,
            format: 'SINGLE_STRING',
            required: claim.required,
            expectedValues: claim.expectedValues,
          })),
        })),
      },
    };

    this.authorizerProps = authorizerProps;

    const resource = new CfnAuthorizer(this, 'Resource', authorizerProps);

    this.authorizerId = resource.ref;
    this.authorizerArn = Stack.of(this).formatArn({
      service: 'execute-api',
      resource: restApiId,
      resourceName: `authorizers/${this.authorizerId}`,
    });
    this.authorizationType = AuthorizationType.JWT;
  }

  /**
   * Attaches this authorizer to a specific REST API.
   * @internal
   */
  public _attachToApi(restApi: IRestApi): void {
    const current = this.restApiIdBox.get();
    if (current && current !== restApi.restApiId) {
      throw new ValidationError(lit`CannotAttachAuthorizerTwoDifferent`, 'Cannot attach authorizer to two different rest APIs', restApi);
    }

    this.restApiIdBox.set(restApi.restApiId);

    const addToLogicalId = FeatureFlags.of(this).isEnabled(APIGATEWAY_AUTHORIZER_CHANGE_DEPLOYMENT_LOGICAL_ID);

    const deployment = restApi.latestDeployment;
    if (deployment && addToLogicalId) {
      deployment.node.addDependency(this);
      deployment.addToLogicalId({
        authorizer: this.authorizerProps,
      });
    }
  }

  /**
   * Checks the limits from the API Gateway API reference. Values that are tokens are not checked.
   */
  private validateProps(props: JwtAuthorizerProps) {
    if (!Token.isUnresolved(props.defaultAlgorithms) && props.defaultAlgorithms.length === 0) {
      throw new ValidationError(lit`JwtAuthorizerNoAlgorithms`, 'defaultAlgorithms must contain at least one algorithm', this);
    }

    if (Token.isUnresolved(props.issuers)) {
      return;
    }
    if (props.issuers.length < 1 || props.issuers.length > 10) {
      throw new ValidationError(lit`JwtAuthorizerIssuerCount`, `issuers must contain between 1 and 10 issuers, got ${props.issuers.length}`, this);
    }

    const seen = new Set<string>();
    for (const issuer of props.issuers) {
      if (!Token.isUnresolved(issuer.issuer)) {
        if (!/^https:\/\/[^\s?#]+$/.test(issuer.issuer)) {
          throw new ValidationError(lit`JwtAuthorizerIssuerNotHttps`, `issuer must be an absolute HTTPS URL with no query string or fragment, got '${issuer.issuer}'`, this);
        }
        if (seen.has(issuer.issuer)) {
          throw new ValidationError(lit`JwtAuthorizerDuplicateIssuer`, `issuers must have unique URLs, '${issuer.issuer}' is used more than once`, this);
        }
        seen.add(issuer.issuer);
      }

      if (!Token.isUnresolved(issuer.audiences) && (issuer.audiences.length < 1 || issuer.audiences.length > 100)) {
        throw new ValidationError(lit`JwtAuthorizerAudienceCount`, `audiences of issuer '${issuer.issuer}' must contain between 1 and 100 values, got ${issuer.audiences.length}`, this);
      }

      const claims = issuer.additionalClaims;
      if (!claims || Token.isUnresolved(claims)) {
        continue;
      }
      if (claims.length > 10) {
        throw new ValidationError(lit`JwtAuthorizerClaimCount`, `additionalClaims of issuer '${issuer.issuer}' can contain at most 10 claims, got ${claims.length}`, this);
      }
      const claimNames = new Set<string>();
      for (const claim of claims) {
        if (!Token.isUnresolved(claim.claimName)) {
          if (RESERVED_CLAIM_NAMES.includes(claim.claimName)) {
            throw new ValidationError(lit`JwtAuthorizerReservedClaim`, `claimName '${claim.claimName}' is checked by API Gateway itself and can't be an additional claim (reserved: ${RESERVED_CLAIM_NAMES.join(', ')})`, this);
          }
          if (claimNames.has(claim.claimName)) {
            throw new ValidationError(lit`JwtAuthorizerDuplicateClaim`, `additionalClaims of issuer '${issuer.issuer}' must have unique claim names, '${claim.claimName}' is used more than once`, this);
          }
          claimNames.add(claim.claimName);
        }
        if (claim.expectedValues && !Token.isUnresolved(claim.expectedValues) && claim.expectedValues.length > 1) {
          throw new ValidationError(lit`JwtAuthorizerExpectedValueCount`, `expectedValues of claim '${claim.claimName}' can contain at most one value, got ${claim.expectedValues.length}`, this);
        }
      }
    }
  }

  /**
   * Returns a token that resolves to the Rest Api Id at the time of synthesis.
   * Throws an error, during token resolution, if no RestApi is attached to this authorizer.
   */
  private lazyRestApiId() {
    return Token.asString(this.restApiIdBox.derive(restApiId => {
      if (!restApiId) {
        throw new ValidationError(lit`Authorizer`, `Authorizer (${this.node.path}) must be attached to a RestApi`, this);
      }
      return restApiId;
    }));
  }
}

const RESERVED_CLAIM_NAMES = ['iss', 'aud', 'exp', 'nbf', 'iat', 'scope', 'scp'];
