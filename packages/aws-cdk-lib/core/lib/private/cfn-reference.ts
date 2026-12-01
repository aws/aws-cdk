/* eslint-disable import/order */
import { Reference } from '../reference';

const CFN_REFERENCE_SYMBOL = Symbol.for('@aws-cdk/core.CfnReference');

/**
 * An enum that allows controlling how will the created reference
 * be rendered in the resulting CloudFormation template.
 */
export enum ReferenceRendering {
  /**
   * Used for rendering a reference inside Fn::Sub expressions,
   * which mean these must resolve to "${Sth}" instead of { Ref: "Sth" }.
   */
  FN_SUB,

  /**
   * Used for rendering Fn::GetAtt with its arguments in string form
   * (as opposed to the more common arguments in array form, which we render by default).
   */
  GET_ATT_STRING,
}

/**
 * A Token that represents a CloudFormation reference to another resource
 *
 * If these references are used in a different stack from where they are
 * defined, appropriate CloudFormation `Export`s and `Fn::ImportValue`s will be
 * synthesized automatically instead of the regular CloudFormation references.
 *
 * Additionally, the dependency between the stacks will be recorded, and the toolkit
 * will make sure to deploy producing stack before the consuming stack.
 *
 * This magic happens in the prepare() phase, where consuming stacks will call
 * `consumeFromStack` on these Tokens and if they happen to be exported by a different
 * Stack, we'll register the dependency.
 */
export class CfnReference extends Reference {
  /**
   * Check whether this is actually a Reference
   */
  public static isCfnReference(x: IResolvable): x is CfnReference {
    return CFN_REFERENCE_SYMBOL in x;
  }

  /**
   * Return the CfnReference for the indicated target
   *
   * Will make sure that multiple invocations for the same target and intrinsic
   * return the same CfnReference. Because CfnReferences accumulate state in
   * the prepare() phase (for the purpose of cross-stack references), it's
   * important that the state isn't lost if it's lazily created, like so:
   *
   *     Lazy.string({ produce: () => new CfnReference(...) })
   *
   */
  public static for(target: CfnElement, attribute: string, refRender?: ReferenceRendering, typeHint?: ResolutionTypeHint) {
    return CfnReference.singletonReference(target, attribute, refRender, () => {
      const cfnIntrinsic = refRender === ReferenceRendering.FN_SUB
        ? ('${' + target.logicalId + (attribute === 'Ref' ? '' : `.${attribute}`) + '}')
        : (attribute === 'Ref'
          ? { Ref: target.logicalId }
          : {
            'Fn::GetAtt': refRender === ReferenceRendering.GET_ATT_STRING
              ? `${target.logicalId}.${attribute}`
              : [target.logicalId, attribute],
          }
        );
      return new CfnReference(cfnIntrinsic, attribute, target, typeHint);
    });
  }

  /**
   * Return a CfnReference that references a pseudo referenced
   */
  public static forPseudo(pseudoName: string, scope: Construct) {
    return CfnReference.singletonReference(scope, `Pseudo:${pseudoName}`, undefined, () => {
      const cfnIntrinsic = { Ref: pseudoName };
      return new CfnReference(cfnIntrinsic, pseudoName, scope);
    });
  }

  /**
   * Static table where we keep singleton CfnReference instances
   */
  private static referenceTable = new Map<Construct, Map<string, CfnReference>>();

  /**
   * Get or create the table.
   * Passing fnSub = true allows cloudformation-include to correctly handle Fn::Sub.
   */
  private static singletonReference(target: Construct, attribKey: string, refRender: ReferenceRendering | undefined, fresh: () => CfnReference) {
    let attribs = CfnReference.referenceTable.get(target);
    if (!attribs) {
      attribs = new Map();
      CfnReference.referenceTable.set(target, attribs);
    }
    let cacheKey = attribKey;
    switch (refRender) {
      case ReferenceRendering.FN_SUB:
        cacheKey += 'Fn::Sub';
        break;
      case ReferenceRendering.GET_ATT_STRING:
        cacheKey += 'Fn::GetAtt::String';
        break;
    }
    let ref = attribs.get(cacheKey);
    if (!ref) {
      ref = fresh();
      attribs.set(cacheKey, ref);
    }
    return ref;
  }

  /**
   * The Tokens that should be returned for each consuming stack (as decided by the producing Stack)
   */
  private consumerSpecificExpressions?: Map<Stack, IResolvable>;
  private readonly targetStack: Stack;

  protected constructor(value: any, displayName: string, public readonly target: IConstruct, typeHint?: ResolutionTypeHint) {
    // prepend scope path to display name
    super(value, target, displayName, typeHint);

    this.targetStack = stackOf(target);

    Object.defineProperty(this, CFN_REFERENCE_SYMBOL, { value: true });
  }

  public resolve(context: IResolveContext): any {
    // If we have a special token for this consuming stack, resolve that. Otherwise resolve as if
    // we are in the same stack.
    const consumingStack = stackOf(context.scope);
    const token = this.consumerSpecificExpressions?.get(consumingStack);

    if (token) {
      return token.resolve(context);
    } else {
      return super.resolve(context);
    }
  }

  public hasValueForConsumer(stack: Stack) {
    if (stack === this.targetStack) {
      return true;
    }

    return this.consumerSpecificExpressions?.has(stack) ?? false;
  }

  /**
   * Assign the CloudFormation expression this reference should resolve to for the given consuming stack.
   *
   * We would ideally like to assign expressions for specific pairs of consuming
   * and producing RESOURCES, but because of the way token resolution works we
   * only have access to the consuming STACK, so we do this on a stack basis.
   *
   * The distinction shouldn't matter that much, because having references
   * resolve to different expressions for different resources in the same stack
   * doesn't seem like some we'd have much of a use case for anyway.
   *
   * N.B.: When we say "Stack" here we don't necessarily mean "top level stack",
   * we mean all types of template producers.
   */
  public assignValueForConsumer(stack: Stack, value: IResolvable) {
    if (stack === this.targetStack) {
      throw new UnscopedValidationError(lit`CannotAssignValueStack`, 'cannot assign a value for the same stack');
    }

    if (this.hasValueForConsumer(stack)) {
      throw new UnscopedValidationError(lit`CannotAssignReferenceValueTwice`, 'Cannot assign a reference value twice to the same stack. Use hasValueForStack to check first');
    }

    (this.consumerSpecificExpressions ??= new Map()).set(stack, value);
  }
  /**
   * Implementation of toString() that will use the display name
   */
  public toString(): string {
    return Token.asString(this, {
      displayHint: `${this.target.node.id}.${this.displayName}`,
    });
  }
}

import type { Construct, IConstruct } from 'constructs';
import type { CfnElement } from '../cfn-element';
import type { IResolvable, IResolveContext } from '../resolvable';
import type { Stack } from '../stack';
import { Token } from '../token';
import type { ResolutionTypeHint } from '../type-hints';import { UnscopedValidationError } from '../errors';
import { lit } from './literal-string';
import { stackOf } from './core-construct-finders';

