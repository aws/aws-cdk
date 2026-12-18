import type { IConstruct } from 'constructs';
import { resolveReferences, resolveReferencesInElements } from './refs';
import { CfnResource } from '../cfn-resource';
import { debugModeEnabled } from '../debug';
import type { Stack } from '../stack';
import { iterateDfsPostorderStopAtStage, iterateDfsPreorder } from './construct-iteration';
import { STACK_TYPE, STAGE_TYPE, stageOf } from './core-construct-finders';
import { reifyConstructDependencies } from './deps';
import { writePropertyAssignmentMetadataForConstruct } from './resolve';

function writePropertyAssignmentMetadata(root: IConstruct) {
  if (!debugModeEnabled()) return;

  const lookupTableFor = (c: CfnResource) => ({
    cfnPropertyName: (cdkPropertyName: string) => c.cfnPropertyName(cdkPropertyName),
  });

  for (const consumer of iterateDfsPreorder(root)) {
    if (CfnResource.isCfnResource(consumer)) {
      writePropertyAssignmentMetadataForConstruct(consumer, () => consumer._toCloudFormation(), lookupTableFor(consumer));
    }
  }
}

/**
 * Prepares the app for synthesis. This function is called by the root `prepare`
 * (normally this the App, but if a Stack is a root, it is called by the stack),
 * which means it's the last 'prepare' that executes.
 *
 * It takes care of reifying cross-references between stacks (or nested stacks),
 * and of creating assets for nested stack templates.
 *
 * @param root - The root of the construct tree.
 */
export function prepareApp(root: IConstruct) {
  reifyConstructDependencies(root);

  resolveReferences(root);
  writePropertyAssignmentMetadata(root);

  // Depth-first (children first) list of nested stacks, since a nested stack's
  // template hash will be reflected in its parent's template, which then
  // changes the parent's hash, etc.
  const nestedStacks = findAllNestedStacks(root);

  if (nestedStacks.length > 0) {
    for (const nested of nestedStacks) {
      defineNestedStackAsset(nested);
    }

    // ▷[ Given the legacy synthesizer and a 3-or-deeper nesting of nested stacks ]
    //
    // Adding nested stack assets may have added CfnParameters to the top-level
    // stack which are referenced in a deeper-level stack. The values of these
    // parameters need to be carried through to the right location via Nested
    // Stack parameters, which reference resolution will do.
    //
    // Everything a nested stack asset introduces (the template URL, the stack
    // parameters and the copied tags) is consumed by that nested stack's own
    // `AWS::CloudFormation::Stack` resource, so only those resources need to be
    // revisited.
    //
    // Yes, this may add `Parameter` elements to a template whose hash has
    // already been calculated, but the invariant that if the functional part
    // of the template changes its hash will change is still upheld.
    resolveReferencesInElements(nestedStacks.map(s => s.nestedStackResource!));
  }
}

/**
 * Prepares the assets for nested stacks in this app.
 * @returns `true` if assets were added to the parent of a nested stack, which
 * implies that another round of reference resolution is in order. If this
 * function returns `false`, we know we are done.
 */
function defineNestedStackAsset(nestedStack: Stack) {
  // this is needed temporarily until we move NestedStack to '@aws-cdk/core'.
  const nested: INestedStackPrivateApi = nestedStack as any;
  nested._prepareTemplateAsset();
}

function findAllNestedStacks(root: IConstruct) {
  const result = new Array<Stack>();

  // Preserve legacy behavior: when synthesizing a bare Stack that lives inside a
  // Stage/App, the Stage owns nested stack assets, not us.
  if (!STAGE_TYPE.isMarked(root) && stageOf(root)) { return result; }

  const includeStack = (stack: IConstruct): stack is Stack => {
    if (!STACK_TYPE.isMarked(stack)) { return false; }
    return stack.nested;
  };

  // create a list of all nested stacks in depth-first post order this means
  // that we first prepare the leaves and then work our way up.
  for (const node of iterateDfsPostorderStopAtStage(root)) { /* <== important to use postorder */
    if (includeStack(node)) {
      result.push(node);
    }
  }

  return result;
}

interface INestedStackPrivateApi {
  _prepareTemplateAsset(): boolean;
}
