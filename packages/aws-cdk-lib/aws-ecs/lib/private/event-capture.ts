// Shared definition with packages/@aws-cdk/custom-resource-handlers/lib/aws-ecs/event-capture-rule-name-handler/index.ts
//
// The Amazon ECS console only shows the "Event history" tab of a cluster if an
// EventBridge rule with a name derived from the cluster ARN exists. This naming
// is not documented by AWS. The algorithm below reproduces it and must stay in
// sync with the Lambda handler that computes the same name during deployment.

import { createHash } from 'crypto';
import { Token, UnscopedValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { RegionInfo } from '../../../region-info';

/**
 * The Bitcoin base58 alphabet (no 0, O, I and l).
 */
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * The maximum length of an EventBridge rule name.
 */
const RULE_NAME_MAX_LENGTH = 64;

const RULE_NAME_PREFIX = 'EventsToLogs-';
const CLUSTER_ARN_SEPARATOR = ':cluster/';

/**
 * The name of the log group that the Amazon ECS console uses for event capture.
 */
export function eventCaptureLogGroupName(clusterName: string): string {
  return `/aws/events/ecs/containerinsights/${clusterName}/performance`;
}

/**
 * Encodes bytes as base58btc.
 *
 * Leading zero bytes become leading '1' characters.
 */
export function base58btc(data: Uint8Array): string {
  let leadingZeros = 0;
  while (leadingZeros < data.length && data[leadingZeros] === 0) {
    leadingZeros++;
  }

  let value = BigInt(0);
  for (const byte of data) {
    value = value * BigInt(256) + BigInt(byte);
  }

  const base = BigInt(58);
  let encoded = '';
  while (value > BigInt(0)) {
    encoded = BASE58_ALPHABET[Number(value % base)] + encoded;
    value = value / base;
  }

  return BASE58_ALPHABET[0].repeat(leadingZeros) + encoded;
}

/**
 * Computes the name that the Amazon ECS console expects for the event capture
 * rule of a cluster.
 *
 * The cluster name is everything after the first `:cluster/` of the ARN. The
 * suffix is the base58btc-encoded SHA-256 hash of the JSON form of the ARN,
 * that is the ARN including the surrounding double quotes.
 *
 * @param clusterArn - the full, resolved ARN of the cluster
 */
export function consoleRuleName(clusterArn: string): string {
  const separatorIndex = clusterArn.indexOf(CLUSTER_ARN_SEPARATOR);
  const clusterName = separatorIndex >= 0
    ? clusterArn.slice(separatorIndex + CLUSTER_ARN_SEPARATOR.length)
    : '';

  // Not a password hash: this derives the EventBridge rule name that the Amazon ECS
  // console looks for from the public cluster ARN. SHA-256 is fixed by the console's
  // naming scheme; a slow password hash would produce a different name.
  const hash = createHash('sha256').update(JSON.stringify(clusterArn)).digest();
  const suffix = base58btc(hash);
  const prefix = `${RULE_NAME_PREFIX}${clusterName}`.slice(0, RULE_NAME_MAX_LENGTH - suffix.length - 1);
  const name = `${prefix}-${suffix}`;

  if (name.length > RULE_NAME_MAX_LENGTH) {
    // Cannot happen: a SHA-256 hash encodes to at most 44 base58 characters.
    throw new UnscopedValidationError(lit`EventCaptureRuleNameTooLong`, `internal error: computed event capture rule name ${JSON.stringify(name)} is longer than ${RULE_NAME_MAX_LENGTH} characters`);
  }

  return name;
}

/**
 * The parts of a cluster ARN as known at synthesis time.
 */
export interface ClusterArnParts {
  readonly clusterName?: string;
  readonly account?: string;
  readonly region?: string;
}

/**
 * A cluster ARN that is fully known at synthesis time.
 */
export interface SynthTimeClusterArn {
  /**
   * The full cluster ARN.
   */
  readonly arn: string;

  /**
   * The partition of the region, e.g. `aws` or `aws-cn`.
   */
  readonly partition: string;
}

/**
 * Builds the cluster ARN at synthesis time, if all of its parts are known.
 *
 * Returns `undefined` if the cluster name, account or region is missing or a
 * token, or if the partition of the region is not known to `RegionInfo`
 * (for example `test-region`). The partition is taken from `RegionInfo`, not
 * from `Stack.partition`, because the latter may be a token depending on
 * feature flags.
 */
export function synthTimeClusterArn(parts: ClusterArnParts): SynthTimeClusterArn | undefined {
  const { clusterName, account, region } = parts;
  if (clusterName === undefined || account === undefined || region === undefined) {
    return undefined;
  }
  if (Token.isUnresolved(clusterName) || Token.isUnresolved(account) || Token.isUnresolved(region)) {
    return undefined;
  }

  const partition = RegionInfo.get(region).partition;
  if (partition === undefined) {
    return undefined;
  }

  return {
    arn: `arn:${partition}:ecs:${region}:${account}${CLUSTER_ARN_SEPARATOR}${clusterName}`,
    partition,
  };
}
