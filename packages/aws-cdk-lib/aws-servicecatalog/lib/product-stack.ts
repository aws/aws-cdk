import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Construct, IConstruct } from 'constructs';
import * as cxapi from '../../cx-api';
import { ProductStackSynthesizer } from './private/product-stack-synthesizer';
import type { ProductStackHistory } from './product-stack-history';
import type { IBucket } from '../../aws-s3';
import type { ServerSideEncryption } from '../../aws-s3-deployment';
import * as cdk from '../../core';
import { UnscopedValidationError, ValidationError } from '../../core';
import type { IBox } from '../../core/lib/helpers-internal';
import { Box } from '../../core/lib/helpers-internal';
import { noBoxStackTraces } from '../../core/lib/no-box-stack-traces';
import type { IConstructReferenceHandler, DependencyPair, ReferenceValue } from '../../core/lib/private/construct-reference-handlers';
import { assertStackScoped, CONSTRUCT_REFERENCE_HANDLER, createSameEnvironmentExpression } from '../../core/lib/private/construct-reference-handlers';
import { SERVICE_SPECIFIC_TEMPLATE_PRODUCER } from '../../core/lib/private/core-construct-finders';
import { lit } from '../../core/lib/private/literal-string';

/**
 * Product stack props.
 */
export interface ProductStackProps {
  /**
   * A Bucket can be passed to store assets, enabling ProductStack Asset support
   *
   * @default - No Bucket provided and Assets will not be supported.
   */
  readonly assetBucket?: IBucket;

  /**
   * A ServerSideEncryption can be enabled to encrypt assets that are put into assetBucket
   *
   * @default - No encryption is used
   */
  readonly serverSideEncryption? : ServerSideEncryption;

  /**
   * For AWS_KMS ServerSideEncryption a KMS KeyId must be provided which will be used to encrypt assets
   *
   * @default - No KMS KeyId and SSE_KMS encryption cannot be used
   */
  readonly serverSideEncryptionAwsKmsKeyId? : string;

  /**
   * The amount of memory (in MiB) to allocate to the AWS Lambda function which
   * replicates the files from the CDK bucket to the destination bucket.
   *
   * If you are deploying large files, you will need to increase this number
   * accordingly.
   *
   * @default 128
   */
  readonly memoryLimit?: number;

  /**
   * A description of the stack.
   *
   * @default - No description.
   */
  readonly description?: string;

  /**
   * Include runtime versioning information in this Stack
   *
   * @default - `analyticsReporting` setting of containing `App`, or value of
   * 'aws:cdk:version-reporting' context key
   */
  readonly analyticsReporting?: boolean;
}

/**
 * A Service Catalog product stack, which is similar in form to a Cloudformation nested stack.
 * You can add the resources to this stack that you want to define for your service catalog product.
 *
 * This stack will not be treated as an independent deployment
 * artifact (won't be listed in "cdk list" or deployable through "cdk deploy"),
 * but rather only synthesized as a template and uploaded as an asset to S3.
 *
 */
@noBoxStackTraces
export class ProductStack extends cdk.Stack {
  public readonly templateFile: string;
  private _parentProductStackHistory?: ProductStackHistory;
  private _templateUrl: IBox<string | undefined> = Box.fromValue<string | undefined>(undefined);
  private _parentStack: cdk.Stack;
  private assetBucket?: IBucket;

  constructor(scope: Construct, id: string, props: ProductStackProps = {}) {
    const parentStack = findParentStack(scope);
    super(scope, id, {
      analyticsReporting: props.analyticsReporting,
      description: props.description,
      synthesizer: new ProductStackSynthesizer({
        parentStack,
        assetBucket: props.assetBucket,
        serverSideEncryption: props.serverSideEncryption,
        serverSideEncryptionAwsKmsKeyId: props.serverSideEncryptionAwsKmsKeyId,
        memoryLimit: props.memoryLimit,
      }),
    });

    this._parentStack = parentStack;

    // this is the file name of the synthesized template file within the cloud assembly
    this.templateFile = `${cdk.Names.uniqueId(this)}.product.template.json`;
    this.assetBucket = props.assetBucket;

    SERVICE_SPECIFIC_TEMPLATE_PRODUCER.mark(this);
    CONSTRUCT_REFERENCE_HANDLER.set(this, PRODUCT_STACK_REFERENCE_HANDLER);
  }

  /**
   * Set the parent product stack history
   *
   * @internal
   */
  public _setParentProductStackHistory(parentProductStackHistory: ProductStackHistory) {
    return this._parentProductStackHistory = parentProductStackHistory;
  }

  /**
   * Fetch the template URL.
   *
   * @internal
   */
  public _getTemplateUrl(): string {
    return cdk.Token.asString(this._templateUrl);
  }

  /**
   * Fetch the asset bucket.
   *
   * @internal
   */
  public _getAssetBucket(): IBucket | undefined {
    return this.assetBucket;
  }

  /**
   * Fetch the parent Stack.
   *
   * @internal
   */
  public _getParentStack(): cdk.Stack {
    return this._parentStack;
  }

  /**
   * Synthesize the product stack template, overrides the `super` class method.
   *
   * Defines an asset at the parent stack which represents the template of this
   * product stack.
   *
   * @internal
   */
  public _synthesizeTemplate(session: cdk.ISynthesisSession): void {
    const cfn = JSON.stringify(this._toCloudFormation(), undefined, 2);
    const templateHash = crypto.createHash('sha256').update(cfn).digest('hex');
    this.node.addMetadata(cxapi.CDK_TEMPLATE_FILE_KEY, this.templateFile);

    this._templateUrl.set(this._parentStack.synthesizer.addFileAsset({
      packaging: cdk.FileAssetPackaging.FILE,
      sourceHash: templateHash,
      fileName: this.templateFile,
      displayName: `${this.node.path} Template`,
    }).httpUrl);

    if (this._parentProductStackHistory) {
      this._parentProductStackHistory._writeTemplateToSnapshot(cfn);
    }

    fs.writeFileSync(path.join(session.assembly.outdir, this.templateFile), cfn);
  }

  /**
   * Not a true top-level stack.
   *
   * @internal
   */
  public get _producesArtifact(): boolean {
    return false;
  }
}

const PRODUCT_STACK_REFERENCE_HANDLER: IConstructReferenceHandler = {
  deploysAsTopLevelStack: true,

  assertInnerTargetCanExposeDependency(_self: IConstruct, pair: DependencyPair): void {
    // There may be 0..N deployments of the ProductStack at any time in the future, so there's no way to wait for a resource inside
    throw new UnscopedValidationError(lit`DependencyNotAllowed`, `You cannot have a dependency from '${pair.source.construct.node.path}' to '${pair.target.construct.node.path}' (inside a ProductStack): the ProductStack may be deployed any time, or never at all`);
  },

  assertInnerSourceCanConsumeDependency(_self: IConstruct, pair: DependencyPair): void {
    // Theoretically, it's fine to depend on some resource outside the product, because we could make the Product
    // resource depend on something.
    //
    // Unfortunately, we cannot do it from this construct because we don't KNOW
    // the `Product` when looking at the `ProductStack`. So this is a failure of
    // design, but the current reality.
    throw new UnscopedValidationError(lit`DependencyNotAllowed`, `You cannot have a dependency from '${pair.source.construct.node.path}' (inside a ProductStack) to '${pair.target.construct.node.path}': construct does not have enough information to establish the dependency`);
  },

  dependencyProxy(self: IConstruct) {
    throw new cdk.ValidationError(lit`DependencyNotAllowed`, 'You can not add a dependency on a ProductStack construct; it is not a deployable construct itself', self);
  },

  exposeInnerValue: function (_self: IConstruct, value: ReferenceValue): ReferenceValue {
    // There may be 0..N deployments of the ProductStack at any time in the future, so there's no way to reference a value produced inside
    throw new UnscopedValidationError(lit`ReferenceNotAllowed`, `You cannot reference a value from '${value.source.construct.node.path}' at '${value.target.construct.node.path}' (inside a ProductStack): the ProductStack may be deployed any time, or never at all`);
  },

  consumeOuterValue: function (self: IConstruct, value: ReferenceValue): ReferenceValue {
    const { producer: producerStack, value: ref } = assertStackScoped(value.expression);

    // A ProductStack has no environment of its own: it can be provisioned anywhere. Importing a value
    // constrains it to be provisioned in the same environment as the producer, so we can always use a
    // same-environment expression. No stack dependency: the product is not deployed as part of this app.
    cdk.Annotations.of(self).addWarningV2('@aws-cdk/aws-servicecatalog:productStackImportPinsEnvironment',
      `ProductStack consumes values from stack '${producerStack.node.path}': it can only be provisioned in the same account (and region, for strong references) as that stack`);

    return { ...value, expression: createSameEnvironmentExpression(producerStack, ref, value.crossStackStrength) };
  },
};

/**
 * Validates the scope for a product stack, which must be defined within the scope of another `Stack`.
 */
function findParentStack(scope: Construct): cdk.Stack {
  try {
    const parentStack = cdk.Stack.of(scope);
    return parentStack as cdk.Stack;
  } catch {
    throw new ValidationError(lit`ProductStackMustBeDefinedWithinStack`, 'Product stacks must be defined within scope of another non-product stack', scope);
  }
}
