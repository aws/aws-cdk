import { Match, Template } from '../../assertions';
import * as ecs from '../../aws-ecs';
import { CfnParameter, Size, Stack } from '../../core';
import type { ConsumableResourceRequirement } from '../lib';
import {
  CfnConsumableResource,
  ConsumableResource,
  EcsEc2ContainerDefinition,
  EcsFargateContainerDefinition,
  EcsJobDefinition,
  EksContainerDefinition,
  EksJobDefinition,
  MultiNodeJobDefinition,
} from '../lib';

const IMPORTED_ARN = 'arn:aws:batch:us-east-1:123456789012:consumable-resource/imported';

const image = ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample');

let stack: Stack;

beforeEach(() => {
  stack = new Stack();
});

function ec2Container(id: string) {
  return new EcsEc2ContainerDefinition(stack, id, { image, cpu: 256, memory: Size.mebibytes(2048) });
}

function fargateContainer(id: string) {
  return new EcsFargateContainerDefinition(stack, id, { image, cpu: 1, memory: Size.mebibytes(2048) });
}

function importedRequirements(count: number): ConsumableResourceRequirement[] {
  return Array.from({ length: count }, (_, i) => ({
    consumableResource: ConsumableResource.fromConsumableResourceArn(stack, `Imported${i}`, `${IMPORTED_ARN}-${i}`),
    quantity: i,
  }));
}

describe.each<[string, (consumableResources?: ConsumableResourceRequirement[]) => void]>([
  ['EcsJobDefinition on EC2', (consumableResources) => {
    new EcsJobDefinition(stack, 'JobDefn', { container: ec2Container('Container'), consumableResources });
  }],
  ['EcsJobDefinition on Fargate', (consumableResources) => {
    new EcsJobDefinition(stack, 'JobDefn', { container: fargateContainer('Container'), consumableResources });
  }],
  ['EksJobDefinition', (consumableResources) => {
    new EksJobDefinition(stack, 'JobDefn', {
      container: new EksContainerDefinition(stack, 'Container', { image }),
      consumableResources,
    });
  }],
])('consumableResources of %s', (_, createJobDefinition) => {
  test('renders the ARN and quantity of every required resource', () => {
    // GIVEN
    const license = new ConsumableResource(stack, 'License', { totalQuantity: 10 });
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);

    // WHEN
    createJobDefinition([
      { consumableResource: license, quantity: 2 },
      { consumableResource: imported, quantity: 1 },
    ]);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: {
        ConsumableResourceList: [
          { ConsumableResource: stack.resolve(license.consumableResourceArn), Quantity: 2 },
          { ConsumableResource: IMPORTED_ARN, Quantity: 1 },
        ],
      },
    });
  });

  test('accepts an L1 consumable resource', () => {
    // GIVEN
    const cfnResource = new CfnConsumableResource(stack, 'CfnResource', { resourceType: 'REPLENISHABLE', totalQuantity: 10 });

    // WHEN
    createJobDefinition([{ consumableResource: cfnResource, quantity: 1 }]);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: {
        ConsumableResourceList: [{ ConsumableResource: { Ref: 'CfnResource' }, Quantity: 1 }],
      },
    });
  });

  test('accepts a tokenized quantity', () => {
    // GIVEN
    const quantity = new CfnParameter(stack, 'Quantity', { type: 'Number' });
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);

    // WHEN
    createJobDefinition([{ consumableResource: imported, quantity: quantity.valueAsNumber }]);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: {
        ConsumableResourceList: [{ ConsumableResource: IMPORTED_ARN, Quantity: { Ref: 'Quantity' } }],
      },
    });
  });

  test.each([undefined, []])('is omitted from the template when set to %p', (consumableResources) => {
    // WHEN
    createJobDefinition(consumableResources);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: Match.absent(),
    });
  });

  test.each([-1, 1.5, NaN])('fails for invalid quantity %d', (quantity) => {
    // GIVEN
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);

    // THEN
    expect(() => createJobDefinition([{ consumableResource: imported, quantity }]))
      .toThrow(`quantity of the required consumable resource "Default/Imported" must be a non-negative integer, got ${quantity}`);
  });

  test('accepts a quantity of 0 and the maximum of 5 resources', () => {
    // GIVEN
    const requirements = importedRequirements(5);

    // WHEN
    createJobDefinition(requirements);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: {
        ConsumableResourceList: [0, 1, 2, 3, 4].map((i) => ({ ConsumableResource: `${IMPORTED_ARN}-${i}`, Quantity: i })),
      },
    });
  });

  test('fails for more than 5 resources', () => {
    expect(() => createJobDefinition(importedRequirements(6)))
      .toThrow('at most 5 consumable resources can be required, got 6');
  });

  test('fails when the same resource is required twice', () => {
    // GIVEN
    const license = new ConsumableResource(stack, 'License', { totalQuantity: 10 });

    // THEN
    expect(() => createJobDefinition([
      { consumableResource: license, quantity: 1 },
      { consumableResource: license, quantity: 2 },
    ])).toThrow('each consumable resource can only be required once, got a duplicate of "Default/License"');
  });

  test('fails when the same ARN is imported and required twice', () => {
    // GIVEN
    const first = ConsumableResource.fromConsumableResourceArn(stack, 'First', IMPORTED_ARN);
    const second = ConsumableResource.fromConsumableResourceArn(stack, 'Second', IMPORTED_ARN);

    // THEN
    expect(() => createJobDefinition([
      { consumableResource: first, quantity: 1 },
      { consumableResource: second, quantity: 2 },
    ])).toThrow('got a duplicate of "Default/Second"');
  });
});

describe('consumableResources of a MultiNodeJobDefinition node range', () => {
  test('the same resource can be required by several node ranges', () => {
    // GIVEN
    const license = new ConsumableResource(stack, 'License', { totalQuantity: 10 });
    const consumableResources = [{ consumableResource: license, quantity: 1 }];

    // WHEN
    new MultiNodeJobDefinition(stack, 'JobDefn', {
      containers: [
        { startNode: 0, endNode: 0, container: ec2Container('Main'), consumableResources },
        { startNode: 1, endNode: 3, container: ec2Container('Workers'), consumableResources },
      ],
    });

    // THEN
    const expected = {
      ConsumableResourceProperties: {
        ConsumableResourceList: [{ ConsumableResource: stack.resolve(license.consumableResourceArn), Quantity: 1 }],
      },
    };
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      NodeProperties: { NodeRangeProperties: [expected, expected] },
    });
  });

  test('renders on the node range that requires them', () => {
    // GIVEN
    const license = new ConsumableResource(stack, 'License', { totalQuantity: 10 });
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);

    // WHEN
    const jobDefinition = new MultiNodeJobDefinition(stack, 'JobDefn', {
      containers: [
        { startNode: 0, endNode: 0, container: ec2Container('Main'), consumableResources: [{ consumableResource: license, quantity: 2 }] },
        { startNode: 1, endNode: 3, container: ec2Container('Workers') },
      ],
    });
    jobDefinition.addContainer({
      startNode: 4,
      endNode: 5,
      container: ec2Container('Added'),
      consumableResources: [{ consumableResource: imported, quantity: 1 }],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      ConsumableResourceProperties: Match.absent(),
      NodeProperties: {
        NodeRangeProperties: [
          {
            TargetNodes: '0:0',
            ConsumableResourceProperties: {
              ConsumableResourceList: [{ ConsumableResource: stack.resolve(license.consumableResourceArn), Quantity: 2 }],
            },
          },
          {
            TargetNodes: '1:3',
            ConsumableResourceProperties: Match.absent(),
          },
          {
            TargetNodes: '4:5',
            ConsumableResourceProperties: {
              ConsumableResourceList: [{ ConsumableResource: IMPORTED_ARN, Quantity: 1 }],
            },
          },
        ],
      },
    });
  });

  test.each([-1, 1.5, NaN])('fails for invalid quantity %d', (quantity) => {
    // GIVEN
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);
    const container = {
      startNode: 0,
      endNode: 1,
      container: ec2Container('Container'),
      consumableResources: [{ consumableResource: imported, quantity }],
    };
    const message = `quantity of the required consumable resource "Default/Imported" must be a non-negative integer, got ${quantity}`;

    // THEN
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn1', { containers: [container] })).toThrow(message);
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn2').addContainer(container)).toThrow(message);
  });

  test('fails for more than 5 resources in a node range', () => {
    // GIVEN
    const container = {
      startNode: 0,
      endNode: 1,
      container: ec2Container('Container'),
      consumableResources: importedRequirements(6),
    };
    const message = 'at most 5 consumable resources can be required, got 6';

    // THEN
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn1', { containers: [container] })).toThrow(message);
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn2').addContainer(container)).toThrow(message);
  });

  test('fails when the same resource is required twice in a node range', () => {
    // GIVEN
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);
    const container = {
      startNode: 0,
      endNode: 1,
      container: ec2Container('Container'),
      consumableResources: [{ consumableResource: imported, quantity: 1 }, { consumableResource: imported, quantity: 2 }],
    };
    const message = 'each consumable resource can only be required once, got a duplicate of "Default/Imported"';

    // THEN
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn1', { containers: [container] })).toThrow(message);
    expect(() => new MultiNodeJobDefinition(stack, 'JobDefn2').addContainer(container)).toThrow(message);
  });

  test('fails for invalid consumable resources in a container that is added through the containers getter', () => {
    // GIVEN
    const imported = ConsumableResource.fromConsumableResourceArn(stack, 'Imported', IMPORTED_ARN);
    const jobDefinition = new MultiNodeJobDefinition(stack, 'JobDefn', {
      containers: [{ startNode: 0, endNode: 0, container: ec2Container('Main') }],
    });

    // WHEN
    jobDefinition.containers.push({
      startNode: 1,
      endNode: 3,
      container: ec2Container('Workers'),
      consumableResources: [{ consumableResource: imported, quantity: -1 }, { consumableResource: imported, quantity: 1 }],
    });

    // THEN
    expect(jobDefinition.node.validate()).toEqual([
      'node range 1:3: quantity of the required consumable resource "Default/Imported" must be a non-negative integer, got -1',
      'node range 1:3: each consumable resource can only be required once, got a duplicate of "Default/Imported"; combine the quantities instead',
    ]);
  });

  test('the maximum of 5 resources applies to each node range', () => {
    // GIVEN
    const requirements = importedRequirements(10);

    // WHEN
    new MultiNodeJobDefinition(stack, 'JobDefn', {
      containers: [
        { startNode: 0, endNode: 0, container: ec2Container('Main'), consumableResources: requirements.slice(0, 5) },
        { startNode: 1, endNode: 3, container: ec2Container('Workers'), consumableResources: requirements.slice(5) },
      ],
    });

    // THEN
    const expected = (offset: number) => ({
      ConsumableResourceProperties: {
        ConsumableResourceList: [0, 1, 2, 3, 4].map((i) => ({ ConsumableResource: `${IMPORTED_ARN}-${offset + i}`, Quantity: offset + i })),
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::JobDefinition', {
      NodeProperties: { NodeRangeProperties: [expected(0), expected(5)] },
    });
  });
});
