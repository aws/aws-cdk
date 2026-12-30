import type { IConstruct } from 'constructs';
import { resolveReferences, resolveReferencesInElements } from './refs';
import { CfnResource } from '../cfn-resource';
import { debugModeEnabled } from '../debug';
import { iterateDfsPostorderStopAtStage, iterateDfsPreorder } from './construct-iteration';
import { STAGE_TYPE, stageOf } from './core-construct-finders';
import { reifyConstructDependencies } from './deps';
import type { EmbeddedStack } from './embedded-stack';
import { EMBEDDED_STACK_TYPE } from './embedded-stack';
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

  // Depth-first (children first) list of embedded stacks, since the template hash
  // of a stack deployed by another stack (e.g. a nested stack) will be reflected in
  // its parent's template, which then changes the parent's hash, etc.
  const templateAssetConsumers = findEmbeddedStacks(root).map(stack => stack._prepareTemplateAsset());

  if (templateAssetConsumers.length > 0) {
    // ▷[ Given the legacy synthesizer and a 3-or-deeper nesting of nested stacks ]
    //
    // Adding nested stack assets may have added CfnParameters to the top-level
    // stack which are referenced in a deeper-level stack. The values of these
    // parameters need to be carried through to the right location via Nested
    // Stack parameters, which reference resolution will do.
    //
    // Everything a template asset introduces (the template URL, the stack
    // parameters and the copied tags) is consumed by the resource that deploys
    // the template (e.g. a nested stack's `AWS::CloudFormation::Stack` resource),
    // so only those resources need to be revisited.
    //
    // Yes, this may add `Parameter` elements to a template whose hash has
    // already been calculated, but the invariant that if the functional part
    // of the template changes its hash will change is still upheld.
    resolveReferencesInElements(templateAssetConsumers);
  }
}

function findEmbeddedStacks(root: IConstruct) {
  const result = new Array<EmbeddedStack>();

  // Preserve legacy behavior: when synthesizing a bare Stack that lives inside a
  // Stage/App, the Stage owns the template assets of the stacks it contains, not us.
  if (!STAGE_TYPE.isMarked(root) && stageOf(root)) { return result; }

  // create a list of all embedded stacks in depth-first post order this means
  // that we first prepare the leaves and then work our way up.
  for (const node of iterateDfsPostorderStopAtStage(root)) { /* <== important to use postorder */
    if (EMBEDDED_STACK_TYPE.isMarked(node)) {
      result.push(node);
    }
  }

  return result;
}
