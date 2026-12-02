/**
 *  Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
 *
 *  Licensed under the Apache License, Version 2.0 (the "License"). You may not use this file except in compliance
 *  with the License. A copy of the License is located at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  or in the 'license' file accompanying this file. This file is distributed on an 'AS IS' BASIS, WITHOUT WARRANTIES
 *  OR CONDITIONS OF ANY KIND, express or implied. See the License for the specific language governing permissions
 *  and limitations under the License.
 */

import type { Construct } from 'constructs';
import { buildIdentityResourceArns, grantCredentialSecret, grantReadWithList, TOKEN_VAULT_API_KEY_PARENT_RESOURCES, WORKLOAD_IDENTITY_USE_RESOURCES } from './grant-helpers';
import { ApiKeyCredentialProviderIdentityPerms, TOKEN_VAULT_CREDENTIAL_SECRET_READ_PERMS, TOKEN_VAULT_CREDENTIAL_SECRET_WRITE_PERMS } from './perms';
import {
  throwIfInvalid,
  validateApiKeySecretJsonKey,
  validateApiKeyValue,
  validateCredentialProviderName,
  validateCredentialProviderTags,
} from './validation-helpers';
import type {
  ApiKeyCredentialProviderReference,
  CfnApiKeyCredentialProviderProps,
  IApiKeyCredentialProviderRef,
} from '../../../aws-bedrockagentcore';
import { CfnApiKeyCredentialProvider } from '../../../aws-bedrockagentcore';
import * as iam from '../../../aws-iam';
import type * as secretsmanager from '../../../aws-secretsmanager';
import type { IResource, ResourceProps, SecretValue } from '../../../core';
import { Lazy, Names, Resource, Token, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../../core/lib/metadata-resource';
import { propertyInjectable } from '../../../core/lib/prop-injectable';

/******************************************************************************
 *                                Interface
 *****************************************************************************/

/**
 * An API key credential provider registered in AgentCore Token Vault.
 */
export interface IApiKeyCredentialProvider extends IResource, iam.IGrantable, IApiKeyCredentialProviderRef {
  /**
   * The ARN of this credential provider.
   * @attribute
   */
  readonly credentialProviderArn: string;

  /**
   * The ARN of the Secrets Manager secret that stores the API key after the resource is created.
   *
   * May be undefined for resources imported without this attribute.
   *
   * @attribute
   */
  readonly apiKeySecretArn?: string;

  /**
   * Timestamp when the credential provider was created.
   * @attribute
   */
  readonly createdTime?: string;

  /**
   * Timestamp when the credential provider was last updated.
   * @attribute
   */
  readonly lastUpdatedTime?: string;

  /**
   * Grants IAM actions to the IAM principal.
   */
  grant(grantee: iam.IGrantable, ...actions: string[]): iam.Grant;

  /**
   * Grant `GetApiKeyCredentialProvider` and `ListApiKeyCredentialProviders`, scoped to this
   * provider and parent resources required by the Bedrock AgentCore authorization model.
   */
  grantRead(grantee: iam.IGrantable): iam.Grant;

  /**
   * Grant control plane permissions to manage this provider.
   */
  grantAdmin(grantee: iam.IGrantable): iam.Grant;

  /**
   * Grant permission to retrieve API key material for outbound calls (`GetResourceApiKey`).
   */
  grantUse(grantee: iam.IGrantable): iam.Grant;

  /**
   * Grant read, admin, and credential retrieval permissions.
   */
  grantFullAccess(grantee: iam.IGrantable): iam.Grant;

  /**
   * ARNs for use with gateway targets (`GatewayCredentialProvider.fromApiKeyIdentity` or `fromApiKeyIdentityArn`).
   */
  bindForGatewayApiKeyTarget(): GatewayApiKeyIdentityBinding;
}

/**
 * Provider and secret ARNs for wiring a Token Vault API key identity into a gateway target.
 */
export interface GatewayApiKeyIdentityBinding {
  /**
   * API key credential provider ARN.
   */
  readonly providerArn: string;

  /**
   * Secrets Manager secret ARN for the API key material.
   */
  readonly secretArn: string;

  /**
   * The secret you manage that holds the API key, when the provider uses one
   * (see {@link ApiKeyCredentialProviderProps.apiKeySecret}).
   *
   * AgentCore Identity reads that secret with its own permissions, so gateway targets
   * don't grant their role access to it.
   *
   * @default - the API key is stored in a secret managed by the service
   */
  readonly secret?: secretsmanager.ISecretRef;
}

/**
 * A Secrets Manager secret you manage that holds an API key.
 */
export interface ApiKeySecretReference {
  /**
   * The secret that stores the API key.
   */
  readonly secret: secretsmanager.ISecretRef;

  /**
   * The JSON key in the secret value that holds the API key.
   *
   * For example, `token` for a secret value of `{"token": "..."}`.
   */
  readonly jsonKey: string;
}

/**
 * Properties for a new {@link ApiKeyCredentialProvider} (Token Vault resource).
 */
export interface ApiKeyCredentialProviderProps {
  /**
   * Name of the credential provider.
   *
   * @default a name generated by CDK
   */
  readonly apiKeyCredentialProviderName?: string;

  /**
   * The API key value.
   *
   * **NOTE:** The API key will be included in the CloudFormation template as part of synthesis.
   * The service stores the key in Secrets Manager after creation, but the value is visible
   * in the template and deployment history. Use `SecretValue.unsafePlainText()` to explicitly
   * acknowledge plaintext, or pass a reference from another construct to avoid embedding the
   * literal value.
   *
   * If omitted, you can supply the key through another mechanism supported by the service.
   *
   * @default - no key in template (provider may still be created depending on service behavior)
   */
  readonly apiKey?: SecretValue;

  /**
   * An existing Secrets Manager secret that holds the API key.
   *
   * The provider references this secret instead of storing its own copy of the key
   * (`ApiKeySecretSource: EXTERNAL`), so the key never appears in the template or in the
   * deployment history. You keep managing the secret, including its rotation.
   *
   * AgentCore Identity reads the secret with its own permissions. Allow its service
   * principal `secretsmanager:GetSecretValue` in the secret's resource policy, and
   * `kms:Decrypt` on the key if the secret uses a customer managed key. The `grant*`
   * methods and gateway targets don't grant access to this secret.
   *
   * Cannot be combined with `apiKey`.
   *
   * @see https://aws.amazon.com/blogs/machine-learning/reference-your-own-aws-secrets-manager-secrets-in-amazon-bedrock-agentcore-identity/
   * @default - the API key is stored in a secret managed by the service
   */
  readonly apiKeySecret?: ApiKeySecretReference;

  /**
   * Tags for this credential provider.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Attributes for importing an existing API key credential provider.
 */
export interface ApiKeyCredentialProviderAttributes {
  /**
   * ARN of the credential provider.
   */
  readonly credentialProviderArn: string;

  /**
   * ARN of the Secrets Manager secret for the API key, if known.
   *
   * @default - not set; required for {@link ApiKeyCredentialProvider.bindForGatewayApiKeyTarget} on imported providers
   */
  readonly apiKeySecretArn?: string;

  /**
   * Resource creation time.
   *
   * @default - not set
   */
  readonly createdTime?: string;

  /**
   * Resource last-updated time.
   *
   * @default - not set
   */
  readonly lastUpdatedTime?: string;
}

/******************************************************************************
 *                         Abstract base
 *****************************************************************************/

abstract class ApiKeyCredentialProviderBase extends Resource implements IApiKeyCredentialProvider {
  public abstract readonly credentialProviderArn: string;
  public abstract readonly apiKeySecretArn?: string;
  public abstract readonly createdTime?: string;
  public abstract readonly lastUpdatedTime?: string;
  public readonly grantPrincipal: iam.IPrincipal = new iam.UnknownPrincipal({ resource: this });

  /**
   * The secret you manage that holds the API key, if the provider uses one.
   * @internal
   */
  protected _apiKeySecret?: secretsmanager.ISecretRef;

  public get apiKeyCredentialProviderRef(): ApiKeyCredentialProviderReference {
    return { credentialProviderArn: this.credentialProviderArn };
  }

  constructor(scope: Construct, id: string, props?: ResourceProps) {
    super(scope, id, props);
  }

  /**
   * [disable-awslint:no-grants]
   */
  public grant(grantee: iam.IGrantable, ...actions: string[]): iam.Grant {
    return iam.Grant.addToPrincipal({
      grantee,
      actions,
      resourceArns: buildIdentityResourceArns(this, this.credentialProviderArn, TOKEN_VAULT_API_KEY_PARENT_RESOURCES),
    });
  }

  /**
   * [disable-awslint:no-grants]
   */
  public grantRead(grantee: iam.IGrantable): iam.Grant {
    return grantReadWithList(
      this,
      grantee,
      this.credentialProviderArn,
      ApiKeyCredentialProviderIdentityPerms.READ_PERMS,
      ApiKeyCredentialProviderIdentityPerms.LIST_PERMS,
      TOKEN_VAULT_API_KEY_PARENT_RESOURCES,
    );
  }

  /**
   * [disable-awslint:no-grants]
   */
  public grantAdmin(grantee: iam.IGrantable): iam.Grant {
    const bedrock = this.grant(grantee, ...ApiKeyCredentialProviderIdentityPerms.ADMIN_PERMS);
    const secret = this.grantManagedSecret(grantee, [...TOKEN_VAULT_CREDENTIAL_SECRET_WRITE_PERMS]);
    return secret ? bedrock.combine(secret) : bedrock;
  }

  /**
   * [disable-awslint:no-grants]
   */
  public grantUse(grantee: iam.IGrantable): iam.Grant {
    const bedrock = iam.Grant.addToPrincipal({
      grantee,
      actions: [...ApiKeyCredentialProviderIdentityPerms.USE_PERMS],
      resourceArns: buildIdentityResourceArns(
        this, this.credentialProviderArn, [...TOKEN_VAULT_API_KEY_PARENT_RESOURCES, ...WORKLOAD_IDENTITY_USE_RESOURCES],
      ),
    });
    const secret = this.grantManagedSecret(grantee, [...TOKEN_VAULT_CREDENTIAL_SECRET_READ_PERMS]);
    return secret ? bedrock.combine(secret) : bedrock;
  }

  /**
   * [disable-awslint:no-grants]
   */
  public grantFullAccess(grantee: iam.IGrantable): iam.Grant {
    const bedrock = iam.Grant.addToPrincipal({
      grantee,
      actions: [...ApiKeyCredentialProviderIdentityPerms.FULL_ACCESS_PERMS],
      resourceArns: buildIdentityResourceArns(
        this, this.credentialProviderArn, [...TOKEN_VAULT_API_KEY_PARENT_RESOURCES, ...WORKLOAD_IDENTITY_USE_RESOURCES],
      ),
    });
    const secret = this.grantManagedSecret(
      grantee,
      [...TOKEN_VAULT_CREDENTIAL_SECRET_READ_PERMS, ...TOKEN_VAULT_CREDENTIAL_SECRET_WRITE_PERMS],
    );
    return secret ? bedrock.combine(secret) : bedrock;
  }

  /**
   * Grants actions on the secret the service manages for this provider. A secret you
   * manage is read by AgentCore Identity with its own permissions, so the grantee gets
   * no access to it.
   */
  private grantManagedSecret(grantee: iam.IGrantable, actions: string[]): iam.Grant | undefined {
    if (this._apiKeySecret) {
      return undefined;
    }
    return grantCredentialSecret(this, grantee, this.apiKeySecretArn, actions);
  }

  public abstract bindForGatewayApiKeyTarget(): GatewayApiKeyIdentityBinding;
}

/******************************************************************************
 *                                Class
 *****************************************************************************/

/**
 * L2 construct for `AWS::BedrockAgentCore::ApiKeyCredentialProvider`.
 *
 * Use this to register an API key identity in AgentCore Token Vault. To attach the identity to a
 * gateway target, use {@link GatewayCredentialProvider.fromApiKeyIdentity} with this construct, or
 * {@link ApiKeyCredentialProvider.bindForGatewayApiKeyTarget} with {@link GatewayCredentialProvider.fromApiKeyIdentityArn}.
 *
 * @see https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-resource-bedrockagentcore-apikeycredentialprovider.html
 * @resource AWS::BedrockAgentCore::ApiKeyCredentialProvider
 */
@propertyInjectable
export class ApiKeyCredentialProvider extends ApiKeyCredentialProviderBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-bedrockagentcore.ApiKeyCredentialProvider';

  /**
   * Import an existing API key credential provider.
   */
  public static fromApiKeyCredentialProviderAttributes(
    scope: Construct,
    id: string,
    attrs: ApiKeyCredentialProviderAttributes,
  ): IApiKeyCredentialProvider {
    class Import extends ApiKeyCredentialProviderBase {
      public readonly credentialProviderArn = attrs.credentialProviderArn;
      public readonly apiKeySecretArn = attrs.apiKeySecretArn;
      public readonly createdTime = attrs.createdTime;
      public readonly lastUpdatedTime = attrs.lastUpdatedTime;

      constructor(s: Construct, i: string) {
        super(s, i);
      }

      public bindForGatewayApiKeyTarget(): GatewayApiKeyIdentityBinding {
        if (this.apiKeySecretArn == null || this.apiKeySecretArn === '') {
          throw new ValidationError(
            lit`MissingApiKeySecretArn`,
            'apiKeySecretArn is not available on this ApiKeyCredentialProvider (imported providers must pass apiKeySecretArn in fromApiKeyCredentialProviderAttributes).',
            this,
          );
        }
        return {
          providerArn: this.credentialProviderArn,
          secretArn: this.apiKeySecretArn,
        };
      }
    }
    return new Import(scope, id);
  }

  public readonly credentialProviderArn: string;
  /**
   * The name of this API key credential provider.
   * @attribute
   */
  public readonly apiKeyCredentialProviderName: string;
  public readonly createdTime?: string;
  public readonly lastUpdatedTime?: string;

  private _apiKeySecretArn?: string;
  private readonly __resource: CfnApiKeyCredentialProvider;

  public get apiKeySecretArn(): string | undefined {
    if (this._apiKeySecretArn === undefined) {
      this._apiKeySecretArn = this._apiKeySecret
        ? this._apiKeySecret.secretRef.secretId
        : Token.asString(this.__resource.attrApiKeySecretArn);
    }
    return this._apiKeySecretArn;
  }

  constructor(scope: Construct, id: string, props: ApiKeyCredentialProviderProps = {}) {
    super(scope, id, {
      physicalName: props.apiKeyCredentialProviderName
        ?? Lazy.string({ produce: () => Names.uniqueResourceName(this, { maxLength: 128 }) }),
    });

    addConstructMetadata(this, props);

    this.apiKeyCredentialProviderName = this.physicalName;

    const apiKeyValue = props.apiKey?.unsafeUnwrap();

    throwIfInvalid(validateCredentialProviderName, this.apiKeyCredentialProviderName, this);
    throwIfInvalid(validateApiKeyValue, apiKeyValue, this);
    throwIfInvalid(validateCredentialProviderTags, props.tags, this);

    if (props.apiKeySecret) {
      if (props.apiKey) {
        throw new ValidationError(
          lit`ApiKeyWithApiKeySecret`,
          'Specify either apiKey or apiKeySecret, not both.',
          this,
        );
      }
      throwIfInvalid(validateApiKeySecretJsonKey, props.apiKeySecret.jsonKey, this);
      this._apiKeySecret = props.apiKeySecret.secret;
    }

    const cfnProps: CfnApiKeyCredentialProviderProps = {
      name: this.apiKeyCredentialProviderName,
      apiKey: apiKeyValue,
      ...(props.apiKeySecret && {
        apiKeySecretSource: 'EXTERNAL',
        apiKeySecretConfig: {
          secretId: props.apiKeySecret.secret.secretRef.secretId,
          jsonKey: props.apiKeySecret.jsonKey,
        },
      }),
      tags: props.tags && Object.keys(props.tags).length > 0
        ? Object.entries(props.tags).map(([key, value]) => ({ key, value }))
        : undefined,
    };

    this.__resource = new CfnApiKeyCredentialProvider(this, 'Resource', cfnProps);

    this.credentialProviderArn = this.__resource.attrCredentialProviderArn;
    this.createdTime = this.__resource.attrCreatedTime;
    this.lastUpdatedTime = this.__resource.attrLastUpdatedTime;
  }

  /**
   * ARNs for {@link GatewayCredentialProvider.fromApiKeyIdentity} / {@link GatewayCredentialProvider.fromApiKeyIdentityArn}.
   */
  @MethodMetadata()
  public bindForGatewayApiKeyTarget(): GatewayApiKeyIdentityBinding {
    const secretArn = this.apiKeySecretArn;
    if (secretArn == null) {
      throw new ValidationError(
        lit`MissingApiKeySecretArn`,
        'apiKeySecretArn is not available — the CloudFormation attribute has not resolved yet.',
        this,
      );
    }
    return {
      providerArn: this.credentialProviderArn,
      secretArn,
      secret: this._apiKeySecret,
    };
  }
}
