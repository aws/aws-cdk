import { Dependable, type IConstruct } from 'constructs';
import { iterateDfsPreorderStopAtStage, iterateTemplateCfnResources } from './construct-iteration';
import type { DeploymentUnit } from './construct-references';
import { isUnitWithResource, SourceTargetPaths } from './construct-references';
import { UnscopedValidationError } from '../errors';
import { lit } from './literal-string';

/**
 * Turn all dependencies added via `source.node.addDependency(target)` into concrete dependencies.
 *
 * The semantics are that every construct underneath the source construct
 * depends on every construct underneath the target construct, but we reify this by
 * only applying the dependency between closest "source container" and "target container",
 * which may be for example stacks, and then we can get away with adding a single stack dependency.
 *
 * These will either turn into:
 *
 * - `stack._addStackDependency()` calls
 * - `resource.addResourceDependency()` calls
 *
 * As is appropriate for the constructs involved.
 */
export function reifyConstructDependencies(root: IConstruct) {
  for (const dependency of registeredConstructDependencies(root)) {
    dispatchDependencyOperation(dependency);
  }
}

/**
 * Concretely apply a single dependency
 *
 * This finds the closest related dependency containers and applies the right operation.
 */
export function dispatchDependencyOperation(op: DependencyOperation) {
  if (op.source === op.target) {
    // We can summarily skip self-dependencies
    return;
  }

  if (process.env.CDK_DEBUG_DEPS) {
    if (op.kind === 'add') {
      // eslint-disable-next-line no-console
      console.error(`[CDK_DEBUG_DEPS] applying dependency ${op.reason}`);
    } else {
      // eslint-disable-next-line no-console
      console.error(`[CDK_DEBUG_DEPS] removing construct dependency ${op.source.node.path} -> ${op.target.node.path}`);
    }
  }

  const pair = SourceTargetPaths.fromConstructPair(op.source, op.target);
  if (!isValidNoParentChildDependency(pair)) {
    return;
  }

  for (const tgt of pair.targetContainersUp) {
    tgt.references.assertInnerTargetCanExposeDependency(tgt.construct, pair.pair);
  }
  for (const src of pair.sourceContainersDown) {
    src.references.assertInnerSourceCanConsumeDependency(src.construct, pair.pair);
  }

  doDispatch(pair.sourceProxy, pair.targetProxy, op);
}

function doDispatch(source: DeploymentUnit, target: DeploymentUnit, op: DependencyOperation) {
  if (source.type === 'stack' && target.type === 'stack') {
    if (op.kind === 'add') {
      source.construct._addStackDependency(target.construct, op);
    } else {
      source.construct._removeStackDependency(target.construct, op);
    }
    return;
  }

  if (isUnitWithResource(source) && isUnitWithResource(target)) {
    for (const sourceResource of dependingResourcesFor(source)) {
      for (const targetResource of dependingResourcesFor(target)) {
        if (sourceResource === targetResource) {
          continue;
        }

        if (op.kind === 'add') {
          sourceResource._addResourceDependency(targetResource);
        } else {
          sourceResource._removeResourceDependency(targetResource);
        }
      }
    }
    return;
  }
}

function* dependingResourcesFor(unit: Extract<DeploymentUnit, { type: 'nested-stack' | 'other-template-producer' | 'construct' }>) {
  if (unit.type === 'nested-stack' || unit.type === 'other-template-producer') {
    yield unit.references.templateProducerProxyResource(unit.construct);
  }
  if (unit.type === 'construct') {
    yield* iterateTemplateCfnResources(unit.construct);
  }
}

/**
 * Return all dependencies registered on this node or any of its children
 */
function* registeredConstructDependencies(root: IConstruct): IterableIterator<DependencyOperation> {
  const found = new Map<IConstruct, Set<IConstruct>>(); // Deduplication map

  for (const source of iterateDfsPreorderStopAtStage(root)) {
    for (const dependable of source.node.dependencies) {
      for (const target of Dependable.of(dependable).dependencyRoots) {
        if (source === target) {
          // Short-circuit a useless operation
          continue;
        }

        let foundTargets = found.get(source);
        if (!foundTargets) { found.set(source, foundTargets = new Set()); }

        if (!foundTargets.has(target)) {
          yield { kind: 'add', source, target, reason: `<${source.node.path}>.node.addDependency(<${target.node.path}>)` };
          foundTargets.add(target);
        }
      }
    }
  }
}

export type DependencyOperation =
  | { readonly kind: 'add'; readonly source: IConstruct; readonly target: IConstruct; readonly reason: string }
  | { readonly kind: 'remove'; readonly source: IConstruct; readonly target: IConstruct }
  ;

/**
 * Validate parent-child relationships.
 *
 * If the shared parent is the last element in either path, then one of the
 * constructs is a parent of the other. This can only happen for dependency containers,
 * so [nested] stacks and stages.
 */
function isValidNoParentChildDependency(pair: SourceTargetPaths): boolean {
  if (pair.targetPath.length === 0) {
    const source = pair.source;
    throw new UnscopedValidationError(lit`CannotDependOnParent`, `'${source.construct.node.path}' cannot depend on parent ${pair.sharedParent.type} '${pair.sharedParent.construct.node.path}'`);
  }

  // The below should be equally illegal because it is as nonsensical as the
  // reverse case. However, we have unit tests in place to verify that we
  // traditionally treated this as a no-op rather than an error, so we will continue to do so.
  if (pair.isSourcePathEmpty) {
    return false;
  }

  // Nothing to do here
  if (pair.isSelfReference) {
    return false;
  }

  return true;
}
