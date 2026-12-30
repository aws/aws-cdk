/**
 * Type testing routines for important constructs.
 *
 * These are in a separate file because we need them all over the place (for things like `Stack.isStack` and `Stack.of`)
 * and they commonly lead to circular dependencies between core files.
 *
 * Circular `import type` is fine, circular regular `import` is not.
 */
import { type IConstruct } from 'constructs';
import type { App } from '../app';
import type { CfnResource } from '../cfn-resource';
import { ValidationError } from '../errors';
import type { NestedStack } from '../nested-stack';
import type { Stack } from '../stack';
import type { Stage } from '../stage';
import { AssociatedData, MarkedClassType } from './associated-data';
import { EMBEDDED_STACK_TYPE } from './embedded-stack';
import { lit } from './literal-string';

export const APP_TYPE = new MarkedClassType<App>('@aws-cdk/core.App');
export const STACK_TYPE = new MarkedClassType<Stack>('@aws-cdk/core.Stack');
export const STAGE_TYPE = new MarkedClassType<Stage>('@aws-cdk/core.Stage');
export const NESTED_STACK_TYPE = new MarkedClassType<NestedStack>('@aws-cdk/core.NestedStack');

// We're not going to be more specific than this, for now.
export const SERVICE_SPECIFIC_TEMPLATE_PRODUCER = new MarkedClassType<Stack>('@aws-cdk/core.ServiceSpecificTemplateProducer');

const MY_STACK_CACHE = new AssociatedData<Stack>('@aws-cdk/core.Stack.myStack');

/**
 * Returns the containing template-producing Stack (i.e., Stack, NestedStack or ProductStack)
 */
export function templateStackOf(construct: IConstruct): Stack {
  // we want this to be as cheap as possible. cache this result by mutating
  // the object. anecdotally, at the time of this writing, @aws-cdk/core unit
  // tests hit this cache 1,112 times, @aws-cdk/aws-cloudformation unit tests
  // hit this 2,435 times).
  const cache = MY_STACK_CACHE.get(construct);
  if (cache) {
    return cache;
  } else {
    const value = _lookup(construct);
    MY_STACK_CACHE.set(construct, value);
    return value;
  }

  function _lookup(c: IConstruct): Stack {
    if (STACK_TYPE.isMarked(c)) {
      return c;
    }

    const _scope = c.node.scope;
    if (STAGE_TYPE.isMarked(c) || !_scope) {
      throw new ValidationError(lit`ShouldBeCreatedInStackScope`, `${construct.constructor?.name ?? 'Construct'} at '${construct.node.path}' should be created in the scope of a Stack, but no Stack found`, c);
    }

    return _lookup(_scope);
  }
}

/**
 * Returns the containing top-level Stack (i.e., the Stack that is a deployment target)
 */
export function topLevelStackOf(construct: IConstruct): Stack {
  let stack = templateStackOf(construct);
  while (!stack._producesArtifact) {
    stack = templateStackOf(stack.node.scope!);
  }
  return stack;
}

export function stageOf(construct: IConstruct): Stage | undefined {
  return construct.node.scopes.reverse().slice(1).find(STAGE_TYPE.isMarked.bind(STAGE_TYPE));
}

export function appOf(construct: IConstruct): App | undefined {
  const root = construct.node.root;
  return APP_TYPE.isMarked(root) ? root : undefined;
}

/**
 * Check whether the given object is a CfnResource
 */
export function isCfnResource(x: any): x is CfnResource {
  return x !== null && typeof (x) === 'object' && x.cfnResourceType !== undefined;
}

/**
 * Returns the stack whose template contains the given stack, through its nested stacks
 */
export function outermostNestingStack(stack: Stack): Stack {
  return stack.nestedStackParent ? outermostNestingStack(stack.nestedStackParent) : stack;
}

/**
 * Returns the stack that deploys the template of the given stack, if a resource of another
 * stack deploys it (e.g. a StackSet), looking through the nested stacks in between.
 *
 * Nested stacks themselves are deployed as part of their parent's template, so they are not
 * considered deployed by another stack here.
 */
export function templateHostOf(stack: Stack): Stack | undefined {
  const outermost = outermostNestingStack(stack);
  return EMBEDDED_STACK_TYPE.isMarked(outermost) ? templateStackOf(outermost._deployingResource) : undefined;
}
