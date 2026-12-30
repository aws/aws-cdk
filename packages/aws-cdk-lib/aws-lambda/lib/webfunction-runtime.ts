import { RuntimeFamily } from './runtime';
import { Token } from '../../core';

/**
 * Runtime environment for WebFunction
 */
export class WebFunctionRuntime {
  /**
   * Node.js 24.x runtime
   */
  public static readonly NODEJS_24_X = new WebFunctionRuntime('nodejs24.x', RuntimeFamily.NODEJS);

  /**
   * Node.js 26.x runtime
   */
  public static readonly NODEJS_26_X = new WebFunctionRuntime('nodejs26.x', RuntimeFamily.NODEJS);

  /**
   * The latest NodeJS version currently available in ALL regions (not necessarily the latest NodeJS version
   * available in YOUR region).
   *
   * This value changes as new Node.js runtimes become available; it currently resolves to
   * Node.js 26.x. The runtime is part of a revision's build configuration, so when an
   * upgrade of the CDK library moves this to a newer runtime, the next deployment creates a
   * new revision on it and shifts the endpoint's traffic there — without any change to your
   * code. Use a specific version such as `NODEJS_26_X` to control when that happens.
   */
  public static readonly NODEJS_LATEST = new WebFunctionRuntime('nodejs26.x', RuntimeFamily.NODEJS);

  /**
   * Python 3.15 runtime.
   *
   * This runtime is in public preview for Lambda Web Functions. Preview runtimes are not covered by
   * the Lambda SLA or Technical Support, should not be used for production workloads, and may still
   * receive breaking changes.
   */
  public static readonly PYTHON_3_15 = new WebFunctionRuntime('python3.15', RuntimeFamily.PYTHON);

  /**
   * Use a custom runtime string not yet supported by the CDK.
   *
   * This allows customers to use a newly released runtime without waiting
   * for a CDK library update.
   *
   * @param name - The runtime identifier (e.g. 'nodejs26.x')
   * @param family - Optional runtime family; inferred from `name` when omitted and `name` is not an unresolved token
   */
  public static of(name: string, family?: RuntimeFamily): WebFunctionRuntime {
    let resolvedFamily = family;
    if (resolvedFamily === undefined && !Token.isUnresolved(name)) {
      if (name.startsWith('nodejs')) {
        resolvedFamily = RuntimeFamily.NODEJS;
      } else if (name.startsWith('python')) {
        resolvedFamily = RuntimeFamily.PYTHON;
      } else {
        resolvedFamily = RuntimeFamily.OTHER;
      }
    }
    return new WebFunctionRuntime(name, resolvedFamily);
  }

  /**
   * The name of this runtime, as expected by the WebFunction resource.
   */
  public readonly name: string;

  /**
   * The runtime family, if known at synthesis time.
   */
  public readonly family?: RuntimeFamily;

  private constructor(name: string, family?: RuntimeFamily) {
    this.name = name;
    this.family = family;
  }

  /**
   * Returns the runtime name
   */
  public toString(): string {
    return this.name;
  }
}
