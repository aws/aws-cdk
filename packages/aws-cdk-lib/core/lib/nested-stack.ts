import * as crypto from 'crypto';
import { Construct, Node } from 'constructs';
import { FileAssetPackaging } from './assets';
import { Fn } from './cfn-fn';
import { Aws } from './cfn-pseudo';
import type { CfnResource } from './cfn-resource';
import { CfnStack } from './cloudformation.generated';
import type { Duration } from './duration';
import { UnscopedValidationError } from './errors';
import type { IBox } from './helpers-internal/box';
import { Box } from './helpers-internal/box';
import { Lazy } from './lazy';
import { Names } from './names';
import { NESTED_STACK_TYPE, STACK_TYPE } from './private/core-construct-finders';
import { RemovalPolicy } from './removal-policy';
import type { IResolveContext } from './resolvable';
import { Stack } from './stack';
import { NestedStackSynthesizer } from './stack-synthesizers';
import { Token } from './token';
import * as cxapi from '../../cx-api';
import { lit } from './private/literal-string';

/**
 * Initialization props for the `NestedStack` construct.
 *
 */
export interface NestedStackProps {
  /**
   * The set value pairs that represent the parameters passed to CloudFormation
   * when this nested stack is created. Each parameter has a name corresponding
   * to a parameter defined in the embedded template and a value representing
   * the value that you want to set for the parameter.
   *
   * The nested stack construct will automatically synthesize parameters in order
   * to bind references from the parent stack(s) into the nested stack.
   *
   * @default - no user-defined parameters are passed to the nested stack
   */
  readonly parameters?: { [key: string]: string };

  /**
   * The length of time that CloudFormation waits for the nested stack to reach
   * the CREATE_COMPLETE state.
   *
   * When CloudFormation detects that the nested stack has reached the
   * CREATE_COMPLETE state, it marks the nested stack resource as
   * CREATE_COMPLETE in the parent stack and resumes creating the parent stack.
   * If the timeout period expires before the nested stack reaches
   * CREATE_COMPLETE, CloudFormation marks the nested stack as failed and rolls
   * back both the nested stack and parent stack.
   *
   * @default - no timeout
   */
  readonly timeout?: Duration;

  /**
   * The Simple Notification Service (SNS) topics to publish stack related
   * events.
   *
   * @default - notifications are not sent for this stack.
   */
  readonly notificationArns?: string[];

  /**
   * Policy to apply when the nested stack is removed
   *
   * The default is `Destroy`, because all Removal Policies of resources inside the
   * Nested Stack should already have been set correctly. You normally should
   * not need to set this value.
   *
   * @default RemovalPolicy.DESTROY
   */
  readonly removalPolicy?: RemovalPolicy;

  /**
   * A description of the stack.
   *
   * @default - No description.
   */
  readonly description?: string;

  /**
   * Enable this flag to suppress indentation in generated CloudFormation templates.
   *
   * If not specified, the value of the `@aws-cdk/core:suppressTemplateIndentation`
   * context key will be used. If that is not specified, then the
   * default value `false` will be used.
   *
   * @default - the value of `@aws-cdk/core:suppressTemplateIndentation`, or `false` if that is not set.
   */
  readonly suppressTemplateIndentation?: boolean;
}

/**
 * A CloudFormation nested stack.
 *
 * When you apply template changes to update a top-level stack, CloudFormation
 * updates the top-level stack and initiates an update to its nested stacks.
 * CloudFormation updates the resources of modified nested stacks, but does not
 * update the resources of unmodified nested stacks.
 *
 * Furthermore, this stack will not be treated as an independent deployment
 * artifact (won't be listed in "cdk list" or deployable through "cdk deploy"),
 * but rather only synthesized as a template and uploaded as an asset to S3.
 *
 * Cross references of resource attributes between the parent stack and the
 * nested stack will automatically be translated to stack parameters and
 * outputs.
 *
 * `Tags.of(nestedStack)` applies tags to resources within the nested stack.
 * These tags are also copied to the `AWS::CloudFormation::Stack` resource in the
 * parent template at priority 0, without preserving the nested tag priority.
 * Tags added from the parent scope have priority 100 by default and take
 * precedence on that stack resource regardless of the nested tag priority.
 * Removing a tag in the nested scope does not remove a parent-scope tag from
 * that stack resource.
 *
 */
export class NestedStack extends Stack {
  /**
   * Checks if `x` is an object of type `NestedStack`.
   */
  public static isNestedStack(x: any): x is NestedStack {
    return NESTED_STACK_TYPE.isMarked(x);
  }

  public readonly templateFile: string;
  public readonly nestedStackResource?: CfnResource;

  private readonly parameters: { [name: string]: string };
  private readonly resource: CfnStack;
  private readonly _contextualStackId: string;
  private readonly _contextualStackName: string;
  private _templateUrl: IBox<string | null> = Box.fromValue(null);
  private _parentStack: Stack;

  constructor(scope: Construct, id: string, props: NestedStackProps = { }) {
    const parentStack = findParentStack(scope);

    super(scope, id, {
      env: { account: parentStack.account, region: parentStack.region },
      synthesizer: new NestedStackSynthesizer(parentStack.synthesizer),
      description: props.description,
      crossRegionReferences: parentStack._crossRegionReferences,
      suppressTemplateIndentation: props.suppressTemplateIndentation,
    });

    this._parentStack = parentStack;

    const parentScope = new Construct(scope, id + '.NestedStack');

    NESTED_STACK_TYPE.mark(this);

    // this is the file name of the synthesized template file within the cloud assembly
    this.templateFile = `${Names.uniqueId(this)}.nested.template.json`;
    this.node.addMetadata(cxapi.CDK_TEMPLATE_FILE_KEY, this.templateFile);

    this.parameters = props.parameters || {};

    this.resource = new CfnStack(parentScope, `${id}.NestedStackResource`, {
      // This value cannot be cached since it changes during the synthesis phase
      // Cannot replace token allocation with memoized getter since we are passing the value to an L1
      // eslint-disable-next-line @cdklabs/no-unconditional-token-allocation
      templateUrl: Token.asString(this._templateUrl.derive((url) => url || '<unresolved>')),
      parameters: Lazy.any({ produce: () => Object.keys(this.parameters).length > 0 ? this.parameters : undefined }),
      notificationArns: props.notificationArns,
      timeoutInMinutes: props.timeout ? props.timeout.toMinutes() : undefined,
    });
    this.resource.applyRemovalPolicy(props.removalPolicy ?? RemovalPolicy.DESTROY);

    this.nestedStackResource = this.resource;
    this.node.defaultChild = this.resource;

    // context-aware stack name: if resolved from within this stack, return AWS::StackName
    // if resolved from the outer stack, use the { Ref } of the AWS::CloudFormation::Stack resource
    // which resolves the ARN of the stack. We need to extract the stack name, which is the second
    // component after splitting by "/"
    this._contextualStackName = this.contextualAttribute(Aws.STACK_NAME, Fn.select(1, Fn.split('/', this.resource.ref)));
    this._contextualStackId = this.contextualAttribute(Aws.STACK_ID, this.resource.ref);
  }

  /**
   * An attribute that represents the name of the nested stack.
   *
   * This is a context aware attribute:
   * - If this is referenced from the parent stack, it will return a token that parses the name from the stack ID.
   * - If this is referenced from the context of the nested stack, it will return `{ "Ref": "AWS::StackName" }`
   *
   * Example value: `mystack-mynestedstack-sggfrhxhum7w`
   * @attribute
   */
  public get stackName() {
    return this._contextualStackName;
  }

  /**
   * An attribute that represents the ID of the stack.
   *
   * This is a context aware attribute:
   * - If this is referenced from the parent stack, it will return `{ "Ref": "LogicalIdOfNestedStackResource" }`.
   * - If this is referenced from the context of the nested stack, it will return `{ "Ref": "AWS::StackId" }`
   *
   * Example value: `arn:aws:cloudformation:us-east-2:123456789012:stack/mystack-mynestedstack-sggfrhxhum7w/f449b250-b969-11e0-a185-5081d0136786`
   * @attribute
   */
  public get stackId() {
    return this._contextualStackId;
  }

  /**
   * Assign a value to one of the nested stack parameters.
   * @param name The parameter name (ID)
   * @param value The value to assign
   */
  public setParameter(name: string, value: string) {
    this.parameters[name] = value;
  }

  /**
   * Defines an asset at the parent stack which represents the template of this
   * nested stack.
   *
   * This private API is used by `App.prepare()` within a loop that rectifies
   * references every time an asset is added. This is because (at the moment)
   * assets are addressed using CloudFormation parameters.
   *
   * @returns `true` if a new asset was added or `false` if an asset was
   * previously added. When this returns `true`, App will do another reference
   * rectification cycle.
   *
   * @internal
   */
  public _prepareTemplateAsset() {
    if (this._templateUrl.get()) {
      return false;
    }

    // When adding tags to nested stack, the tags need to be added to all the resources in
    // nested stack, which is handled by the `tags` property, But to tag the
    //  tags have to be added in the parent stack CfnStack resource. The CfnStack resource created
    // by this class don't share the same TagManager as that of the one exposed by the `tag` property of the
    //  class, all the tags need to be copied to the CfnStack resource before synthesizing the resource.
    // See https://github.com/aws/aws-cdk/pull/19128
    Object.entries(this.tags.tagValues()).forEach(([key, value]) => {
      this.resource.tags.setTag(key, value);
    });

    const cfn = JSON.stringify(this._toCloudFormation());
    const templateHash = crypto.createHash('sha256').update(cfn).digest('hex');

    const templateLocation = this._parentStack.synthesizer.addFileAsset({
      packaging: FileAssetPackaging.FILE,
      sourceHash: templateHash,
      fileName: this.templateFile,
      // this.stackName is a Token for nested stacks, so use something else
      displayName: `${Names.stackRelativeConstructPath(this)} Nested Stack Template`,
    });

    this.addResourceMetadata(this.resource, 'TemplateURL');

    // if bucketName/objectKey are cfn parameters from a stack other than the parent stack, they will
    // be resolved as cross-stack references like any other (see "multi" tests).
    this._templateUrl.set(`https://s3.${this._parentStack.region}.${this._parentStack.urlSuffix}/${templateLocation.bucketName}/${templateLocation.objectKey}`);
    return true;
  }

  private contextualAttribute(innerValue: string, outerValue: string) {
    return Token.asString({
      resolve: (context: IResolveContext) => {
        if (Stack.of(context.scope) === this) {
          return innerValue;
        } else {
          return outerValue;
        }
      },
    });
  }

  private addResourceMetadata(resource: CfnResource, resourceProperty: string) {
    if (!this.node.tryGetContext(cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT)) {
      return; // not enabled
    }

    // tell tools such as SAM CLI that the "TemplateURL" property of this resource
    // points to the nested stack template for local emulation
    resource.cfnOptions.metadata = resource.cfnOptions.metadata || { };
    resource.cfnOptions.metadata[cxapi.ASSET_RESOURCE_METADATA_PATH_KEY] = this.templateFile;
    resource.cfnOptions.metadata[cxapi.ASSET_RESOURCE_METADATA_PROPERTY_KEY] = resourceProperty;
  }

  public get bundlingRequired() {
    return this._parentStack.bundlingRequired;
  }

  /**
   * Not a true top-level stack.
   *
   * @internal
   */
  public get _isTopLevelStack(): boolean {
    return false;
  }
}

/**
 * Validates the scope for a nested stack. Nested stacks must be defined within the scope of another `Stack`.
 */
function findParentStack(scope: Construct): Stack {
  if (!scope) {
    throw new UnscopedValidationError(lit`NestedStacksCannotDefined`, 'Nested stacks cannot be defined as a root construct');
  }

  const parentStack = Node.of(scope).scopes.reverse().find(p => STACK_TYPE.isMarked(p));
  if (!parentStack) {
    throw new UnscopedValidationError(lit`MustBeNestedStacksDefined`, 'Nested stacks must be defined within scope of another non-nested stack');
  }

  return parentStack as Stack;
}
