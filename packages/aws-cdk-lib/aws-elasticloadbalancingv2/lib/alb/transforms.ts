import { UnscopedValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/private/literal-string';
import type { CfnListenerRule } from '../elasticloadbalancingv2.generated';

/**
 * A rewrite of a listener rule transform: a regex to match and its replacement
 *
 * @see https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_RewriteConfig.html
 */
export interface RewriteConfig {
  /**
   * The regex pattern to match
   */
  readonly regex: string;
  /**
   * The string to replace the matched pattern
   */
  readonly replace: string;
}

/**
 * Listener rule transforms
 */
export abstract class ListenerTransform {
  /**
   * Create a host header rewrite transform
   *
   * @param rewrites The host header rewrites. Currently exactly one rewrite must be specified.
   */
  public static hostHeaderRewrite(rewrites: RewriteConfig[]): ListenerTransform {
    return new HostHeaderRewriteTransform(rewrites);
  }

  /**
   * Create a URL rewrite transform
   *
   * @param rewrites The URL rewrites. Currently exactly one rewrite must be specified.
   */
  public static urlRewrite(rewrites: RewriteConfig[]): ListenerTransform {
    return new UrlRewriteTransform(rewrites);
  }

  /**
   * Render this transform to its CloudFormation representation.
   *
   * @internal
   */
  public abstract _render(): CfnListenerRule.TransformProperty;
}

/**
 * Validate the rewrites of a transform
 */
function validateRewrites(rewrites: RewriteConfig[]): void {
  if (rewrites.length !== 1) {
    throw new UnscopedValidationError(lit`RewriteCount`, `Exactly one rewrite must be specified, got ${rewrites.length}`);
  }

  rewrites.forEach((rewrite, index) => {
    if (!rewrite.regex) {
      throw new UnscopedValidationError(lit`EmptyRegex`, `Rewrite at index ${index}: regex cannot be empty`);
    }
    if (!rewrite.replace) {
      throw new UnscopedValidationError(lit`EmptyReplace`, `Rewrite at index ${index}: replace cannot be empty`);
    }
  });
}

function renderRewrites(rewrites: RewriteConfig[]) {
  return rewrites.map(rewrite => ({
    regex: rewrite.regex,
    replace: rewrite.replace,
  }));
}

/**
 * Host header rewrite transform of the listener rule
 */
class HostHeaderRewriteTransform extends ListenerTransform {
  constructor(private readonly rewrites: RewriteConfig[]) {
    super();
    validateRewrites(rewrites);
  }

  public _render(): CfnListenerRule.TransformProperty {
    return {
      type: 'host-header-rewrite',
      hostHeaderRewriteConfig: {
        rewrites: renderRewrites(this.rewrites),
      },
    };
  }
}

/**
 * URL rewrite transform of the listener rule
 */
class UrlRewriteTransform extends ListenerTransform {
  constructor(private readonly rewrites: RewriteConfig[]) {
    super();
    validateRewrites(rewrites);
  }

  public _render(): CfnListenerRule.TransformProperty {
    return {
      type: 'url-rewrite',
      urlRewriteConfig: {
        rewrites: renderRewrites(this.rewrites),
      },
    };
  }
}
