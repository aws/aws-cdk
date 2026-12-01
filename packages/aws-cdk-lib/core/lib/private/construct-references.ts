import type { IConstruct } from 'constructs';
import { NESTED_STACK_TYPE, SERVICE_SPECIFIC_TEMPLATE_PRODUCER, STACK_TYPE, STAGE_TYPE } from './core-construct-finders';
import { AssumptionError, UnscopedValidationError } from '../errors';
import type { Stack } from '../stack';
import type { Stage } from '../stage';
import { CONSTRUCT_REFERENCE_HANDLER, DEFAULT_REFERENCE_HANDLERS, type SourceTargetPair, type IConstructReferenceHandler } from './construct-reference-handlers';
import { lit } from './literal-string';

/**
 * A DeploymentUnit describes a logical unit of deployment within the construct tree.
 *
 * All constructs under a deployment unit are deployed together as part of that
 * unit. Sibling units can have dependencies between them which enforces an
 * order, or they can be independent which does not enforce an order. There are
 * no dependencies that interleave inside deployment unit boundaries.
 *
 * As an example: there is no fine-grained interleaving between resources inside
 * different stacks A and B. Either the whole stack A goes before B, B goes before
 * A, or there is absolutely no relationship between A and B in which case the order
 * doesn't matter (and it could even go in parallel).
 */
export type DeploymentUnit =
  | { type: 'stage'; construct: Stage; references: IConstructReferenceHandler }
  | { type: 'stack'; construct: Stack; references: IConstructReferenceHandler }
  | { type: 'template-producer'; templateProducerType: TemplateProducerType; /* provisioningConstruct: IConstruct; */ construct: Stack; references: IConstructReferenceHandler }
  | { type: 'construct'; construct: IConstruct; references: IConstructReferenceHandler }
  ;

/**
 * A DeploymentUnitPath represents a sequence of DeploymentUnits, describing the path from the root to a specific deployment unit.
 *
 * By virtue of `App` (the root construct) being a `Stage` itself we can guarantee that every construct
 * is in at least one `Stage`. The valid paths are described by:
 *
 * ```
 * (stage)+ [ (stack) (template-producer)* ]? (construct)?
 * ```
 *
 * In order for most operations to be useful, `construct` usually needs to be part of a `Stack` and be a
 * `Resource`, but for generality we don't require this in the grammar. Dependency and value operations
 * may just no-op for other types of constructs.
 */
export type DeploymentUnitPath = DeploymentUnit[];

export type TemplateProducerType = 'nested-stack' | 'other-producer';

/**
 * Find the deployment unit path for a given construct
 *
 * The semantics are slightly non-obvious, which follow from the containment
 * relationships that the CloudFormation-based construct tree encodes.
 *
 * - A Stage contains Stacks
 * - A Stack contains resources or NestedStacks (but not other Stacks!)
 * - NestedStacks contain resources or NestedStacks (but not other Stacks!)
 *
 * The reason is that a non-Nested Stack at any level just encodes a top-level
 * Stack, only contained by its enclosing Stage.
 *
 * Dependency paths that cross Stage boundaries are not allowed, so we could have stopped
 * collecting after the first Stage, but for simplicity we collect all Stages up to the root.
 *
 * These are all the dependency containers on the path to the given construct,
 * ending in the construct itself.
 */
function deploymentUnitPath(start: IConstruct): DeploymentUnitPath {
  const ret: DeploymentUnitPath = [];

  let construct: IConstruct | undefined = start;
  while (construct) {
    let candidate: DeploymentUnit | undefined;
    if (STAGE_TYPE.isMarked(construct)) {
      candidate = { type: 'stage', construct: construct, references: DEFAULT_REFERENCE_HANDLERS.stage };
    } else if (STACK_TYPE.isMarked(construct)) {
      if (construct._isTopLevelStack) {
        candidate = { type: 'stack', construct: construct, references: DEFAULT_REFERENCE_HANDLERS.stack };
      } else {
        candidate = recognizeTemplateProducer(construct);
      }
    } else {
      candidate = { type: 'construct', construct, references: DEFAULT_REFERENCE_HANDLERS.construct };
    }

    if (candidate && (ret.length === 0 || fitsInPath(ret[ret.length - 1], candidate))) {
      ret.push(candidate);
    }

    construct = construct.node.scope;
  }

  return ret.reverse();

  /**
   * Whether a child deployment unit escapes its container.
   *
   * Effectively, this checks if the deployment unit we're currently seeing matches the
   * grammar defined above, documented on the `DeploymentUnitPath` type.
   *
   * We go through the path back-to-front.
   */
  function fitsInPath(currentUnit: DeploymentUnit, candidate: DeploymentUnit): boolean {
    switch (candidate.type) {
      case 'stage':
        // Stages are always added
        return true;
      case 'stack':
        // Only the first encountered Stack is meaningful (so stop adding stacks once we get to Stacks/Stages)
        return currentUnit.type !== 'stack' && currentUnit.type !== 'stage';
      case 'template-producer':
        // Template Producers contain only other template producers or constructs (resources, effectively)
        return currentUnit.type == 'template-producer' || currentUnit.type == 'construct';
      case 'construct':
        // Constructs are never added (the first one is added unconditionally elsewhere)
        return false;
    }
  }

  /**
   * Return the appropriate "template producer" deployment unit for the given stack.
   *
   * Not quite sure yet if we're going to go fine-grained or not. This now uses a middle-of-the-road strategy.
   */
  function recognizeTemplateProducer(x: Stack): Extract<DeploymentUnit, { type: 'template-producer' }> {
    if (NESTED_STACK_TYPE.isMarked(x)) {
      return {
        type: 'template-producer',
        templateProducerType: 'nested-stack',
        /* provisioningConstruct: x.nestedStackResource, */
        construct: x,
        references: DEFAULT_REFERENCE_HANDLERS.nestedStack,
      };
    }

    if (SERVICE_SPECIFIC_TEMPLATE_PRODUCER.isMarkedSubtype(x)) {
      return {
        type: 'template-producer',
        templateProducerType: 'other-producer',
        construct: x,
        references: CONSTRUCT_REFERENCE_HANDLER.get(x) ?? DEFAULT_REFERENCE_HANDLERS.defaultTemplateProducer,
      };
    }

    throw new AssumptionError(lit`UnrecognizedTemplateProducer`, `Unrecognized template producer: ${x.constructor?.name ?? 'Construct'}`);
  }
}

/**
 * Paths to a source and target construct
 *
 * `source -> target` follows the dependency arrow. Other words to think
 * about this are `consumer -> producer`.
 */
export class SourceTargetPaths {
  /**
   * Return a SourceTargetPaths instance representing the path from the source to the target construct.
   *
   * May return undefined if there is a pointless dependency between a child and its parent.
   */
  public static fromConstructPair(source: IConstruct, target: IConstruct): SourceTargetPaths | undefined {
    const producerPath = deploymentUnitPath(target);
    const consumerPath = deploymentUnitPath(source);
    const sharedIndex = sharedDependencyContainerIndex(producerPath, consumerPath);

    if (sharedIndex === -1) {
      throw new AssumptionError(lit`DifferentApps`, `Source and target are from different Apps: ${producerPath[0].construct.node.path} vs ${consumerPath[0].construct.node.path}`);
    }

    const pcResult = validateNoParentChildDependency(consumerPath, producerPath, sharedIndex);
    if (pcResult === 'nop') {
      return undefined;
    }

    return new SourceTargetPaths(consumerPath.slice(sharedIndex + 1), producerPath.slice(sharedIndex + 1));
  }

  public readonly sourcePath: DeploymentUnitPath;
  public readonly targetPath: DeploymentUnitPath;
  public readonly pair: SourceTargetPair;

  constructor(sourcePath: DeploymentUnitPath, targetPath: DeploymentUnitPath) {
    this.sourcePath = sourcePath;
    this.targetPath = targetPath;
    this.pair = {
      source: this.source,
      target: this.target,
    };
  }

  public get sourceProxy() {
    return this.sourcePath[0];
  }

  public get targetProxy() {
    return this.targetPath[0];
  }

  public get source(): DeploymentUnit {
    return this.sourcePath[this.sourcePath.length - 1];
  }

  public get target(): DeploymentUnit {
    return this.targetPath[this.targetPath.length - 1];
  }

  public get sourceContainersDown() {
    return this.sourcePath.slice(0, this.sourcePath.length - 1);
  }

  public get targetContainersUp() {
    return this.targetPath.slice(0, this.targetPath.length - 1).reverse();
  }
}

/**
 * Find the shared dependency container between these paths, which is the rightmost one that is the same between them.
 *
 * Returns -1 if there are no shared parents, which can only be true if the constructs are in different Apps.
 */
function sharedDependencyContainerIndex(as: DeploymentUnitPath, bs: DeploymentUnitPath): number {
  const minLength = Math.min(as.length, bs.length);
  for (let i = minLength - 1; i >= 0; i--) {
    if (as[i].construct === bs[i].construct) {
      return i;
    }
  }
  return -1;
}

/**
 * Validate parent-child relationships.
 *
 * If the shared parent is the last element in either path, then one of the
 * constructs is a parent of the other. This can only happen for dependency containers,
 * so [nested] stacks and stages.
 */
function validateNoParentChildDependency(
  sourcePath: DeploymentUnitPath,
  targetPath: DeploymentUnitPath,
  parentI: number,
): 'nop' | void {
  if (parentI === targetPath.length - 1) {
    const source = sourcePath[sourcePath.length - 1];
    const target = targetPath[targetPath.length - 1];
    throw new UnscopedValidationError(lit`CannotDependOnParent`, `'${source.construct.node.path}' cannot depend on parent ${targetPath[parentI].type} '${target.construct.node.path}'`);
  }

  // The below should be equally illegal because it is as nonsensical as the
  // reverse case. However, we have unit tests in place to verify that we
  // traditionally treated this as a no-op rather than an error, so we will continue to do so.
  if (parentI === sourcePath.length - 1) {
    return 'nop';
  }
}
