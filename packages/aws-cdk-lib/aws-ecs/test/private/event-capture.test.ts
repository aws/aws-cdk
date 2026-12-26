import { createHash } from 'crypto';
import { App, Aws, Lazy, PhysicalName, Stack, Token } from '../../../core';
import type { CfnCluster } from '../../lib';
import { Cluster } from '../../lib';
import {
  base58btc,
  consoleRuleName,
  eventCaptureLogGroupName,
  synthTimeClusterArn,
} from '../../lib/private/event-capture';

const REFERENCE_ARN = 'arn:aws:ecs:eu-west-1:123456789012:cluster/production';
const REFERENCE_RULE_NAME = 'EventsToLogs-produc-5RwrqALH6j17tcYiMaxhU1RTHexUxVZDQYDXJVkNNkXv';

function sha256(data: string): Uint8Array {
  return createHash('sha256').update(data).digest();
}

describe('eventCaptureLogGroupName', () => {
  test('returns the log group name used by the Amazon ECS console', () => {
    expect(eventCaptureLogGroupName('production')).toEqual('/aws/events/ecs/containerinsights/production/performance');
  });
});

describe('base58btc', () => {
  test.each([
    [[], ''],
    [[0], '1'],
    [[0, 0, 1], '112'],
  ])('encodes %j as %j', (bytes, expected) => {
    expect(base58btc(new Uint8Array(bytes))).toEqual(expected);
  });

  test('encodes the bytes of "Hello World!"', () => {
    expect(base58btc(new Uint8Array(Buffer.from('Hello World!', 'utf8')))).toEqual('2NEpo7TZRRrLZSi2U');
  });
});

describe('consoleRuleName', () => {
  test('matches the name computed by the Amazon ECS console', () => {
    expect(consoleRuleName(REFERENCE_ARN)).toEqual(REFERENCE_RULE_NAME);
  });

  test('hashes the JSON form of the ARN, including the double quotes', () => {
    const suffixWithQuotes = base58btc(sha256(JSON.stringify(REFERENCE_ARN)));
    const suffixWithoutQuotes = base58btc(sha256(REFERENCE_ARN));

    expect(REFERENCE_RULE_NAME.endsWith(`-${suffixWithQuotes}`)).toBe(true);
    expect(REFERENCE_RULE_NAME.endsWith(`-${suffixWithoutQuotes}`)).toBe(false);
  });

  test.each([1, 6, 7, 20, 255])('returns a valid rule name for a cluster name with %d characters', (n) => {
    const arn = `arn:aws:ecs:eu-west-1:123456789012:cluster/${'a'.repeat(n)}`;
    const suffix = base58btc(sha256(JSON.stringify(arn)));

    const name = consoleRuleName(arn);

    expect(name.length).toEqual(Math.min(64, 'EventsToLogs-'.length + n + 1 + suffix.length));
    expect(name).toMatch(/^[.\-_A-Za-z0-9]+$/);
    expect(name.startsWith('EventsToLogs-')).toBe(true);
    expect(name.endsWith(`-${suffix}`)).toBe(true);
  });
});

describe('synthTimeClusterArn', () => {
  const account = '123456789012';

  test('returns the ARN and partition for a known region', () => {
    expect(synthTimeClusterArn({ clusterName: 'production', account, region: 'eu-west-1' })).toEqual({
      arn: REFERENCE_ARN,
      partition: 'aws',
    });
  });

  test('returns the aws-cn partition for a China region', () => {
    expect(synthTimeClusterArn({ clusterName: 'production', account, region: 'cn-north-1' })).toEqual({
      arn: 'arn:aws-cn:ecs:cn-north-1:123456789012:cluster/production',
      partition: 'aws-cn',
    });
  });

  test.each([
    ['cluster name is undefined', { clusterName: undefined, account, region: 'eu-west-1' }],
    ['cluster name is a lazy token', { clusterName: Lazy.string({ produce: () => 'production' }), account, region: 'eu-west-1' }],
    ['cluster name is an encoded token', { clusterName: Token.asString({ resolve: () => 'production' }), account, region: 'eu-west-1' }],
    ['account is undefined', { clusterName: 'production', account: undefined, region: 'eu-west-1' }],
    ['account is a token', { clusterName: 'production', account: Aws.ACCOUNT_ID, region: 'eu-west-1' }],
    ['region is undefined', { clusterName: 'production', account, region: undefined }],
    ['region is a token', { clusterName: 'production', account, region: Aws.REGION }],
    ['region is unknown to RegionInfo', { clusterName: 'production', account, region: 'test-region' }],
  ])('returns undefined if %s', (_, parts) => {
    expect(synthTimeClusterArn(parts)).toBeUndefined();
  });

  test('returns undefined for a cluster name generated with PhysicalName.GENERATE_IF_NEEDED', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack', { env: { account, region: 'eu-west-1' } });
    const cluster = new Cluster(stack, 'Cluster', { clusterName: PhysicalName.GENERATE_IF_NEEDED });
    const cfnCluster = cluster.node.defaultChild as CfnCluster;

    expect(Token.isUnresolved(cfnCluster.clusterName)).toBe(true);
    expect(synthTimeClusterArn({
      clusterName: cfnCluster.clusterName,
      account: stack.account,
      region: stack.region,
    })).toBeUndefined();
  });
});
