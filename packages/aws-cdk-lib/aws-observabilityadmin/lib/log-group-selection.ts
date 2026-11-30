import type { Construct } from 'constructs';
import type { ILogGroupRef } from '../../aws-logs';
import * as cdk from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * A set of log groups, for the `logGroups` and `excludeLogGroups` props of a dataset integration.
 *
 * A selection only shapes the identity policy of the integration's execution role: the
 * integration forwards the log groups that the role may call `logs:IntegrateWithDataset` on.
 */
export class LogGroupSelection {
  /**
   * Every log group in the account.
   *
   * An integration forwards only the log groups in its own Region.
   */
  public static all(): LogGroupSelection {
    return new LogGroupSelection(SelectionKind.ALL, [], []);
  }

  /**
   * These log groups.
   *
   * They must be in the account and Region of the dataset integration's stack.
   *
   * @param logGroups the log groups, at least one
   */
  public static fromLogGroups(logGroups: ILogGroupRef[]): LogGroupSelection {
    if (logGroups.length === 0) {
      throw new cdk.UnscopedValidationError(lit`EmptyLogGroupSelection`, 'LogGroupSelection.fromLogGroups() needs at least one log group; use LogGroupSelection.all() to select every log group');
    }
    return new LogGroupSelection(SelectionKind.LOG_GROUPS, logGroups, []);
  }

  /**
   * Log groups whose names start with one of these prefixes.
   *
   * @param prefixes the name prefixes, at least one, none of them empty. Each prefix may be a token,
   * but the list itself must not be.
   */
  public static fromNamePrefixes(prefixes: string[]): LogGroupSelection {
    if (cdk.Token.isUnresolved(prefixes)) {
      throw new cdk.UnscopedValidationError(lit`UnresolvedLogGroupNamePrefixList`, 'LogGroupSelection.fromNamePrefixes() needs a list of prefixes known at synthesis time, because each prefix becomes its own ARN in the execution role policy; pass the prefixes as separate strings');
    }
    if (prefixes.length === 0) {
      throw new cdk.UnscopedValidationError(lit`EmptyLogGroupSelection`, 'LogGroupSelection.fromNamePrefixes() needs at least one prefix; use LogGroupSelection.all() to select every log group');
    }
    for (const prefix of prefixes) {
      if (!cdk.Token.isUnresolved(prefix) && prefix.length === 0) {
        throw new cdk.UnscopedValidationError(lit`EmptyLogGroupNamePrefix`, `LogGroupSelection.fromNamePrefixes() got an empty prefix in ${JSON.stringify(prefixes)}; an empty prefix matches every log group, use LogGroupSelection.all() instead`);
      }
    }
    return new LogGroupSelection(SelectionKind.NAME_PREFIXES, [], prefixes);
  }

  private constructor(
    private readonly kind: SelectionKind,
    private readonly logGroups: ILogGroupRef[],
    private readonly prefixes: string[],
  ) {}

  /**
   * Whether this selection is `LogGroupSelection.all()`.
   *
   * @internal
   */
  public get _isAll(): boolean {
    return this.kind === SelectionKind.ALL;
  }

  /**
   * The log group ARNs that an allow statement names for this selection.
   *
   * @internal
   */
  public _allowArns(scope: Construct): string[] {
    switch (this.kind) {
      case SelectionKind.ALL:
        return [logGroupArn(scope, '*')];
      case SelectionKind.LOG_GROUPS:
        return this.logGroupNames(scope).map((name) => logGroupArn(scope, name));
      case SelectionKind.NAME_PREFIXES:
        return this.prefixes.map((prefix) => logGroupArn(scope, `${prefix}*`));
    }
  }

  /**
   * The log group ARNs that a deny statement names for this selection.
   *
   * Log group ARNs exist in two forms, with and without a trailing `:*`, and a deny that names
   * only one form leaves the other allowed by a broader statement, so a deny names both.
   *
   * @internal
   */
  public _denyArns(scope: Construct): string[] {
    if (this.kind === SelectionKind.LOG_GROUPS) {
      return this.logGroupNames(scope).flatMap((name) => [logGroupArn(scope, name), logGroupArn(scope, `${name}:*`)]);
    }
    return this._allowArns(scope);
  }

  private logGroupNames(scope: Construct): string[] {
    const stack = cdk.Stack.of(scope);
    return this.logGroups.map((logGroup) => {
      const env = logGroup.env;
      if (isDifferent(env.account, stack.account) || isDifferent(env.region, stack.region)) {
        throw new cdk.ValidationError(lit`LogGroupOutsideIntegrationEnvironment`,
          `log group ${logGroup.node.path} is in account ${JSON.stringify(env.account)} and Region ${JSON.stringify(env.region)}, but a dataset integration only forwards log groups of its own account ${JSON.stringify(stack.account)} and Region ${JSON.stringify(stack.region)}`,
          scope);
      }
      return logGroup.logGroupRef.logGroupName;
    });
  }
}

enum SelectionKind {
  ALL = 'ALL',
  LOG_GROUPS = 'LOG_GROUPS',
  NAME_PREFIXES = 'NAME_PREFIXES',
}

function logGroupArn(scope: Construct, resourceName: string): string {
  return cdk.Stack.of(scope).formatArn({
    service: 'logs',
    region: '*',
    resource: 'log-group',
    resourceName,
    arnFormat: cdk.ArnFormat.COLON_RESOURCE_NAME,
  });
}

function isDifferent(a: string, b: string): boolean {
  return !cdk.Token.isUnresolved(a) && !cdk.Token.isUnresolved(b) && a !== b;
}
