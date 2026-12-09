import type { IConstruct } from 'constructs';
import { AssumptionError, UnscopedValidationError } from '../errors';
import type { Stage } from '../stage';
import type { DeploymentUnit } from './construct-references';
import { stageOf } from './core-construct-finders';
import { lit } from './literal-string';
import type { CfnResource } from '../cfn-resource';
import type { NestedStack } from '../nested-stack';
import { AssociatedData } from './associated-data';

/**
 * Interface for the class that handles how dependencies are exposed and consumed across the boundary of a specific deployment unit.
 */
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
}

/**
 * A representation of a pair of deployment units involved in a dependency
 */
export interface DependencyPair {
  /**
   * Origin of the dependency.
   */
  readonly source: DeploymentUnit;

  /**
   * Destination of the dependency.
   */
  readonly target: DeploymentUnit;
}

export const CONSTRUCT_REFERENCE_HANDLER = new AssociatedData<IConstructReferenceHandler>('@aws-cdk/core.ConstructReferenceHandler');

/**
 * Default implementations for construct reference handlers
 *
 * For built-in types, these are set in stone. For service-specific template producers, they can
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
  },

  nestedStack: subT({
    assertInnerTargetCanExposeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always expose a dependency.
    },
    assertInnerSourceCanConsumeDependency(_self: IConstruct, _pair: DependencyPair): void {
      // A stack can always consume a dependency.
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      return (self as NestedStack).nestedStackResource!;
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
