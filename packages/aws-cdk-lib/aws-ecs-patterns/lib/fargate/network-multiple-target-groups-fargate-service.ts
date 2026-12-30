import type { Construct } from 'constructs';
import type { PidMode } from '../../../aws-ecs';
import { FargateService, FargateTaskDefinition } from '../../../aws-ecs';
import type { NetworkTargetGroup } from '../../../aws-elasticloadbalancingv2';
import { FeatureFlags, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { propertyInjectable } from '../../../core/lib/prop-injectable';
import * as cxapi from '../../../cx-api';
import type { FargateServiceBaseProps } from '../base/fargate-service-base';
import type { NetworkMultipleTargetGroupsServiceBaseProps } from '../base/network-multiple-target-groups-service-base';
import {
  NetworkMultipleTargetGroupsServiceBase,
} from '../base/network-multiple-target-groups-service-base';
import { runtimePlatformForPidMode } from '../private/runtime-platform';

/**
 * The properties for the NetworkMultipleTargetGroupsFargateService service.
 */
export interface NetworkMultipleTargetGroupsFargateServiceProps extends NetworkMultipleTargetGroupsServiceBaseProps, FargateServiceBaseProps {

  /**
   * Determines whether the service will be assigned a public IP address.
   *
   * @default false
   */
  readonly assignPublicIp?: boolean;

  /**
   * The minimum number of tasks, specified as a percentage of
   * the Amazon ECS service's DesiredCount value, that must
   * continue to run and remain healthy during a deployment.
   *
   * @default - 50%
   */
  readonly minHealthyPercent?: number;

  /**
   * The maximum number of tasks, specified as a percentage of
   * the Amazon ECS service's DesiredCount value, that can run
   * in a service during a deployment.
   *
   * @default - 200%
   */
  readonly maxHealthyPercent?: number;

  /**
   * The process namespace to use for the containers in the task.
   *
   * Only `PidMode.TASK` is supported, and only for Linux containers on Fargate platform version 1.4.0 or later.
   * If you do not set `runtimePlatform.operatingSystemFamily`, it is set to `LINUX`.
   *
   * This property is ignored if you provide your own `taskDefinition`.
   *
   * @see https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html#task_definition_pidmode
   *
   * @default - each container has its own process namespace
   */
  readonly pidMode?: PidMode;
}

/**
 * A Fargate service running on an ECS cluster fronted by a network load balancer.
 */
@propertyInjectable
export class NetworkMultipleTargetGroupsFargateService extends NetworkMultipleTargetGroupsServiceBase {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-ecs-patterns.NetworkMultipleTargetGroupsFargateService';

  /**
   * Determines whether the service will be assigned a public IP address.
   */
  public readonly assignPublicIp: boolean;

  /**
   * The Fargate service in this construct.
   */
  public readonly service: FargateService;

  /**
   * The Fargate task definition in this construct.
   */
  public readonly taskDefinition: FargateTaskDefinition;

  /**
   * The default target group for the service.
   * @deprecated - Use `targetGroups` instead.
   */
  public readonly targetGroup: NetworkTargetGroup;

  /**
   * Constructs a new instance of the NetworkMultipleTargetGroupsFargateService class.
   */
  constructor(scope: Construct, id: string, props: NetworkMultipleTargetGroupsFargateServiceProps = {}) {
    super(scope, id, props);

    this.assignPublicIp = props.assignPublicIp ?? false;

    if (props.taskDefinition && props.taskImageOptions) {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionTask`, 'You must specify only one of TaskDefinition or TaskImageOptions.', this);
    } else if (props.taskDefinition) {
      this.taskDefinition = props.taskDefinition;
    } else if (props.taskImageOptions) {
      const taskImageOptions = props.taskImageOptions;
      this.taskDefinition = new FargateTaskDefinition(this, 'TaskDef', {
        memoryLimitMiB: props.memoryLimitMiB,
        cpu: props.cpu,
        ephemeralStorageGiB: props.ephemeralStorageGiB,
        executionRole: taskImageOptions.executionRole,
        taskRole: taskImageOptions.taskRole,
        family: taskImageOptions.family,
        runtimePlatform: runtimePlatformForPidMode(props.pidMode, props.runtimePlatform),
        pidMode: props.pidMode,
      });

      const containerName = taskImageOptions.containerName ?? 'web';
      const container = this.taskDefinition.addContainer(containerName, {
        image: taskImageOptions.image,
        logging: this.logDriver,
        environment: taskImageOptions.environment,
        secrets: taskImageOptions.secrets,
        dockerLabels: taskImageOptions.dockerLabels,
      });
      if (taskImageOptions.containerPorts) {
        for (const containerPort of taskImageOptions.containerPorts) {
          container.addPortMappings({
            containerPort,
          });
        }
      }
    } else {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionImage`, 'You must specify one of: taskDefinition or image', this);
    }
    if (!this.taskDefinition.defaultContainer) {
      throw new ValidationError(lit`LeastOneEssentialContainerSpecified`, 'At least one essential container must be specified', this);
    }
    if (this.taskDefinition.defaultContainer.portMappings.length === 0) {
      this.taskDefinition.defaultContainer.addPortMappings({
        containerPort: 80,
      });
    }

    this.service = this.createFargateService(props);
    if (props.targetGroups) {
      this.addPortMappingForTargets(this.taskDefinition.defaultContainer, props.targetGroups);
      this.targetGroup = this.registerECSTargets(this.service, this.taskDefinition.defaultContainer, props.targetGroups);
    } else {
      const containerPort = this.taskDefinition.defaultContainer.portMappings[0].containerPort;

      if (!containerPort) {
        throw new ValidationError(lit`FirstPortMappingAddedDefault`, 'The first port mapping added to the default container must expose a single port', this);
      }

      this.targetGroup = this.listener.addTargets('ECS', {
        targets: [this.service],
        port: containerPort,
      });
    }
  }

  private createFargateService(props: NetworkMultipleTargetGroupsFargateServiceProps): FargateService {
    const desiredCount = FeatureFlags.of(this).isEnabled(cxapi.ECS_REMOVE_DEFAULT_DESIRED_COUNT)
      ? this.internalDesiredCount
      : (this.internalDesiredCount || 1);

    return new FargateService(this, 'Service', {
      cluster: this.cluster,
      desiredCount: desiredCount,
      taskDefinition: this.taskDefinition,
      assignPublicIp: this.assignPublicIp,
      serviceName: props.serviceName,
      healthCheckGracePeriod: props.healthCheckGracePeriod,
      propagateTags: props.propagateTags,
      enableECSManagedTags: props.enableECSManagedTags,
      cloudMapOptions: props.cloudMapOptions,
      platformVersion: props.platformVersion,
      enableExecuteCommand: props.enableExecuteCommand,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      circuitBreaker: props.circuitBreaker,
    });
  }
}
