import type { IConstruct } from 'constructs';
import { AssumptionError, UnscopedValidationError } from '../errors';
import type { Stage } from '../stage';
import type { DeploymentUnit } from './construct-references';
import { stageOf } from './core-construct-finders';
import { lit } from './literal-string';
import type { CfnResource } from '../cfn-resource';
import type { NestedStack } from '../nested-stack';

export interface IConstructReferenceHandler {
  /**
   * Called on parent deployment units if something outside the deployment takes a dependency on a deployment unit inside it.
   *
   * Ultimately the dependency will be reified on the sibling deployment units at the top level of the deployment unit hierarchy,
   * but this allows deployment units on the path to have a veto.
   */
  assertCanExposeInnerDependencyTarget(self: IConstruct, pair: SourceTargetPair): void;

  /**
   * Called on parent deployment units if something outside the deployment takes a dependency on a deployment unit inside it.
   *
   * Ultimately the dependency will be reified on the sibling deployment units at the top level of the deployment unit hierarchy,
   * but this allows deployment units on the path to have a veto.
   */
  assertCanConsumeInnerDependencySource(self: IConstruct, pair: SourceTargetPair): void;

  /**
   * For template producers, this returns the resource that should be used to establish the dependency.
   *
   * This is the resource that represents the entire deployment unit. Will never be called on non-template producers.
   */
  templateProducerProxyResource(self: IConstruct): CfnResource;
}

export interface SourceTargetPair {
  readonly source: DeploymentUnit;
  readonly target: DeploymentUnit;
}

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
    assertCanExposeInnerDependencyTarget(_self: IConstruct, pair: SourceTargetPair): void {
      this.nope(pair);
    },
    assertCanConsumeInnerDependencySource(_self: IConstruct, pair: SourceTargetPair): void {
      this.nope(pair);
    },
    nope(pair: SourceTargetPair): void {
      // Stages cannot have dependencies between them, but that isn't really
      // fundamental. That's more because there is currently no way in the construct
      // framework to express such a dependency. It *can* be expressed in the underlying
      // Cloud Assembly manifest, so there could be a way, but the core library currently
      // does not expose it.
      const sourceStage = stageOf(pair.source.construct);
      const targetStage = stageOf(pair.target.construct);

      throw new UnscopedValidationError(lit`NoCrossStageDependency`, `You cannot have a dependency from '${pair.source.construct.node.path}' (in ${describeStage(sourceStage)}) to '${pair.target.construct.node.path}' (in ${describeStage(targetStage)}): dependency cannot cross stage boundaries`);
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
  }),

  stack: {
    assertCanExposeInnerDependencyTarget(_self: IConstruct, _pair: SourceTargetPair): void {
      // A stack can always expose a dependency.
    },
    assertCanConsumeInnerDependencySource(_self: IConstruct, _pair: SourceTargetPair): void {
      // A stack can always consume a dependency.
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
  },

  construct: {
    assertCanExposeInnerDependencyTarget(_self: IConstruct, _pair: SourceTargetPair): void {
      // A construct never contains anything
    },
    assertCanConsumeInnerDependencySource(_self: IConstruct, _pair: SourceTargetPair): void {
      // A construct never contains anything
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`NoTemplateProducer`, `templateProducerProxyResource: called on a non-template producer: ${self.constructor.name}`);
    },
  },

  nestedStack: {
    assertCanExposeInnerDependencyTarget(_self: IConstruct, _pair: SourceTargetPair): void {
      // A stack can always expose a dependency.
    },
    assertCanConsumeInnerDependencySource(_self: IConstruct, _pair: SourceTargetPair): void {
      // A stack can always consume a dependency.
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      return (self as NestedStack).nestedStackResource;
    },
  },

  defaultTemplateProducer: {
    assertCanExposeInnerDependencyTarget(_self: IConstruct, pair: SourceTargetPair): void {
      // Default implementation does not allow exposing inner dependency targets; can be overridden by specific handlers if needed.
      throw new UnscopedValidationError(lit`DependencyNotAllowed`, `You cannot have a dependency from '${pair.source.construct.node.path}'  to '${pair.target.construct.node.path}': dependency cannot cross template boundaries`);
    },
    assertCanConsumeInnerDependencySource(_self: IConstruct, pair: SourceTargetPair): void {
      // Default implementation does not allow exposing inner dependency targets; can be overridden by specific handlers if needed.
      throw new UnscopedValidationError(lit`DependencyNotAllowed`, `You cannot have a dependency from '${pair.source.construct.node.path}'  to '${pair.target.construct.node.path}': dependency cannot cross template boundaries`);
    },
    templateProducerProxyResource(self: IConstruct): CfnResource {
      throw new AssumptionError(lit`TemplateProducerNotImplemented`, `templateProducerProxyResource: template producer ${self.constructor.name} should have called CONSTRUCT_REFERENCE_HANDLER.set(this, ...)`);
    },
  },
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
