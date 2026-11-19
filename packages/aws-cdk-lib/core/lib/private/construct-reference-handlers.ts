import type { IConstruct } from 'constructs';
import * as cxapi from '../../../cx-api';
import { AssumptionError, UnscopedValidationError } from '../errors';
import type { Stage } from '../stage';
import type { DeploymentUnit } from './construct-references';
import { templateStackOf, stageOf } from './core-construct-finders';
import { lit } from './literal-string';
import { Annotations } from '../annotations';
import { CfnDynamicReference, CfnDynamicReferenceService } from '../cfn-dynamic-reference';
import { Fn } from '../cfn-fn';
import { CfnOutput } from '../cfn-output';
import type { CfnResource } from '../cfn-resource';
import { ReferenceStrength } from '../cross-stack-reference-strength';
import { ExportReader } from '../custom-resource-provider/cross-region-export-providers/export-reader-provider';
import { Names } from '../names';
import type { NestedStack } from '../nested-stack';
import { type Reference } from '../reference';
import type { Stack } from '../stack';
import { Token } from '../token';
import { ResolutionTypeHint } from '../type-hints';
import { AssociatedData } from './associated-data';
import type { CfnReference } from './cfn-reference';
import { iterateTemplateCfnResources } from './construct-iteration';
import type { Intrinsic } from './intrinsic';
import { STRING_LIST_REFERENCE_DELIMITER } from './refs';
import { CfnParameter } from '../cfn-parameter';
import { createGetStackOutput } from './get-stack-output';
import { makeUniqueId } from './uniqueid';
import { ExportWriter } from '../custom-resource-provider/cross-region-export-providers/export-writer-provider';

/**
 * Interface for the class that handles how references are exposed and consumed across the boundary of a specific deployment unit.
 */
export interface IConstructReferenceHandler {
  /**
   * The template is deployed independently of the Stack that encloses it.
   *
   * This means that, when deployed, it will create a "CloudFormation Stack"
   * that is not nested in another CloudFormation Stack.
   *
   * For references and dependencies it sits next to the top-level Stacks in its
   * Stage, not inside its parent Stack.
   */
  readonly deploysAsTopLevelStack: boolean;

  /**
   * Called on parent deployment units if something outside the deployment takes a dependency on a deployment unit inside it.
   *
   * Ultimately the dependency will be reified on the sibling deployment units at the top level of the deployment unit hierarchy,
   * but this allows deployment units on the path to have a veto.
   */
  assertInnerTargetCanExposeDependency(self: IConstruct, pair: DependencyPair): void;

  /**
   * Called on parent deployment units if something inside the deployment unit takes a dependency on something outside it.
   *
   * Ultimately the dependency will be reified on the sibling deployment units at the top level of the deployment unit hierarchy,
   * but this allows deployment units on the path to have a veto.
   */
  assertInnerSourceCanConsumeDependency(self: IConstruct, pair: DependencyPair): void;

  /**
   * For template producers, this returns the resource that should be used to establish the dependency.
   *
   * Either a 'Stack' resource that we will call `_addStackDependency` on, or a
   * 'Resource' that we will call `_addResourceDependency` on. This is the opportunity for an implementor
   * to throw an error if taking dependencies is not possible.
   */
  dependencyProxy(self: IConstruct): DependencyProxy;

  /**
   * Called on a deployment unit if a value inside its scope needs to be transported outside of it.
   *
   * Return the transformed value that should be used outside the deployment unit.
   */
  exposeInnerValue(self: IConstruct, value: ReferenceValue): ReferenceValue;

  /**
   * Called on a deployment unit to transport a value from outside its scope into it.
   *
   * Return the transformed value that should be used inside the deployment unit.
   */
  consumeOuterValue(self: IConstruct, value: ReferenceValue): ReferenceValue;
}

/**
 * The resource(s) that will be involved in establishing a dependency between given deployment units.
 *
 * Dependencies will only be established between proxies of the same type.
 */
export type DependencyProxy =
  | { type: 'stack'; stack: Stack }
  | { type: 'resources'; resources: () => Iterable<CfnResource> }
  ;

/**
 * A representation of a pair of deployment units involved in a dependency or reference
 */
export interface DependencyPair {
  /**
   * Origin of the dependency (also the "consumer" of a reference).
   */
  readonly source: DeploymentUnit;

  /**
   * Destination of the dependency (also the "producer" of a reference).
   */
  readonly target: DeploymentUnit;
}

/**
 * Representation of a Reference's value as it is being transported between deployment units.
 */
export interface ReferenceValue extends DependencyPair {
  /**
   * Strength of the reference when crossing stack boundaries.
   */
  readonly crossStackStrength: ReferenceStrength;

  /**
   * The expression that a consumer in the current scope uses to refer to the value.
   */
  readonly expression: ReferenceExpression;

  /**
   * The original Reference that this value represents.
   */
  readonly originalRef: Reference;

  /**
   * Necessary to keep templates the same through a refactoring.
   *
   * Because of the way the value transporting algorithm was written previously,
   * nested-stacks-in-nested-stacks would use the stringification of the
   * reference from the first-level nested stack parameter to build their
   * own parameter identifiers.
   */
  readonly nestedParameterRef?: Reference;
}

/**
 * The current type of the value as it is being transported between deployment units
 *
 * Potentially adds metadata in case of an SSM parameter.
 */
export type ReferenceExpression =
  | { type: 'global-expression'; value: Intrinsic }
  | { type: 'element-ref'; value: Reference }
  // A value readable in the scope of the top-level stack `producer`, on its way out of that stack.
  // The consuming top-level stack decides how the value crosses over.
  | { type: 'stack-scoped'; value: Reference; producer: Stack };

export const CONSTRUCT_REFERENCE_HANDLER = new AssociatedData<IConstructReferenceHandler>('@aws-cdk/core.ConstructReferenceHandler');

/**
 * Default implementations for construct reference handlers
 *
 * For built-in types, these are set in stone. For service-specific template producers, they can
 * be overridden by a setting a `CONSTRUCT_REFERENCE_HANDLER` on the construct object.
 */
export const DEFAULT_REFERENCE_HANDLERS = {
  stage: subT({
    deploysAsTopLevelStack: false,
    assertInnerTargetCanExposeDependency(_self: IConstruct, pair: DependencyPair): void {
      this.nope(pair);
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, pair: DependencyPair): void {
      this.nope(pair);
    },
    nope(pair: DependencyPair): never {
      // Stages cannot have dependencies between them, but that isn't really
      // fundamental. That's more because there is currently no way in the construct
      // framework to express such a dependency. It *can* be expressed in the underlying
      // Cloud Assembly manifest, so there could be a way, but the core library currently
      // does not expose it.
      const sourceStage = stageOf(pair.source.construct);
      const targetStage = stageOf(pair.target.construct);

      throw new UnscopedValidationError(lit`NoCrossStageDependency`, `You cannot have a dependency or reference from '${pair.source.construct.node.path}' (in ${describeStage(sourceStage)}) to '${pair.target.construct.node.path}' (in ${describeStage(targetStage)}): cannot cross stage boundaries`);
    },
    dependencyProxy(self: IConstruct): DependencyProxy {
      throw new AssumptionError(lit`NoTemplateProducer`, `dependencyProxy: called on a non-template producer: ${self.constructor.name}`);
    },
    exposeInnerValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
    consumeOuterValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
  }),

  // This is the handler for an artifact-producting `cdk.Stack`
  artifactStack: {
    deploysAsTopLevelStack: true,
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always expose a dependency.
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always consume a dependency.
    },
    dependencyProxy(self: IConstruct): DependencyProxy {
      return { type: 'stack', stack: self as Stack };
    },
    exposeInnerValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      assertElementReference(value.expression);

      // Only the consumer knows enough to decide how the value crosses over (see consumeOuterValue)
      return {
        ...value,
        expression: { type: 'stack-scoped', value: value.expression.value, producer: self as Stack },
      };
    },
    consumeOuterValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      const consumerStack = self as Stack;
      const { producer: producerStack, value: ref } = assertStackScoped(value.expression);

      emitRefStrengthHint(self);

      consumerStack.addStackDependency(producerStack,
        `${value.source.construct.node.path} -> ${value.target.construct.node.path}.${value.originalRef.displayName}`);

      const producer = stackEnv(producerStack);
      const consumer = stackEnv(consumerStack);

      let expression: ReferenceExpression;
      if (producer.account !== consumer.account) {
        expression = createCrossAccountExpression(producerStack, consumerStack, ref, value.crossStackStrength);
      } else if (producer.region !== consumer.region) {
        expression = createCrossRegionExpression(producerStack, consumerStack, ref, value.crossStackStrength);
      } else {
        expression = createSameEnvironmentExpression(producerStack, ref, value.crossStackStrength);
      }

      return { ...value, expression };
    },
  },

  construct: {
    deploysAsTopLevelStack: false,
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A construct never contains anything
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A construct never contains anything
    },
    dependencyProxy(self: IConstruct): DependencyProxy {
      return { type: 'resources', resources: () => iterateTemplateCfnResources(self) };
    },
    exposeInnerValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return value;
    },
    consumeOuterValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      if (value.expression.type === 'stack-scoped') {
        throw new AssumptionError(lit`InvalidCrossStackValue`, `consumeOuterValue: a stack-scoped value must be consumed by a top-level stack first, at ${value.source.construct.node.path}`);
      }
      return value;
    },
  },

  nestedStack: subT({
    deploysAsTopLevelStack: false,
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always expose a dependency.
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always consume a dependency.
    },
    dependencyProxy(self: IConstruct): DependencyProxy {
      return { type: 'resources', resources: () => [(self as NestedStack).nestedStackResource!] };
    },
    exposeInnerValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      assertElementReference(value.expression);

      // if the producer is nested, always publish the value through a
      // cloudformation output and resolve recursively with the Fn::GetAtt
      // of the output in the parent stack.

      // one might ask, if the consumer is not a parent of the producer,
      // why not just use export/import? the reason is that we cannot
      // generate an "export name" from a nested stack because the export
      // name must contain the stack name to ensure uniqueness, and we
      // don't know the stack name of a nested stack before we deploy it.
      // therefore, we can only export from a top-level stack.
      return {
        ...value,
        expression: createNestedStackOutput(self as NestedStack, value.expression.value),
      };
    },
    consumeOuterValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      if (value.expression.type === 'global-expression') { return value; }
      assertElementReference(value.expression);

      // Subsequent nested stacks will always reuse this reference to build the parameter name.
      const namingRef = value.nestedParameterRef ?? value.expression.value;
      return {
        ...value,
        nestedParameterRef: namingRef,
        expression: createNestedStackParameter(self as NestedStack, produceExportableString(value.expression.value), namingRef),
      };
    },
  }),

  defaultTemplateProducer: subT({
    deploysAsTopLevelStack: false,
    assertInnerTargetCanExposeDependency(_self: IConstruct, pair: DependencyPair): void {
      this.nope(pair);
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, pair: DependencyPair): void {
      // Default implementation does not allow exposing inner dependency targets; can be overridden by specific handlers if needed.
      this.nope(pair);
    },
    dependencyProxy(self: IConstruct): DependencyProxy {
      throw new AssumptionError(lit`TemplateProducerNotImplemented`, `dependencyProxy: template producer ${self.constructor.name} should have called CONSTRUCT_REFERENCE_HANDLER.set(this, ...)`);
    },
    exposeInnerValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
    consumeOuterValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
    nope(pair: DependencyPair): never {
      throw new UnscopedValidationError(lit`DependencyNotAllowed`, `You cannot have a dependency or reference from '${pair.source.construct.node.path}' to '${pair.target.construct.node.path}': cannot cross template boundaries`);
    },
  }),
} satisfies Record<string, IConstructReferenceHandler>; // Restrict the value type but allow inferencing the keys

/**
 * Accept subtypes of A and return them as A (used above in the typed map)
 */
function subT<A, B extends A>(x: B): A {
  return x;
}

/**
 * Return a string representation of the given assembler, for use in error messages
 */
function describeStage(assembly: Stage | undefined): string {
  if (!assembly) { return 'an unrooted construct tree'; }
  if (!assembly.parentStage) { return 'the App'; }
  return `Stage '${assembly.node.path}'`;
}

/**
 * Generates a unique id for a `Reference`
 * @param stack - A stack used to resolve tokens
 * @param ref - The reference
 * @param prefix - Optional prefix for the id
 * @returns A unique id
 */
function generateUniqueId(stack: Stack, ref: Reference, prefix = '') {
  // we call "resolve()" to ensure that tokens do not creep in (for example, if the reference display name includes tokens)
  return stack.resolve(`${prefix}${Names.nodeUniqueId(ref.target.node)}${ref.displayName}`);
}

/**
 * Adds a CloudFormation output to a nested stack and returns an "Fn::GetAtt"
 * intrinsic that can be used to reference this output in the parent stack.
 */
function createNestedStackOutput(producer: Stack, reference: Reference): ReferenceExpression {
  const outputId = generateUniqueId(producer, reference);
  let output = producer.node.tryFindChild(outputId) as CfnOutput;
  if (!output) {
    output = new CfnOutput(producer, outputId, { value: produceExportableString(reference) });
  }

  if (!producer.nestedStackResource) {
    throw new AssumptionError(lit`AssertionFailed`, 'assertion failed');
  }

  return {
    type: 'element-ref',
    value: producer.nestedStackResource.getAtt(`Outputs.${output.logicalId}`) as CfnReference,
  };
}

/**
 * Turn an `Reference` into an exportable string intrinsic.
 *
 * If it's a list, join it using the appropriate delimiter.
 */
export function produceExportableString(x: Reference): string {
  return x.typeHint === ResolutionTypeHint.STRING_LIST
    ? Fn.join(STRING_LIST_REFERENCE_DELIMITER, Token.asList(x))
    : Token.asString(x);
}

/**
 * Adds a CloudFormation parameter to a nested stack and assigns it with the
 * value of the reference.
 */
function createNestedStackParameter(nested: NestedStack, value: string, reference: Reference): ReferenceExpression {
  const paramId = generateUniqueId(nested, reference, 'reference-to-');
  let param = nested.node.tryFindChild(paramId) as CfnParameter;
  if (!param) {
    param = new CfnParameter(nested, paramId, { type: 'String' });
    nested.setParameter(param.logicalId, value);
  }

  return {
    type: 'element-ref',
    value: param.value as CfnReference,
  };
}

/**
 * Adds a CloudFormation parameter to a stack whose template is deployed by a resource of another
 * stack and passes the value through that resource.
 */
export function createDeployedTemplateParameter(stack: Stack, value: string, reference: Reference): ReferenceExpression {
  const paramId = generateUniqueId(stack, reference, 'reference-to-');
  let param = stack.node.tryFindChild(paramId) as CfnParameter;
  if (!param) {
    param = new CfnParameter(stack, paramId, { type: 'String' });
    stack._setTemplateParameter(param.logicalId, value);
  }

  return {
    type: 'element-ref',
    value: param.value as CfnReference,
  };
}

const WEAK_REFS_WARNING_EMITTED = new AssociatedData<boolean>('@aws-cdk/core.WeakRefsWarningEmitted');

/**
 * Emit a once-per-app warning nudging users toward turning on the weak references feature flag.
 *
 * We check the state of the flag on the App root, but warnings on App are never shown to users
 * so we attach the warning to the first Stack that we see.
 */
function emitRefStrengthHint(consumer: IConstruct) {
  const appRoot = consumer.node.root;
  if (!WEAK_REFS_WARNING_EMITTED.get(appRoot)) {
    WEAK_REFS_WARNING_EMITTED.set(appRoot, true);
    switch (consumerStrength(appRoot)) {
      case undefined:
        Annotations.of(consumer).addWarningV2(
          '@aws-cdk/core:crossStackReferencesDefaultStrong',
          `No cross-stack-reference strength configured, defaulting to "strong". We recommend you set feature flag "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" to "both", then deploy everywhere, then set it to "weak". Alternatively, set it to "strong" explicitly to lock in the current producer-protecting behavior. ` +
          '(See: https://github.com/aws/aws-cdk/blob/main/packages/aws-cdk-lib/README.md#reference-strength)',
        );
        break;
      case ReferenceStrength.BOTH:
        Annotations.of(consumer).addWarningV2(
          '@aws-cdk/core:crossStackReferencesBothTransitional',
          `Feature flag "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" currently set to "both". This is a transitory state. After you have finished deploying this application everywhere, set it to "weak". ` +
          '(See: https://github.com/aws/aws-cdk/blob/main/packages/aws-cdk-lib/README.md#reference-strength)',
        );
        break;
    }
  }
}

function createCrossAccountExpression(producerStack: Stack, consumerStack: Stack, ref: Reference, strength: ReferenceStrength): ReferenceExpression {
  const { account: producerAccount, region: producerRegion } = stackEnv(producerStack);
  const { region: consumerRegion } = stackEnv(consumerStack);

  if (strength === ReferenceStrength.STRONG) {
    Annotations.of(consumerStack).addWarningV2(
      '@aws-cdk/core:crossAccountRefsAreAlwaysWeak',
      'Strong references requested, but cross-account references can only be weak. ' +
      `Acknowledge this warning or set "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" to "weak" to remove this message.`,
    );
    // Fall through to weak behavior since strong is not possible for cross-account
  }

  if (consumerStack.synthesizer.cloudFormationExecutionRole == null) {
    throw new UnscopedValidationError(lit`NoCfnExecutionRoleForCrossAccountRefs`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(ref)} in stack "${producerStack.node.path}". ` +
      'Could not find a CloudFormation execution role for the consumer stack. Use a stack synthesizer that provides a ' +
      'CloudFormation execution role, such as DefaultStackSynthesizer (that uses the role from the bootstrap stack), ' +
      'or one that you can customize, such as BootstraplessSynthesizer.',
    );
  }

  if (producerRegion === cxapi.UNKNOWN_REGION || consumerRegion === cxapi.UNKNOWN_REGION) {
    throw new UnscopedValidationError(lit`CrossRegionReferencesRequireExplicitRegion`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(ref)} in stack "${producerStack.node.path}". ` +
      'Cross stack/region references are only supported for stacks with an explicit region defined. ');
  }

  return {
    type: 'global-expression',
    value: createGetStackOutput(producerStack, produceExportableString(ref), ref, {
      consumerRoleArn: consumerStack.synthesizer.cloudFormationExecutionRole,
      producerAccount,
    }),
  };
}

function createCrossRegionExpression(producerStack: Stack, consumerStack: Stack, ref: Reference, strength: ReferenceStrength): ReferenceExpression {
  const { region: producerRegion } = stackEnv(producerStack);
  const { region: consumerRegion } = stackEnv(consumerStack);

  if (producerRegion === cxapi.UNKNOWN_REGION || consumerRegion === cxapi.UNKNOWN_REGION) {
    throw new UnscopedValidationError(lit`CrossRegionReferencesRequireExplicitRegion`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(ref)} in stack "${producerStack.node.path}". ` +
      'Cross stack/region references are only supported for stacks with an explicit region defined. ');
  }

  const weak = (): ReferenceExpression => ({
    type: 'global-expression',
    value: createGetStackOutput(producerStack, produceExportableString(ref), ref),
  });

  switch (strength) {
    case ReferenceStrength.STRONG:
      return createCustomResourceImport(createCustomResourceExport(ref, producerStack, consumerStack), consumerStack);
    case ReferenceStrength.BOTH:
      // Keep the SSM parameter alive for consumers still reading it, but read the weak value here
      createCustomResourceExport(ref, producerStack, consumerStack);
      return weak();
    case ReferenceStrength.WEAK:
      return weak();
  }
}

/**
 * Create an expression to read `ref` from `producerStack` in another stack in the same environment
 */
export function createSameEnvironmentExpression(producerStack: Stack, ref: Reference, strength: ReferenceStrength): ReferenceExpression {
  return {
    type: 'global-expression',
    value: weakOrStrong(strength, {
      strong: () => ref.typeHint === ResolutionTypeHint.STRING_LIST
        ? producerStack._createStackExport(produceExportableString(ref), ref)
        : producerStack._createStackExport(ref, ref),
      weak: () => createGetStackOutput(producerStack, produceExportableString(ref), ref),
    }),
  };
}

/**
 * Return the scope-configured CONSUMING reference strength for this construct
 */
export function consumerStrength(scope: IConstruct): ReferenceStrength | undefined {
  const value = scope.node.tryGetContext(cxapi.DEFAULT_CROSS_STACK_REFERENCES);
  if (value === undefined || value === null) {
    return undefined;
  }
  if (Object.values(ReferenceStrength).includes(value)) {
    return value;
  }
  throw new UnscopedValidationError(
    lit`InvalidReferenceStrength`,
    `Invalid value for ${cxapi.DEFAULT_CROSS_STACK_REFERENCES}: "${value}". Must be "strong", "weak", or "both".`,
  );
}

/**
 * Return the deployment environment of the given stack
 *
 * Normalizes account and region to specific "UNKNOWN" values.
 */
function stackEnv(stack: Stack) {
  const account = !Token.isUnresolved(stack.account) ? stack.account : cxapi.UNKNOWN_ACCOUNT;
  const region = !Token.isUnresolved(stack.region) ? stack.region : cxapi.UNKNOWN_REGION;
  return { account, region };
}

/**
 * Return a human readable version of this reference
 */
export function renderReference(ref: Reference) {
  return `{${ref.target.node.path}[${ref.displayName}]}`;
}

/**
 * Writes the value to an SSM parameter in the importing stack's region using an ExportWriter in the exporting stack
 *
 * Returns the name of the SSM parameter.
 */
function createCustomResourceExport(reference: Reference, exportingStack: Stack, importStack: Stack): string {
  const { exportWriter, exportName } = getOrCreateExportWriter(reference, exportingStack, importStack);

  return exportWriter._createSsmParameter(exportName, produceExportableString(reference), importStack);
}

/**
 * Reads the SSM parameter with the given name using an ExportReader in the importing stack
 */
function createCustomResourceImport(parameterName: string, importStack: Stack): ReferenceExpression {
  const readerConstructName = makeUniqueId(['ExportsReader']);
  const exportReader = ExportReader.getOrCreate(importStack, readerConstructName);

  return {
    type: 'element-ref',
    value: exportReader.importValue(parameterName, new CfnDynamicReference(CfnDynamicReferenceService.SSM, parameterName)),
  };
}

function getOrCreateExportWriter(
  reference: Reference, exportingStack: Stack, importStack: Stack,
): { exportWriter: ExportWriter; exportName: string } {
  const writerConstructName = makeUniqueId(['ExportsWriter', importStack.region]);
  const exportWriter = ExportWriter.getOrCreate(exportingStack, writerConstructName, {
    region: importStack.region,
  });

  const id = JSON.stringify(exportingStack.resolve(reference));
  const exportName = generateSsmParameterName(importStack, reference, id);
  if (Token.isUnresolved(exportName)) {
    throw new UnscopedValidationError(lit`UnresolvedTokenInExportName`, `unresolved token in generated export name: ${JSON.stringify(exportingStack.resolve(exportName))}`);
  }

  return { exportWriter, exportName };
}

/**
 * Generate a unique physical name for the export
 */
function generateSsmParameterName(importStack: Stack, reference: Reference, id: string): string {
  const referenceStack = templateStackOf(reference.target);

  const components = [
    referenceStack.stackName ?? '',
    referenceStack.region,
    id,
  ];
  const prefix = `${importStack.stackName}/`;
  const localPart = makeUniqueId(components);
  // max name length for a system manager parameter is 1011 characters
  // including the arn, i.e.
  // arn:aws:ssm:us-east-2:111122223333:parameter/cdk/exports/${stackName}/${name}
  const maxLength = 900;
  return prefix + localPart.slice(Math.max(0, localPart.length - maxLength + prefix.length));
}

function assertElementReference(x: ReferenceExpression): asserts x is Extract<ReferenceExpression, { type: 'element-ref' }> {
  if (x.type !== 'element-ref') {
    throw new AssumptionError(lit`NotElementRef`, `Expecting to only see Element Reference here: ${x.type}`);
  }
}

/**
 * Assert that the given expression is a stack-scoped value, which is what top-level stack consumers receive
 */
export function assertStackScoped(x: ReferenceExpression): Extract<ReferenceExpression, { type: 'stack-scoped' }> {
  if (x.type !== 'stack-scoped') {
    throw new AssumptionError(lit`NotStackScoped`, `Expecting to only see a stack-scoped value here: ${x.type}`);
  }
  return x;
}

/**
 * Dispatch to weak or strong handlers based on the reference strength
 */
function weakOrStrong<A>(x: ReferenceStrength, handlers: { weak(): A; strong(): A }): A {
  switch (x) {
    case ReferenceStrength.WEAK:
      return handlers.weak();
    case ReferenceStrength.STRONG:
      return handlers.strong();
    case ReferenceStrength.BOTH:
      handlers.strong();
      return handlers.weak();
  }
}
