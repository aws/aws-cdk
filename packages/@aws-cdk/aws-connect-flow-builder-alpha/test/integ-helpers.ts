import type { IApiCall, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { ExpectedResult } from '@aws-cdk/integ-tests-alpha';
import type { Stack } from 'aws-cdk-lib';
import { Fn } from 'aws-cdk-lib';
import { CfnInstance } from 'aws-cdk-lib/aws-connect';

/**
 * Shared pieces of the flow builder's integration tests.
 *
 * Each test creates its own Connect Customer instance, so that it doesn't depend on one
 * that happens to exist in the testing account, deploys its flows onto it, and
 * reads them back from the service.
 */

/**
 * A Connect Customer instance for one integration test. The alias is unique across all
 * of Connect Customer, so it carries the test's name and the account.
 */
export function testInstance(stack: Stack, name: string): CfnInstance {
  return new CfnInstance(stack, 'Instance', {
    identityManagementType: 'CONNECT_MANAGED',
    attributes: { inboundCalls: true, outboundCalls: false },
    instanceAlias: `cdk-integ-${name}-${stack.account}`,
  });
}

/**
 * The trailing id of a flow, flow module or instance ARN, which the Connect Customer
 * API takes rather than the ARN itself.
 */
export function idOf(arn: string): string {
  return Fn.select(1, Fn.split('/', Fn.select(5, Fn.split(':', arn))));
}

/**
 * The id of a flow or flow module from its ARN.
 */
export function flowIdOf(arn: string): string {
  return Fn.select(3, Fn.split('/', arn));
}

/**
 * The position of the action `identifier` in rendered flow content, for
 * assertions on `Content.Actions.<n>`.
 */
export function actionIndex(stack: Stack, content: string, identifier: string): number {
  const resolved = stack.resolve(content);
  // Content that refers to a resource in the same app resolves to an Fn::Join;
  // the references are inside JSON strings, so a placeholder keeps it parseable.
  const json: string = typeof resolved === 'string'
    ? resolved
    : resolved['Fn::Join'][1].map((part: unknown) => (typeof part === 'string' ? part : 'REF')).join('');
  const actions: Array<{ Identifier: string }> = JSON.parse(json).Actions;
  const index = actions.findIndex((a) => a.Identifier === identifier);
  if (index < 0) {
    throw new Error(`no action ${identifier} in the rendered content`);
  }
  return index;
}

/**
 * Asserts values in Connect Customer describe responses, one path per call.
 *
 * One path per call keeps each assertion's response small, since the whole response
 * carries the flow content and exceeds what a custom resource can return. The
 * calls run one after another because Connect Customer throttles describe calls made
 * all at once.
 */
export class ConnectAssertions {
  private previous?: IApiCall;

  constructor(private readonly integ: IntegTest) {}

  /**
   * Assert that the value at each path in the response of `api` matches its
   * regular expression.
   */
  public paths(api: string, parameters: { [key: string]: unknown }, checks: { [path: string]: string }): void {
    for (const [path, pattern] of Object.entries(checks)) {
      const call = this.integ.assertions.awsApiCall('Connect', api, parameters)
        .assertAtPath(path, ExpectedResult.stringLikeRegexp(pattern));
      this.previous?.next(call);
      this.previous = call;
    }
  }
}
