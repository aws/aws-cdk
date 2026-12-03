import type { IConstruct } from 'constructs';
import * as cxapi from '../../../cx-api';
import { AssumptionError, UnscopedValidationError } from '../errors';
import type { Stage } from '../stage';
import type { DeploymentUnit } from './construct-references';
import { stackOf, stageOf, topLevelStackOf } from './core-construct-finders';
import { lit } from './literal-string';
import { Annotations } from '../annotations';
import { Fn } from '../cfn-fn';
import { CfnOutput } from '../cfn-output';
import type { CfnResource } from '../cfn-resource';
import { ReferenceStrength } from '../cross-stack-reference-strength';
import { ExportReader } from '../custom-resource-provider/cross-region-export-providers/export-reader-provider';
import { Names } from '../names';
import type { NestedStack } from '../nested-stack';
import type { Reference } from '../reference';
import type { Stack } from '../stack';
import { Token } from '../token';
import { ResolutionTypeHint } from '../type-hints';
import type { CfnReference, ReferenceTarget } from './cfn-reference';
import { STRING_LIST_REFERENCE_DELIMITER } from './refs';
import { CfnParameter } from '../cfn-parameter';
import type { IResolvable } from '../resolvable';
import { createGetStackOutput } from './get-stack-output';
import { makeUniqueId } from './uniqueid';
import { ExportWriter } from '../custom-resource-provider/cross-region-export-providers/export-writer-provider';

export interface IConstructReferenceHandler {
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
   * This is the resource that represents the entire deployment unit. Will never be called on non-template producers.
   */
  templateProducerProxyResource(self: IConstruct): CfnResource;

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

export interface DependencyPair {
  readonly source: DeploymentUnit;
  readonly target: DeploymentUnit;
}

export interface ReferenceValue extends DependencyPair {
  readonly crossStackStrength: ReferenceStrength;
  readonly expression: ReferenceExpression;

  readonly originalRef: Reference;

  /** Effectively `target.construct` but with a more strict type */
  readonly refTarget: ReferenceTarget;
}

export type ReferenceExpression =
  | { type: 'global-expression'; value: any }
  | { type: 'element-ref'; value: any }
  | { type: 'custom-ssm'; value: any; /** Only necessary to keep templates unchanged from old code */ exportName: string }
  ;

class AssociatedData<A> {
  constructor(private readonly sym: symbol) {}

  public get(x: object): A | undefined {
    return (x as any)[this.sym];
  }

  public set(x: object, value: A) {
    Object.defineProperty(x, this.sym, { value });
  }
}

export const CONSTRUCT_REFERENCE_HANDLER = new AssociatedData<IConstructReferenceHandler>(Symbol.for('@aws-cdk/core.ConstructReferenceHandler'));

/**
 * Default implementations for construct reference handlers
 *
 * For built-in types, these are locked in stone. For service-specific template producers, they can
 * be overridden by a setting a `CONSTRUCT_REFERENCE_HANDLER` on the construct object.
 */
export const DEFAULT_REFERENCE_HANDLERS = {
  stage: subT({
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
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
    exposeInnerValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
    consumeOuterValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return this.nope(value);
    },
  }),

  stack: {
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always expose a dependency.
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always consume a dependency.
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
    exposeInnerValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      const { account: producerAccount, region: producerRegion } = constructEnv(self);
      const { account: consumerAccount, region: consumerRegion, topLevelStack: consumerStack } = constructEnv(value.source.construct);

      let expression;
      if (producerAccount !== consumerAccount) {
        expression = createCrossAccountExpression(consumerStack, value, value.originalRef);
      } else if (producerRegion !== consumerRegion) {
        expression = createCrossRegionExpression(consumerStack, value, value.originalRef);
      } else {
        expression = createSameEnvironmentExpression(self as Stack, value);
      }

      return {
        ...value,
        expression,
      };
    },
    consumeOuterValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
      emitRefStrengthHint(self);

      // No translation necessary, but we do take a dependency on the producing stack
      const { topLevelStack: producerStack } = constructEnv(value.refTarget);

      (self as Stack).addStackDependency(producerStack,
        `${value.source.construct.node.path} -> ${value.target.construct.node.path}.${value.originalRef.displayName}`);

      switch (value.expression.type) {
        case 'global-expression':
          // Nothing to do for global expressions
          break;
        case 'custom-ssm':
          value = {
            ...value,
            expression: createCustomResourceImport(value.expression, self as Stack),
          };
          break;
        case 'element-ref':
          throw new AssumptionError(lit`InvalidCrossStackValue`, `consumeOuterValue: stacks expecting values with global visibility, but got ${value.expression.type}`);
      }

      return value;
    },
  },

  construct: {
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A construct never contains anything
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A construct never contains anything
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
    exposeInnerValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return value;
    },
    consumeOuterValue(_self: IConstruct, value: ReferenceValue): ReferenceValue {
      return value;
    },
  },

  nestedStack: subT({
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always expose a dependency.
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always consume a dependency.
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      return (self as NestedStack).nestedStackResource;
    },
    exposeInnerValue(self: IConstruct, value: ReferenceValue): ReferenceValue {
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

      return {
        ...value,
        expression: createNestedStackParameter(self as NestedStack, value.expression.value, value.expression.value),
      };
    },
  }),

  defaultTemplateProducer: subT({
    assertInnerTargetCanExposeDependency(_self: IConstruct, pair: DependencyPair): void {
      this.nope(pair);
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, pair: DependencyPair): void {
      // Default implementation does not allow exposing inner dependency targets; can be overridden by specific handlers if needed.
      this.nope(pair);
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`TemplateProducerNotImplemented`, `templateProducerProxyResource: template producer ${self.constructor.name} should have called CONSTRUCT_REFERENCE_HANDLER.set(this, ...)`);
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
 * @param stack A stack used to resolve tokens
 * @param ref The reference
 * @param prefix Optional prefix for the id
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
    if (reference.typeHint === ResolutionTypeHint.STRING_LIST) {
      output = new CfnOutput(producer, outputId, { value: Fn.join(STRING_LIST_REFERENCE_DELIMITER, Token.asList(reference)) });
    } else {
      output = new CfnOutput(producer, outputId, { value: Token.asString(reference) });
    }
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
 * Adds a CloudFormation parameter to a nested stack and assigns it with the
 * value of the reference.
 */
function createNestedStackParameter(nested: NestedStack, reference: Reference, value: IResolvable): ReferenceExpression {
  const paramId = generateUniqueId(nested, reference, 'reference-to-');
  let param = nested.node.tryFindChild(paramId) as CfnParameter;
  if (!param) {
    param = new CfnParameter(nested, paramId, { type: 'String' });
    nested.setParameter(param.logicalId, Token.asString(value));
  }

  return {
    type: 'element-ref',
    value: param.value as CfnReference,
  };
}

const WEAK_REFS_WARNING_EMITTED = Symbol.for('@aws-cdk/core.WeakRefsWarningEmitted');

function emitRefStrengthHint(consumer: IConstruct) {
  // Emit a once-per-app warning nudging users toward weak references
  const appRoot = consumer.node.root;
  if (!(appRoot as any)[WEAK_REFS_WARNING_EMITTED]) {
    const contextStrength = consumerStrength(consumer);
    if (contextStrength === undefined) {
      (appRoot as any)[WEAK_REFS_WARNING_EMITTED] = true;
      Annotations.of(consumer).addWarningV2(
        '@aws-cdk/core:crossStackReferencesDefaultStrong',
        `No cross-stack-reference strength configured, defaulting to "strong". We recommend you set feature flag "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" to "both", then deploy everywhere, then set it to "weak". Alternatively, set it to "strong" explicitly to lock in the current producer-protecting behavior. ` +
        '(See: https://github.com/aws/aws-cdk/blob/main/packages/aws-cdk-lib/README.md#reference-strength)',
      );
    } else if (contextStrength === 'both') {
      (appRoot as any)[WEAK_REFS_WARNING_EMITTED] = true;
      Annotations.of(consumer).addWarningV2(
        '@aws-cdk/core:crossStackReferencesBothTransitional',
        `Feature flag "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" currently set to "both". This is a transitory state. After you have finished deploying this application everywhere, set it to "weak". ` +
        '(See: https://github.com/aws/aws-cdk/blob/main/packages/aws-cdk-lib/README.md#reference-strength)',
      );
    }
  }
}

function createCrossAccountExpression(consumerStack: Stack, v: ReferenceValue, originalRef: Reference): ReferenceExpression {
  const { account: producerAccount, region: producerRegion, topLevelStack: producerStack } = constructEnv(v.refTarget);
  const { region: consumerRegion } = constructEnv(consumerStack);

  if (v.crossStackStrength === 'strong') {
    Annotations.of(consumerStack).addWarningV2(
      '@aws-cdk/core:crossAccountRefsAreAlwaysWeak',
      'Strong references requested, but cross-account references can only be weak. ' +
      `Acknowledge this warning or set "${cxapi.DEFAULT_CROSS_STACK_REFERENCES}" to "weak" to remove this message.`,
    );
    // Fall through to weak behavior since strong is not possible for cross-account
  }

  // "weak" or "both" fallback — use Fn::GetStackOutput with cross-account role
  if (consumerStack.synthesizer.cloudFormationExecutionRole == null) {
    throw new UnscopedValidationError(lit`NoCfnExecutionRoleForCrossAccountRefs`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(originalRef)} in stack "${producerStack.node.path}". ` +
      'Could not find a CloudFormation execution role for the consumer stack. Use a stack synthesizer that provides a ' +
      'CloudFormation execution role, such as DefaultStackSynthesizer (that uses the role from the bootstrap stack), ' +
      'or one that you can customize, such as BootstraplessSynthesizer.',
    );
  }

  if (producerRegion === cxapi.UNKNOWN_REGION || consumerRegion === cxapi.UNKNOWN_REGION) {
    throw new UnscopedValidationError(lit`CrossRegionReferencesRequireExplicitRegion`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(originalRef)} in stack "${producerStack.node.path}". ` +
      'Cross stack/region references are only supported for stacks with an explicit region defined. ');
  }

  const producerStackArn = producerStack.formatArn({
    service: 'cloudformation',
    resource: 'stack',
    resourceName: `${producerStack.stackName}/*`,
    region: producerRegion,
    account: producerAccount,
  });

  return {
    type: 'global-expression',
    value: createGetStackOutput(v.expression.value, {
      consumerRoleArn: consumerStack.synthesizer.cloudFormationExecutionRole,
      producerAccount,
      producerRegion,
      producerStackArn,
    }),
  };
}

function createCrossRegionExpression(consumerStack: Stack, v: ReferenceValue, originalRef: Reference): ReferenceExpression {
  const { account: producerAccount, region: producerRegion, topLevelStack: producerStack } = constructEnv(v.refTarget);
  const { region: consumerRegion } = constructEnv(consumerStack);

  if (producerRegion === cxapi.UNKNOWN_REGION || consumerRegion === cxapi.UNKNOWN_REGION) {
    throw new UnscopedValidationError(lit`CrossRegionReferencesRequireExplicitRegion`,
      `Stack "${consumerStack.node.path}" cannot reference ${renderReference(originalRef)} in stack "${producerStack.node.path}". ` +
      'Cross stack/region references are only supported for stacks with an explicit region defined. ');
  }

  if (v.crossStackStrength === 'strong' || v.crossStackStrength === 'both') {
    const exportExpression = createCustomResourceExport(v.expression.value, consumerStack);

    if (v.crossStackStrength === 'strong') {
      return exportExpression;
    }
  }

  const producerStackArn = producerStack.formatArn({
    service: 'cloudformation',
    resource: 'stack',
    resourceName: `${producerStack.stackName}/*`,
    region: producerRegion,
    account: producerAccount,
  });

  return {
    type: 'global-expression',
    value: createGetStackOutput(v.expression.value, {
      producerStackArn,
    }),
  };
}

function createSameEnvironmentExpression(producerStack: Stack, v: ReferenceValue): ReferenceExpression {
  if (v.crossStackStrength === 'strong' || v.crossStackStrength === 'both') {
    const importValue = v.expression.value.typeHint === ResolutionTypeHint.STRING_LIST
      ? producerStack._exportStringListValueAsString(v.expression.value)
      : producerStack.exportValue(v.expression.value);
    if (v.crossStackStrength === 'strong') {
      return { type: 'global-expression', value: importValue };
    }
  }

  return { type: 'global-expression', value: createGetStackOutput(v.expression.value, {}) };
}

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

export function constructEnv(construct: IConstruct) {
  const templateStack = stackOf(construct);
  const topLevelStack = topLevelStackOf(construct);
  const account = !Token.isUnresolved(topLevelStack.account) ? topLevelStack.account : cxapi.UNKNOWN_ACCOUNT;
  const region = !Token.isUnresolved(topLevelStack.region) ? topLevelStack.region : cxapi.UNKNOWN_REGION;
  return { templateStack, topLevelStack, account, region };
}

/**
 * Return a human readable version of this reference
 */
function renderReference(ref: Reference) {
  return `{${ref.target.node.path}[${ref.displayName}]}`;
}

/**
 * Imports a value from another stack in a different region using ExportWriter/ExportReader.
 */
function createCustomResourceExport(reference: Reference, importStack: Stack): ReferenceExpression {
  const { exportWriter, exportName } = getOrCreateExportWriter(reference, importStack);

  return {
    type: 'custom-ssm',
    value: exportWriter.exportValue(exportName, reference, importStack),
    exportName,
  };
}

/**
 * Add the export to the export reader which is created in the importing stack
 */
function createCustomResourceImport(ref: Extract<ReferenceExpression, { type: 'custom-ssm' }>, importStack: Stack): ReferenceExpression {
  const readerConstructName = makeUniqueId(['ExportsReader']);
  const exportReader = ExportReader.getOrCreate(importStack.nestedStackParent ?? importStack, readerConstructName);
  return {
    type: 'element-ref',
    value: exportReader.importValue(ref.exportName, ref.value),
  };
}

function getOrCreateExportWriter(reference: Reference, importStack: Stack): { exportWriter: ExportWriter; exportName: string } {
  const referenceStack = topLevelStackOf(reference.target);
  const exportingStack = referenceStack.nestedStackParent ?? referenceStack;

  const id = JSON.stringify(exportingStack.resolve(reference));
  const exportName = generateExportName(importStack, reference, id);
  if (Token.isUnresolved(exportName)) {
    throw new UnscopedValidationError(lit`UnresolvedTokenInExportName`, `unresolved token in generated export name: ${JSON.stringify(exportingStack.resolve(exportName))}`);
  }

  const writerConstructName = makeUniqueId(['ExportsWriter', importStack.region]);
  const exportWriter = ExportWriter.getOrCreate(exportingStack, writerConstructName, {
    region: importStack.region,
  });

  return { exportWriter, exportName };
}

/**
 * Generate a unique physical name for the export
 */
function generateExportName(importStack: Stack, reference: Reference, id: string): string {
  const referenceStack = stackOf(reference.target);

  const components = [
    referenceStack.stackName ?? '',
    referenceStack.region,
    id,
  ];
  const prefix = `${importStack.nestedStackParent?.stackName ?? importStack.stackName}/`;
  const localPart = makeUniqueId(components);
  // max name length for a system manager parameter is 1011 characters
  // including the arn, i.e.
  // arn:aws:ssm:us-east-2:111122223333:parameter/cdk/exports/${stackName}/${name}
  const maxLength = 900;
  return prefix + localPart.slice(Math.max(0, localPart.length - maxLength + prefix.length));
}
