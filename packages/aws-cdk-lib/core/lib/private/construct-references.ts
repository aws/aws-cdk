import type { IConstruct } from 'constructs';
import { NESTED_STACK_TYPE, STACK_TYPE, STAGE_TYPE } from './core-construct-finders';
import { AssumptionError } from '../errors';
import type { Stack } from '../stack';
import type { Stage } from '../stage';
import { CONSTRUCT_REFERENCE_HANDLER, DEFAULT_REFERENCE_HANDLERS, type DependencyPair, type IConstructReferenceHandler } from './construct-reference-handlers';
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
  | { type: 'top-level-stack'; construct: Stack; references: IConstructReferenceHandler }
  | { type: 'nested-stack'; construct: Stack; references: IConstructReferenceHandler }
  | { type: 'nested-other'; construct: Stack; references: IConstructReferenceHandler }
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
      candidate = recognizeStackUnit(construct);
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
      case 'top-level-stack':
      case 'nested-stack':
      case 'nested-other':
        // Only the first encountered Stack is meaningful (so stop adding stacks once we get to Stacks/Stages)
        return currentUnit.type !== 'top-level-stack' && currentUnit.type !== 'stage';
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
  function recognizeStackUnit(x: Stack): DeploymentUnit {
    if (NESTED_STACK_TYPE.isMarked(x)) {
      // Nested Stack
      return { type: 'nested-stack', construct: x, references: DEFAULT_REFERENCE_HANDLERS.nestedStack };
    } else if (x._producesArtifact) {
      // Top level Stack
      return { type: 'top-level-stack', construct: x, references: DEFAULT_REFERENCE_HANDLERS.artifactStack };
    }

    const references = CONSTRUCT_REFERENCE_HANDLER.get(x) ?? DEFAULT_REFERENCE_HANDLERS.defaultTemplateProducer;
    return {
      type: references.deploysAsTopLevelStack ? 'top-level-stack' : 'nested-other',
      construct: x,
      references,
    };
  }
}

/**
 * The top-level Stack deployment unit that the given construct is deployed as part of
 *
 * This is the stack that CloudFormation deploys as a stack of its own, and so
 * determines both the deployment environment and the deployer's identity. This
 * differs from `topLevelStackOf()` for template producers that are deployed
 * independently of the Stack whose artifact they are part of (like ProductStack).
 */
export function deploymentStackOf(construct: IConstruct): Stack {
  const unit = deploymentUnitPath(construct).find(u => u.type === 'top-level-stack');
  if (!unit) {
    throw new AssumptionError(lit`NotInStack`, `'${construct.node.path}' is not in a Stack`);
  }
  return unit.construct as Stack;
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
   */
  public static fromConstructPair(source: IConstruct, target: IConstruct): SourceTargetPaths {
    const producerPath = deploymentUnitPath(target);
    const consumerPath = deploymentUnitPath(source);
    const sharedIndex = sharedDependencyContainerIndex(producerPath, consumerPath);

    if (sharedIndex === -1) {
      throw new AssumptionError(lit`CannotReferenceAcrossApps`, `Cannot reference across apps: target/producer (${producerPath[0].construct.node.path}) and source/consumer (${consumerPath[0].construct.node.path}) must be in the same CDK App tree`);
    }

    return new SourceTargetPaths(consumerPath[sharedIndex], consumerPath.slice(sharedIndex + 1), producerPath.slice(sharedIndex + 1));
  }

  public readonly sharedParent: DeploymentUnit;
  private readonly _sourcePath: DeploymentUnitPath;
  private readonly _targetPath: DeploymentUnitPath;

  private constructor(sharedParent: DeploymentUnit, sourcePath: DeploymentUnitPath, targetPath: DeploymentUnitPath) {
    this.sharedParent = sharedParent;
    this._sourcePath = sourcePath;
    this._targetPath = targetPath;
  }

  public get isSelfReference() {
    return this.sourcePath.length === 0 && this.targetPath.length === 0;
  }

  public get sourcePath(): readonly DeploymentUnit[] {
    return this._sourcePath;
  }

  public get targetPath(): readonly DeploymentUnit[] {
    return this._targetPath;
  }

  public get pair(): DependencyPair {
    return {
      source: this.source,
      target: this.target,
    };
  }

  public get isSourcePathEmpty() {
    return this._sourcePath.length === 0;
  }

  public get sourceProxy() {
    this.validateSourceNotEmpty();
    return this.sourcePath[0];
  }

  public get targetProxy() {
    this.validateTargetNotEmpty();
    return this.targetPath[0];
  }

  public get source(): DeploymentUnit {
    return [this.sharedParent, ...this.sourcePath].slice(-1)[0];
  }

  public get target(): DeploymentUnit {
    return [this.sharedParent, ...this.targetPath].slice(-1)[0];
  }

  public get sourceContainersDown() {
    this.validateSourceNotEmpty();
    return this.sourcePath.slice(0, this.sourcePath.length - 1);
  }

  public get targetContainersUp() {
    this.validateTargetNotEmpty();
    return this.targetPath.slice(0, this.targetPath.length - 1).reverse();
  }

  /**
   * If the last construct in the source path is a stack, we mean "stack scope"
   *
   * Add a fake construct to the chain, so that the actual value transport happens
   * from the target to a hypothetical consuming construct in the stack.
   */
  public stackSourceMeansStackScope() {
    if (isTemplateProducer(this.source)) {
      this._sourcePath.push({
        ...this.source,
        type: 'construct',
        references: DEFAULT_REFERENCE_HANDLERS.construct,
      });
    }
  }

  /**
   * If the last construct in the target path is a stack, we mean "stack scope"
   *
   * Add a fake construct to the chain, so that the actual value transport happens
   * for an expression that happens to be correct in the target stack scope, to
   * a consumer.
   */
  public stackTargetMeansStackScope() {
    if (isTemplateProducer(this.target)) {
      this._targetPath.push({
        ...this.target,
        type: 'construct',
        references: DEFAULT_REFERENCE_HANDLERS.construct,
      });
    }
  }

  private validateSourceNotEmpty() {
    if (this.sourcePath.length === 0) {
      throw new AssumptionError(lit`EmptyPath`, 'Source path cannot be empty');
    }
  }

  private validateTargetNotEmpty() {
    if (this.targetPath.length === 0) {
      throw new AssumptionError(lit`EmptyPath`, 'Target path cannot be empty');
    }
  }
}

function isTemplateProducer(x: DeploymentUnit): x is Extract<DeploymentUnit, { type: 'stack' | 'nested-stack' | 'nested-other' }> {
  return x.type === 'top-level-stack' || x.type === 'nested-stack' || x.type === 'nested-other';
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
