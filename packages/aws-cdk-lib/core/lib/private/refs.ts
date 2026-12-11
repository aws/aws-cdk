// ----------------------------------------------------
// CROSS REFERENCES
// ----------------------------------------------------

import type { IConstruct } from 'constructs';
import { CfnReference, type ReferenceTarget, StrengthTaggedReference } from './cfn-reference';
import { findTokens } from './resolve';
import { CfnElement } from '../cfn-element';
import { CfnResource } from '../cfn-resource';
import { ReferenceStrength } from '../cross-stack-reference-strength';
import { ValidationError, UnscopedValidationError } from '../errors';
import { Reference } from '../reference';
import { type Stack } from '../stack';
import { Tokenization } from '../token';
import { ResolutionTypeHint } from '../type-hints';
import { FnSplit } from './cfn-intrinsics';
import { iterateDfsPreorderStopAtStage } from './construct-iteration';
import { consumerStrength, type ReferenceValue } from './construct-reference-handlers';
import { SourceTargetPaths } from './construct-references';
import { templateStackOf } from './core-construct-finders';
import type { Intrinsic } from './intrinsic';
import { lit } from './literal-string';

export const STRING_LIST_REFERENCE_DELIMITER = '||';

function producerStrength(producer: IConstruct) {
  return CfnResource.isCfnResource(producer) ? producer._crossStackReferenceStrengthOverride : undefined;
}

/**
 * The strength of a reference, resolved the way it always has been
 *
 * Changing this changes existing references between strong and weak, which can't be deployed.
 *
 * - A producer in a nested stack is represented by its outermost nested stack resource, so
 *   settings on the producer itself (and per-usage overrides) have no effect.
 * - The consumer's setting is read from its stack, not from the consuming construct.
 */
function legacyStrength(consumer: IConstruct, producer: IConstruct): ReferenceStrength {
  let producerProxy = producer;
  while (isInNestedStack(producerProxy)) {
    producerProxy = templateStackOf(producerProxy).nestedStackResource!;
  }
  return producerStrength(producerProxy) ?? consumerStrength(templateStackOf(consumer)) ?? ReferenceStrength.STRONG;
}

function isInNestedStack(x: IConstruct) {
  return templateStackOf(x).nested;
}

/**
 * This is called from the App level to resolve all references defined. Each
 * reference is resolved based on its consumption context.
 */
export function resolveReferences(scope: IConstruct): void {
  resolveReferencesInElements(iterateDfsPreorderStopAtStage(scope));
}

/**
 * Resolve the references found in the given constructs only.
 *
 * Use this instead of `resolveReferences()` if you know exactly which
 * constructs may have gained new references, to avoid re-rendering the
 * CloudFormation representation of the entire construct tree.
 */
export function resolveReferencesInElements(elements: Iterable<IConstruct>): void {
  for (const { consumer, producer, expression, reference, strength } of findAllReferences(elements)) {
    if (reference.hasValueForConsumer(consumer)) {
      continue;
    }

    const transported = consumerExpression(consumer, producer, expression, strength);
    if (transported.type === 'transported') {
      reference.assignValueForConsumer(consumer, transported.expression);

      // Also assign the resolved value for the consumer stack itself; this will help resolve
      // `stack.resolve(...)` (without scope) on the consumer stack.
      reference.assignValueForConsumer(templateStackOf(consumer), transported.expression);
    }
  }
}

type TransportResult =
  | { type: 'not-transported' }
  | { type: 'transported'; expression: Intrinsic };

/**
 * Produce the expression that should be used by a consumer for a given producer expression.
 *
 * Returns either `not-transported` in which case the original expression should be used,
 * or `transported` in which case the transported expression should be used.
 */
// eslint-disable-next-line max-len
function consumerExpression(consumer: CfnElement, producer: ReferenceTarget, expression: CfnReference, crossStackStrength: ReferenceStrength): TransportResult {
  const pair = SourceTargetPaths.fromConstructPair(consumer, producer);
  ensurePathValid(pair, 'strict-source');

  const ret = transportExpression(pair, expression, crossStackStrength);
  if (ret.type === 'transported' && expression.typeHint === ResolutionTypeHint.STRING_LIST) {
    // List handling is a bit weird. IDEALLY we would have stringified the list at the top,
    // transported the string where it needed to go, then parsed it back into a list here at
    // the bottom.
    //
    // However, that's not TRADITIONALLY what we did and because the CloudFormation Export names
    // are directly derived from the legacy algorithm and it's breaking to change them, we need
    // to keep the legacy behavior.
    //
    // That behavior is: every individual exporter below is responsible for
    // turning the list into a string before exporting it. We will do a single
    // reverse operation here at the end to get back the original list.
    return {
      type: 'transported',
      expression: new FnSplit(STRING_LIST_REFERENCE_DELIMITER, ret.expression),
    };
  }

  return ret;
}

/**
 * Get the exportable expression for a given resolvable within the context of a target stack.
 *
 * This first moves a reference to the exporting stack.
 *
 * If this is not a reference, doesn't do anything to the value.
 */
export function moveChildValueToStackScope(exportingStack: Stack, originalValue: any): { valueHere: any; didMove: boolean } {
  const resolvable = Tokenization.reverse(originalValue, { failConcat: false });
  if (!resolvable || !Reference.isReference(resolvable)) {
    return { valueHere: originalValue, didMove: false };
  }
  if (CfnElement.isCfnElement(resolvable.target)) {
    resolvable.target._lockLogicalId();
  }

  const pair = SourceTargetPaths.fromConstructPair(exportingStack, resolvable.target);
  if (!pair.isSourcePathEmpty) {
    // No reason why this wouldn't work, but it's just not what it's intended for.
    throw new ValidationError(lit`ExportMustBeChild`, `'${exportingStack.node.path}' cannot export value from '${pair.target.construct.node.path}': it must be under the exporting stack`, exportingStack);
  }
  ensurePathValid(pair, 'scope-source');

  const transported = transportExpression(pair, resolvable, ReferenceStrength.STRONG);

  switch (transported.type) {
    case 'not-transported':
      return { valueHere: resolvable, didMove: false };
    case 'transported':
      return { valueHere: transported.expression, didMove: true };
  }
}

/**
 * Produce the expression that will allow `consumer` to access the value from `producer`.
 */
function transportExpression(pair: SourceTargetPaths, expression: Reference, crossStackStrength: ReferenceStrength): TransportResult {
  let currentValue: ReferenceValue = {
    target: pair.target,
    source: pair.source,
    crossStackStrength,
    expression: { type: 'element-ref', value: expression },
    originalRef: expression,
  };

  // ret starts out as 'not-transported' and can only ever switch to 'transported'
  let ret: TransportResult = { type: 'not-transported' };

  for (const tgt of pair.targetContainersUp) {
    currentValue = tgt.references.exposeInnerValue(tgt.construct, currentValue);
    ret = { type: 'transported', expression: currentValue.expression.value };
  }
  for (const src of pair.sourceContainersDown) {
    currentValue = src.references.consumeOuterValue(src.construct, currentValue);
    ret = { type: 'transported', expression: currentValue.expression.value };
  }

  return ret;
}

interface ResourceReference {
  consumer: CfnElement;
  producer: ReferenceTarget;
  expression: CfnReference;
  reference: CfnReference | StrengthTaggedReference;
  strength: ReferenceStrength;
}

/**
 * Finds all the CloudFormation references in the given constructs.
 */
function findAllReferences(elements: Iterable<IConstruct>): ResourceReference[] {
  const ret: ResourceReference[] = [];

  for (const consumer of elements) {
    // include only CfnElements (i.e. resources)
    if (!CfnElement.isCfnElement(consumer)) {
      continue;
    }

    try {
      const tokens = findTokens(consumer, () => consumer._toCloudFormation());

      // iterate over all the tokens (e.g. intrinsic functions, lazies, etc) that
      // were found in the cloudformation representation of this resource.
      for (const token of tokens) {
        if (StrengthTaggedReference.isStrengthTaggedReference(token)) {
          const strength = isInNestedStack(token.wrapped.target) ? legacyStrength(consumer, token.wrapped.target) : token.strength;
          ret.push({ consumer, producer: token.wrapped.target, expression: token.wrapped, reference: token, strength });
        } else if (CfnReference.isCfnReference(token)) {
          ret.push({ consumer, producer: token.target, expression: token, reference: token, strength: legacyStrength(consumer, token.target) });
        }
      }
    } catch (e: any) {
      // Note: it might be that the properties of the CFN object aren't valid.
      // This will usually be preventatively caught in a construct's validate()
      // and turned into a nicely descriptive error, but we're running prepare()
      // before validate(). Swallow errors that occur because the CFN layer
      // doesn't validate completely.
      //
      // This does make the assumption that the error will not be rectified,
      // but the error will be thrown later on anyway. If the error doesn't
      // get thrown down the line, we may miss references.
      if (e.type === 'CfnSynthesisError') {
        continue;
      }

      throw e;
    }
  }

  return ret;
}

/**
 * Validate parent-child relationships.
 *
 * If either path is empty, it indicates that there's a reference from a parent to a child or vice versa.
 *
 * - Parent to child (source path is empty): not allowed.
 * - Child to parent (target path is empty): actually doesn't make any sense either, but we get into this because of
 *   a legacy situation we need to handle gracefully.
 *
 * The `AWS::StackName` etc pseudo-parameters are modeled via `ScopedAws` as being "attached to" a Stack. That
 * modeling is slightly inaccurate: the pseudo-parameters are not "produced by" the Stack like other references,
 * but they are visible "in the scope of" the Stack... but we have no way of expressing that latter fact in our
 * object graph.
 *
 * We deal with that by FAKING a virtual "construct" in our target path that represents a hypothetical object,
 * distinct from the Stack, that would have "returned" that pseudo-parameter value as an output. Only for the purposes
 * of transporting values here; it never actually appears in the construct tree.
 *
 * An in fact, for the same reason we might have `Stack2/Value -> Stack1(Pseudo)` references which work the same way.
 */
function ensurePathValid(pair: SourceTargetPaths, source: 'scope-source' | 'strict-source') {
  if (source === 'scope-source') {
    pair.stackSourceMeansStackScope();
  }
  pair.stackTargetMeansStackScope();
  if (pair.isSelfReference) {
    throw new UnscopedValidationError(lit`CannotReferenceSelf`, `'${pair.source.construct.node.path}' cannot reference itself`);
  }
  if (pair.isSourcePathEmpty) {
    throw new UnscopedValidationError(lit`CannotReferenceChild`, `'${pair.sharedParent.construct.node.path}' cannot reference child resource ${pair.target.type} '${pair.target.construct.node.path}'`);
  }
}
