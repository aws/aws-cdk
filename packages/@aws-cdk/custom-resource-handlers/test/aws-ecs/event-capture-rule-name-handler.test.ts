import { createHash } from 'crypto';
import { base58btc, consoleRuleName, onEvent } from '../../lib/aws-ecs/event-capture-rule-name-handler';

// The reference vectors are shared with packages/aws-cdk-lib/aws-ecs/test/private/event-capture.test.ts
// Both implementations must produce the same results.
const REFERENCE_CLUSTER_ARN = 'arn:aws:ecs:eu-west-1:123456789012:cluster/production';
const REFERENCE_RULE_NAME = 'EventsToLogs-produc-5RwrqALH6j17tcYiMaxhU1RTHexUxVZDQYDXJVkNNkXv';

function sha256(data: string): Uint8Array {
  return createHash('sha256').update(data).digest();
}

describe('base58btc', () => {
  test.each([
    [[], ''],
    [[0], '1'],
    [[0, 0, 1], '112'],
  ])('encodes %j as %j', (bytes, expected) => {
    expect(base58btc(Uint8Array.from(bytes))).toEqual(expected);
  });

  test('encodes "Hello World!"', () => {
    expect(base58btc(Buffer.from('Hello World!', 'utf-8'))).toEqual('2NEpo7TZRRrLZSi2U');
  });
});

describe('consoleRuleName', () => {
  test('matches the reference value', () => {
    expect(consoleRuleName(REFERENCE_CLUSTER_ARN)).toEqual(REFERENCE_RULE_NAME);
  });

  test('keeps a short cluster name in full', () => {
    expect(consoleRuleName('arn:aws:ecs:eu-west-1:123456789012:cluster/a')).toMatch(/^EventsToLogs-a-[1-9A-HJ-NP-Za-km-z]+$/);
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

  test.each([
    'arn:aws-cn:ecs:cn-north-1:123456789012:cluster/production',
    'arn:aws-us-gov:ecs:us-gov-west-1:123456789012:cluster/production',
  ])('accepts any partition: %s', (clusterArn) => {
    const name = consoleRuleName(clusterArn);
    expect(name).toMatch(/^EventsToLogs-produc/);
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name).not.toEqual(REFERENCE_RULE_NAME);
  });

  test.each([
    [undefined],
    [123],
    [''],
    ['arn:aws:s3:::cluster/production'],
    ['production'],
  ])('fails for a value that is not an Amazon ECS ARN: %j', (clusterArn) => {
    expect(() => consoleRuleName(clusterArn)).toThrow(/ClusterArn must be an Amazon ECS ARN starting with "arn:<partition>:ecs:"/);
  });

  test('fails for an Amazon ECS ARN without ":cluster/"', () => {
    expect(() => consoleRuleName('arn:aws:ecs:eu-west-1:123456789012:service/production/web'))
      .toThrow(/ClusterArn must be an Amazon ECS cluster ARN containing ":cluster\/"/);
  });

  test('fails for a cluster ARN with an empty cluster name', () => {
    expect(() => consoleRuleName('arn:aws:ecs:eu-west-1:123456789012:cluster/'))
      .toThrow(/ClusterArn must contain a cluster name after ":cluster\/"/);
  });
});

describe('onEvent', () => {
  test('returns the rule name on create event', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
      RequestType: 'Create',
      ResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: REFERENCE_CLUSTER_ARN,
      },
    };

    // WHEN
    const response = await invokeHandler(event);

    // THEN
    expect(response).toEqual({
      PhysicalResourceId: REFERENCE_RULE_NAME,
      Data: { RuleName: REFERENCE_RULE_NAME },
    });
  });

  test('returns the rule name of the new cluster ARN on update event', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
      RequestType: 'Update',
      PhysicalResourceId: consoleRuleName('arn:aws:ecs:eu-west-1:123456789012:cluster/old'),
      ResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: REFERENCE_CLUSTER_ARN,
      },
      OldResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: 'arn:aws:ecs:eu-west-1:123456789012:cluster/old',
      },
    };

    // WHEN
    const response = await invokeHandler(event);

    // THEN
    expect(response).toEqual({
      PhysicalResourceId: REFERENCE_RULE_NAME,
      Data: { RuleName: REFERENCE_RULE_NAME },
    });
  });

  test('does nothing on delete event', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceDeleteEvent> = {
      RequestType: 'Delete',
      PhysicalResourceId: REFERENCE_RULE_NAME,
      ResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: REFERENCE_CLUSTER_ARN,
      },
    };

    // WHEN
    const response = await invokeHandler(event);

    // THEN
    expect(response).toBeUndefined();
  });

  test('does not validate the cluster ARN on delete event', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceDeleteEvent> = {
      RequestType: 'Delete',
      PhysicalResourceId: 'Foo',
      ResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: 'not-an-arn',
      },
    };

    // WHEN / THEN
    await expect(invokeHandler(event)).resolves.toBeUndefined();
  });

  test('fails on create event with an invalid cluster ARN', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
      RequestType: 'Create',
      ResourceProperties: {
        ServiceToken: 'Foo',
        ClusterArn: 'arn:aws:s3:::cluster/production',
      },
    };

    // WHEN / THEN
    await expect(invokeHandler(event)).rejects.toThrow(/ClusterArn must be an Amazon ECS ARN/);
  });

  test('fails on create event without a cluster ARN', async () => {
    // GIVEN
    const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
      RequestType: 'Create',
      ResourceProperties: {
        ServiceToken: 'Foo',
      },
    };

    // WHEN / THEN
    await expect(invokeHandler(event)).rejects.toThrow(/ClusterArn must be an Amazon ECS ARN/);
  });
});

// helper function to get around TypeScript expecting a complete event object,
// even though our tests only need some of the fields
async function invokeHandler(event: Partial<AWSLambda.CloudFormationCustomResourceEvent>) {
  return onEvent(event as AWSLambda.CloudFormationCustomResourceEvent);
}
