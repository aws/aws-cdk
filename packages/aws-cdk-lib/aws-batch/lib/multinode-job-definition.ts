import type { Construct } from 'constructs';
import { CfnJobDefinition } from './batch.generated';
import type { ConsumableResourceRequirement } from './consumable-resource';
import type { IEcsContainerDefinition } from './ecs-container-definition';
import { Compatibility } from './ecs-job-definition';
import type { IJobDefinition, JobDefinitionProps } from './job-definition-base';
import { baseJobDefinitionProperties, JobDefinitionBase } from './job-definition-base';
import { findConsumableResourceProblems, renderConsumableResourceProperties, validateConsumableResourceRequirements } from './private/consumable-resource-requirements';
import * as ec2 from '../../aws-ec2';
import { ArnFormat, Stack, Token } from '../../core';
import type { IArrayBox } from '../../core/lib/helpers-internal';
import { Box, memoizedGetter } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * Not a real instance type! Indicates that Batch will choose one it determines to be optimal
 * for the workload.
 */
export class OptimalInstanceType extends ec2.InstanceType {
  constructor() {
    // this is not a real instance type! Batch uses an `undefined` value to mean 'optimal',
    // which tells Batch to select the optimal instance type.
    super('optimal');
  }
}

interface IMultiNodeJobDefinition extends IJobDefinition {
  /**
   * The containers that this multinode job will run.
   *
   * @see https://aws.amazon.com/blogs/compute/building-a-tightly-coupled-molecular-dynamics-workflow-with-multi-node-parallel-jobs-in-aws-batch/
   */
  readonly containers: MultiNodeContainer[];

  /**
   * The instance type that this job definition will run
   *
   * @default - optimal instance, selected by Batch
   */
  readonly instanceType?: ec2.InstanceType;

  /**
   * The index of the main node in this job.
   * The main node is responsible for orchestration.
   *
   * @default 0
   */
  readonly mainNode?: number;

  /**
   * Whether to propagate tags from the JobDefinition
   * to the ECS task that Batch spawns
   *
   * @default false
   */
  readonly propagateTags?: boolean;

  /**
   * Add a container to this multinode job
   */
  addContainer(container: MultiNodeContainer): void;
}

/**
 * Runs the container on nodes [startNode, endNode]
 */
export interface MultiNodeContainer {
  /**
   * The index of the first node to run this container
   *
   * The container is run on all nodes in the range [startNode, endNode] (inclusive)
   */
  readonly startNode: number;

  /**
   * The index of the last node to run this container.
   *
   * The container is run on all nodes in the range [startNode, endNode] (inclusive)
   */
  readonly endNode: number;

  /**
   * The container that this node range will run
   */
  readonly container: IEcsContainerDefinition;

  /**
   * The consumable resources that are required by every node in this range
   *
   * A consumable resource is a counter that you define for anything a job depends
   * on, such as database connections, license tokens or API calls. AWS Batch
   * only starts the job once the requested quantity of every consumable resource
   * is available.
   *
   * The quantity counts per node: a range of 5 nodes that requires a quantity of 1
   * needs 5 units. You can require up to 5 different consumable resources per node
   * range.
   *
   * @see https://docs.aws.amazon.com/batch/latest/userguide/resource-aware-scheduling.html
   *
   * @default - no consumable resources are required
   */
  readonly consumableResources?: ConsumableResourceRequirement[];
}

/**
 * Props to configure a MultiNodeJobDefinition
 */
export interface MultiNodeJobDefinitionProps extends JobDefinitionProps {
  /**
   * The instance type that this job definition
   * will run.
   *
   * @default - optimal instance, selected by Batch
   */
  readonly instanceType?: ec2.InstanceType;

  /**
   * The containers that this multinode job will run.
   *
   * @see https://aws.amazon.com/blogs/compute/building-a-tightly-coupled-molecular-dynamics-workflow-with-multi-node-parallel-jobs-in-aws-batch/
   *
   * @default none
   */
  readonly containers?: MultiNodeContainer[];

  /**
   * The index of the main node in this job.
   * The main node is responsible for orchestration.
   *
   * @default 0
   */
  readonly mainNode?: number;

  /**
   * Whether to propagate tags from the JobDefinition
   * to the ECS task that Batch spawns
   *
   * @default false
   */
  readonly propagateTags?: boolean;
}

/**
 * A JobDefinition that uses Ecs orchestration to run multiple containers
 *
 * @resource AWS::Batch::JobDefinition
 */
@propertyInjectable
export class MultiNodeJobDefinition extends JobDefinitionBase implements IMultiNodeJobDefinition {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-batch.MultiNodeJobDefinition';

  /**
   * refer to an existing JobDefinition by its arn
   */
  public static fromJobDefinitionArn(scope: Construct, id: string, jobDefinitionArn: string): IJobDefinition {
    const stack = Stack.of(scope);
    const jobDefinitionName = stack.splitArn(jobDefinitionArn, ArnFormat.SLASH_RESOURCE_NAME).resourceName!;

    class Import extends JobDefinitionBase implements IJobDefinition {
      public readonly jobDefinitionArn = jobDefinitionArn;
      public readonly jobDefinitionName = jobDefinitionName;
      public readonly enabled = true;
    }

    return new Import(scope, id);
  }

  public readonly mainNode?: number;
  public readonly propagateTags?: boolean;

  private readonly resource: CfnJobDefinition;
  private _containers: IArrayBox<MultiNodeContainer>;

  public get containers(): MultiNodeContainer[] {
    return this._containers.getMutable();
  }

  @memoizedGetter
  public get jobDefinitionArn(): string {
    return this.getResourceArnAttribute(this.resource.ref, {
      service: 'batch',
      resource: 'job-definition',
      resourceName: this.physicalName,
    });
  }

  @memoizedGetter
  public get jobDefinitionName(): string {
    return this.getResourceNameAttribute(this.resource.ref);
  }

  private readonly _instanceType?: ec2.InstanceType;

  constructor(scope: Construct, id: string, props?: MultiNodeJobDefinitionProps) {
    super(scope, id, props);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    props?.containers?.forEach(({ consumableResources }) => validateConsumableResourceRequirements(this, consumableResources));

    this._containers = Box.fromArray(props?.containers ?? []);
    this.mainNode = props?.mainNode;
    this._instanceType = props?.instanceType;
    this.propagateTags = props?.propagateTags;

    this.resource = new CfnJobDefinition(this, 'Resource', {
      ...baseJobDefinitionProperties(this),
      type: 'multinode',
      jobDefinitionName: props?.jobDefinitionName,
      propagateTags: this.propagateTags,
      nodeProperties: {
        mainNode: this.mainNode ?? 0,
        nodeRangeProperties: this._containers.derive(containers =>
          containers.map((container) => ({
            targetNodes: container.startNode + ':' + container.endNode,
            consumableResourceProperties: renderConsumableResourceProperties(container.consumableResources),
            container: {
              ...container.container._renderContainerDefinition(),
              instanceType: this._instanceType?.toString(),
            },
          }))),
        numNodes: Token.asNumber(this._containers.derive(computeNumNodes)),
      },
      platformCapabilities: [Compatibility.EC2],
    });

    this.node.addValidation({ validate: () => validateContainers(this._containers.get()) });
    // Containers can also be added through the mutable `containers` getter, which bypasses the eager validation
    this.node.addValidation({ validate: () => validateConsumableResources(this._containers.get()) });
  }

  /**
   * If the prop `instanceType` is left `undefined`, then this
   * will hold a fake instance type, for backwards compatibility reasons.
   */
  public get instanceType(): ec2.InstanceType {
    if (!this._instanceType) {
      return new OptimalInstanceType();
    }

    return this._instanceType;
  }

  @MethodMetadata()
  public addContainer(container: MultiNodeContainer) {
    validateConsumableResourceRequirements(this, container.consumableResources);
    this._containers.push(container);
  }
}

function computeNumNodes(containers: readonly MultiNodeContainer[]) {
  let result = 0;

  for (const container of containers) {
    result += container.endNode - container.startNode + 1;
  }

  return result;
}

function validateContainers(containers: readonly MultiNodeContainer[]): string[] {
  return containers.length === 0 ? ['multinode job has no containers!'] : [];
}

function validateConsumableResources(containers: readonly MultiNodeContainer[]): string[] {
  return containers.flatMap(({ startNode, endNode, consumableResources }) =>
    findConsumableResourceProblems(consumableResources).map(({ message }) => `node range ${startNode}:${endNode}: ${message}`));
}
