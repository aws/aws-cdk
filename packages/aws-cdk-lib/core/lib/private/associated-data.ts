/**
 * A typed accessor for associating arbitrary (hidden) data on objects.
 *
 * Sometimes we need to do some additional (internal) bookkeeping on objects, in
 * which case we can use this. The advantage over storing it on the object
 * (instead of a WeakMap) is that this will work even if there are multiple
 * copies of the library in the dependency tree (commonly happens in locally
 * symlinked development setups), it uses slightly less memory than a WeakMap,
 * and the object's memory size is faithfully represented in heap dumps.
 */
export class AssociatedData<A> {
  private readonly sym: symbol;

  constructor(symbolName: string) {
    this.sym = Symbol.for(symbolName);
  }

  public get(x: object): A | undefined {
    return (x as any)[this.sym];
  }

  public getOrCreate(x: object, factory: () => A): A {
    if ((x as any)[this.sym] !== undefined) {
      return (x as any)[this.sym];
    }
    const ret = factory();
    this.set(x, ret);
    return ret;
  }

  public set(x: object, value: A) {
    Object.defineProperty(x, this.sym, { value, enumerable: false, writable: true });
  }
}

/**
 * Mark an object's class type by setting a symbol flag on it.
 *
 * The advantage of doing this over `instanceof` is that this will continue to
 * work if there are multiple copies of the same library in the dependency tree
 * (commonly happens in locally symlinked development setups), whereas `instanceof`
 * would only work for the specific copy of the library that created the object.
 */
export class MarkedClassType<A> {
  private readonly sym: symbol;

  constructor(symbolName: string) {
    this.sym = Symbol.for(symbolName);
  }

  public mark(x: A) {
    Object.defineProperty(x, this.sym, { value: true, enumerable: false });
  }

  public markClass(ctor: new (...args: any[]) => A) {
    Object.defineProperty(ctor.prototype, this.sym, { value: true, enumerable: false });
  }

  public isMarked(x: any): x is A {
    return x !== null && typeof (x) === 'object' && this.sym in x;
  }

  /**
   * Same as isMarked(), but without the type guard.
   *
   * This is useful the actual type we are looking for is a subtype of `A`, but
   * one that we cannot name because of dependency arrows.
   *
   * If this returns `true`, then it still guarantees that `x :: A` (because `x
   * :: A` to begin with), but if this returns `false` it doesn't reduce `x` to
   * `never` (which would otherwise happen with `isMarked()`).
   */
  public isMarkedSubtype(x: A): boolean {
    return this.isMarked(x);
  }
}
