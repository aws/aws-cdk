/* eslint-disable import/order */
import { Reference } from '../reference';
import { Intrinsic } from './intrinsic';
import type { Construct, IConstruct } from 'constructs';
import type { CfnElement } from '../cfn-element';
import type { IResolvable, IResolveContext } from '../resolvable';
import { Token } from '../token';
import type { ResolutionTypeHint } from '../type-hints';
import type { ReferenceStrength } from '../cross-stack-reference-strength';
import type { Stack } from '../stack';
import { AssociatedData } from './associated-data';

const CFN_REFERENCE_SYMBOL = Symbol.for('@aws-cdk/core.CfnReference');

/**
 * An enum that allows controlling how will the created reference
 * be rendered in the resulting CloudFormation template.
 */
export enum ReferenceRendering {
  /**
   * Used for rendering a reference inside Fn::Sub expressions,
   * which mean these must resolve to `"${Sth}"` instead of `{ Ref: "Sth" }`.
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
export class CfnReference extends Reference implements IReferenceWithMemory {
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
   *     Lazy.string({ produce: () `=>` new CfnReference(...) })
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
  public static forPseudo(pseudoName: string, scope: ReferenceTarget) {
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

  private memory?: Map<IConstruct, any>;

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

  public assignValueForConsumer(consumer: IConstruct, value: any) {
    (this.memory ??= new Map()).set(consumer, value);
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

interface IReferenceWithMemory {
  hasValueForConsumer(consumer: IConstruct): boolean;
  assignValueForConsumer(consumer: IConstruct, value: any): void;
}

const OVERRIDDEN_REFERENCE_SYMBOL = Symbol.for('@aws-cdk/core.StrengthTaggedReference');

const STRENGTH_TAGGED_REFERENCE_CACHE = new AssociatedData<Map<ReferenceStrength, StrengthTaggedReference>>('@aws-cdk/core.StrengthTaggedReferenceCache');

/**
 * A token wrapper that carries a per-usage reference strength override.
 *
 * When the resolution loop encounters this token, it resolves the underlying
 * CfnReference using the overridden strength instead of the default lookup chain,
 * and stores the result on this wrapper (not on the singleton CfnReference).
 */
export class StrengthTaggedReference extends Intrinsic implements IReferenceWithMemory {
  public static isStrengthTaggedReference(x: IResolvable): x is StrengthTaggedReference {
    return OVERRIDDEN_REFERENCE_SYMBOL in x;
  }

  /**
   * Obtain a StrengthTaggedReference for the given CfnReference and strength.
   *
   * This caches previously created instances for the same CfnReference and
   * strength combination, which is necessary to consistently evaluate the
   * template if `StrengthTaggedReference` instances are being created *during*
   * token resolution. Extremely edge-casey.
   */
  public static obtain(wrapped: CfnReference, strength: ReferenceStrength): StrengthTaggedReference {
    const cache = STRENGTH_TAGGED_REFERENCE_CACHE.getOrCreate(wrapped, () => new Map());
    let ret = cache.get(strength);
    if (!ret) {
      ret = new StrengthTaggedReference(wrapped, strength);
      cache.set(strength, ret);
    }
    return ret;
  }

  public readonly wrapped: CfnReference;
  public readonly strength: ReferenceStrength;

  private memory?: Map<IConstruct, any>;

  private constructor(wrapped: CfnReference, strength: ReferenceStrength) {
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

  public assignValueForConsumer(consumer: IConstruct, value: any) {
    (this.memory ??= new Map()).set(consumer, value);
  }
}
