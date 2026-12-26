import { createHash } from 'crypto';
import { makeHandler } from '../../nodejs-entrypoint';

/**
 * Computes the name that the Amazon ECS console expects for the EventBridge rule
 * of a cluster's event capture. The console only shows the "Event history" tab if
 * a rule with exactly this name exists. CloudFormation cannot compute the hash, so
 * this handler computes it during deployment when the cluster ARN is not known at
 * synthesis time.
 *
 * Properties: `ClusterArn`. Attributes: `RuleName`.
 *
 * The handler makes no AWS API calls.
 */
export const handler = makeHandler(onEvent);

export async function onEvent(event: AWSLambda.CloudFormationCustomResourceEvent) {
  switch (event.RequestType) {
    case 'Create':
    case 'Update': {
      const ruleName = consoleRuleName(event.ResourceProperties?.ClusterArn);
      return { PhysicalResourceId: ruleName, Data: { RuleName: ruleName } };
    }
    case 'Delete':
      // nothing real is managed, so there is nothing to delete
      return;
  }
}

// Shared definition with packages/aws-cdk-lib/aws-ecs/lib/private/event-capture.ts
// The algorithm must stay identical in both places, see the reference vectors in the tests.

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Maximum length of an EventBridge rule name */
const RULE_NAME_MAX_LENGTH = 64;

const CLUSTER_ARN_PREFIX = /^arn:[^:]+:ecs:/;
const CLUSTER_RESOURCE_MARKER = ':cluster/';

/**
 * Encodes bytes as base58btc. Leading zero bytes become leading '1' characters.
 */
export function base58btc(data: Uint8Array): string {
  let number = 0n;
  for (const byte of data) {
    number = number * 256n + BigInt(byte);
  }

  let encoded = '';
  while (number > 0n) {
    const remainder = Number(number % 58n);
    number = number / 58n;
    encoded = BASE58_ALPHABET[remainder] + encoded;
  }

  let leadingZeros = 0;
  while (leadingZeros < data.length && data[leadingZeros] === 0) {
    leadingZeros++;
  }
  return BASE58_ALPHABET[0].repeat(leadingZeros) + encoded;
}

/**
 * Computes the name the Amazon ECS console uses for the event capture rule of a cluster.
 *
 * Any partition is accepted, so that the result is the same as the synthesis-time computation.
 */
export function consoleRuleName(clusterArn: unknown): string {
  if (typeof clusterArn !== 'string' || !CLUSTER_ARN_PREFIX.test(clusterArn)) {
    throw new Error(`ClusterArn must be an Amazon ECS ARN starting with "arn:<partition>:ecs:", got ${JSON.stringify(clusterArn)}`);
  }
  const markerIndex = clusterArn.indexOf(CLUSTER_RESOURCE_MARKER);
  if (markerIndex === -1) {
    throw new Error(`ClusterArn must be an Amazon ECS cluster ARN containing "${CLUSTER_RESOURCE_MARKER}", got ${JSON.stringify(clusterArn)}`);
  }
  const clusterName = clusterArn.slice(markerIndex + CLUSTER_RESOURCE_MARKER.length);
  if (clusterName.length === 0) {
    throw new Error(`ClusterArn must contain a cluster name after "${CLUSTER_RESOURCE_MARKER}", got ${JSON.stringify(clusterArn)}`);
  }

  // the console hashes the JSON form of the ARN, i.e. including the quotes
  // Not a password hash: this derives the EventBridge rule name that the Amazon ECS
  // console looks for from the public cluster ARN. SHA-256 is fixed by the console's
  // naming scheme; a slow password hash would produce a different name.
  const digest = createHash('sha256').update(JSON.stringify(clusterArn)).digest();
  const suffix = base58btc(digest);
  const prefix = `EventsToLogs-${clusterName}`.slice(0, RULE_NAME_MAX_LENGTH - suffix.length - 1);
  const name = `${prefix}-${suffix}`;

  if (name.length > RULE_NAME_MAX_LENGTH) {
    throw new Error(`Internal error: computed rule name ${JSON.stringify(name)} is longer than ${RULE_NAME_MAX_LENGTH} characters`);
  }
  return name;
}
