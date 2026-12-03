/* eslint-disable import/order */
import { Reference } from '../reference';
import { Intrinsic } from './intrinsic';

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

export type ReferenceTarget = CfnElement | Stack;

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
  public static forPseudo(pseudoName: string, scope: Stack) {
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

  private memory?: ReferenceMemory;

  protected constructor(value: any, displayName: string, public readonly target: ReferenceTarget, typeHint?: ResolutionTypeHint) {
    // prepend scope path to display name
    super(value, target, displayName, typeHint);
    Object.defineProperty(this, CFN_REFERENCE_SYMBOL, { value: true });
  }

  public resolve(context: IResolveContext): any {
    return this.memory?.get(context.scope) ?? super.resolve(context);
  }

  public hasValueForConsumer(consumer: IConstruct) {
    return this.memory?.has(consumer) ?? false;
  }

  /**
   * Assign the CloudFormation expression this reference should resolve to for the given consuming construct.
   *
   * The value may be an IResolvable, or not.
   */
  public assignValueForConsumer(consumer: IConstruct, value: any) {
    (this.memory ??= new ReferenceMemory()).record(consumer, value);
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

/**
 * A place for references to storage some data associated with a construct tree.
 *
 * We only record information for pairs of constructs, because the only basis
 * we expect this to
 */
class ReferenceMemory {
  private readonly values = new Map<IConstruct, any>();

  public record(source: IConstruct, value: any) {
    if (this.values.has(source)) {
      throw new UnscopedValidationError(lit`CannotAssignReferenceValueTwice`, 'Cannot assign a reference value twice to the same stack. Use hasValueForStack to check first');
    }

    this.values.set(source, value);
  }

  public has(source: IConstruct) {
    return this.values.has(source);
  }

  public get(source: IConstruct) {
    return this.values.get(source);
  }
}

const OVERRIDDEN_REFERENCE_SYMBOL = Symbol.for('@aws-cdk/core.CustomCoupledReference');

/**
 * A token wrapper that carries a per-usage reference strength override.
 *
 * When the resolution loop encounters this token, it resolves the underlying
 * CfnReference using the overridden strength instead of the default lookup chain,
 * and stores the result on this wrapper (not on the singleton CfnReference).
 */
export class StrengthTaggedReference extends Intrinsic {
  public static isStrengthTaggedReference(x: IResolvable): x is StrengthTaggedReference {
    return OVERRIDDEN_REFERENCE_SYMBOL in x;
  }

  public readonly wrapped: CfnReference;
  public readonly strength: ReferenceStrength;

  private memory?: ReferenceMemory;

  constructor(wrapped: CfnReference, strength: ReferenceStrength) {
    super(wrapped, { typeHint: wrapped.typeHint });
    this.wrapped = wrapped;
    this.strength = strength;
    Object.defineProperty(this, OVERRIDDEN_REFERENCE_SYMBOL, { value: true });
  }

  public resolve(context: IResolveContext): any {
    return this.memory?.get(context.scope) ?? this.wrapped.resolve(context);
  }

  public hasValueForConsumer(consumer: IConstruct) {
    return this.memory?.has(consumer) ?? false;
  }

  /**
   * Assign the CloudFormation expression this reference should resolve to for the given consuming construct.
   *
   * The value may be an IResolvable, or not.
   */
  public assignValueForConsumer(consumer: IConstruct, value: any) {
    (this.memory ??= new ReferenceMemory()).record(consumer, value);
  }
}

import type { Construct, IConstruct } from 'constructs';
import type { CfnElement } from '../cfn-element';
import type { IResolvable, IResolveContext } from '../resolvable';
import { Token } from '../token';
import type { ResolutionTypeHint } from '../type-hints';
import { UnscopedValidationError } from '../errors';
import { lit } from './literal-string';
import type { ReferenceStrength } from '../cross-stack-reference-strength';
import type { Stack } from '../stack';

