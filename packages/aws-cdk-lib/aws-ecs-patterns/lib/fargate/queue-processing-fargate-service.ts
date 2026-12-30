import type { Construct } from 'constructs';
import type * as ec2 from '../../../aws-ec2';
import type { HealthCheck, PidMode } from '../../../aws-ecs';
import { FargateService, FargateTaskDefinition } from '../../../aws-ecs';
import type { Duration } from '../../../core';
import { ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import type { FargateServiceBaseProps } from '../base/fargate-service-base';
import type { QueueProcessingServiceBaseProps } from '../base/queue-processing-service-base';
import { QueueProcessingServiceBase } from '../base/queue-processing-service-base';
import { runtimePlatformForPidMode } from '../private/runtime-platform';

/**
 * The properties for the QueueProcessingFargateService service.
 */
export interface QueueProcessingFargateServiceProps extends QueueProcessingServiceBaseProps, FargateServiceBaseProps {
  /**
   * Optional name for the container added.
   * This name is not used when `taskDefinition` is provided.
   *
   * @default - QueueProcessingContainer
   */
  readonly containerName?: string;

  /**
   * The health check command and associated configuration parameters for the container.
   *
   * @default - Health check configuration from container.
   */
  readonly healthCheck?: HealthCheck;

  /**
   * The subnets to associate with the service.
   *
   * @default - Public subnets if `assignPublicIp` is set, otherwise the first available one of Private, Isolated, Public, in that order.
   */
  readonly taskSubnets?: ec2.SubnetSelection;

  /**
   * The security groups to associate with the service. If you do not specify a security group, a new security group is created.
   *
   * @default - A new security group is created.
   */
  readonly securityGroups?: ec2.ISecurityGroup[];

  /**
   * Specifies whether the task's elastic network interface receives a public IP address.
   *
   * If true, each task will receive a public IP address.
   *
   * @default false
   */
  readonly assignPublicIp?: boolean;

  /**
   * The period of time, in seconds, that the Amazon ECS service scheduler ignores unhealthy
   * Elastic Load Balancing target health checks after a task has first started.
   *
   * @default - defaults to 60 seconds if at least one load balancer is in-use and it is not already set
   */
  readonly healthCheckGracePeriod?: Duration;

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
 * Class to create a queue processing Fargate service
 */
export class QueueProcessingFargateService extends QueueProcessingServiceBase {
  /**
   * The Fargate service in this construct.
   */
  public readonly service: FargateService;
  /**
   * The Fargate task definition in this construct.
   */
  public readonly taskDefinition: FargateTaskDefinition;

  /**
   * Constructs a new instance of the QueueProcessingFargateService class.
   */
  constructor(scope: Construct, id: string, props: QueueProcessingFargateServiceProps = {}) {
    super(scope, id, props);

    if (props.taskDefinition && props.image) {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionImage`, 'You must specify only one of taskDefinition or image', this);
    } else if (props.taskDefinition) {
      this.taskDefinition = props.taskDefinition;
    } else if (props.image) {
      // Create a Task Definition for the container to start
      this.taskDefinition = new FargateTaskDefinition(this, 'QueueProcessingTaskDef', {
        memoryLimitMiB: props.memoryLimitMiB || 512,
        cpu: props.cpu || 256,
        ephemeralStorageGiB: props.ephemeralStorageGiB,
        family: props.family,
        runtimePlatform: runtimePlatformForPidMode(props.pidMode, props.runtimePlatform),
        pidMode: props.pidMode,
      });

      const containerName = props.containerName ?? 'QueueProcessingContainer';
      this.taskDefinition.addContainer(containerName, {
        image: props.image,
        command: props.command,
        environment: this.environment,
        secrets: this.secrets,
        logging: this.logDriver,
        healthCheck: props.healthCheck,
      });
    } else {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionImage`, 'You must specify one of: taskDefinition or image', this);
    }

    // Create a Fargate service with the previously defined Task Definition and configure
    // autoscaling based on cpu utilization and number of messages visible in the SQS queue.
    this.service = new FargateService(this, 'QueueProcessingFargateService', {
      cluster: this.cluster,
      taskDefinition: this.taskDefinition,
      serviceName: props.serviceName,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      propagateTags: props.propagateTags,
      enableECSManagedTags: props.enableECSManagedTags,
      platformVersion: props.platformVersion,
      deploymentController: props.deploymentController,
      securityGroups: props.securityGroups,
      vpcSubnets: props.taskSubnets,
      assignPublicIp: props.assignPublicIp,
      circuitBreaker: props.circuitBreaker,
      capacityProviderStrategies: props.capacityProviderStrategies,
      enableExecuteCommand: props.enableExecuteCommand,
      healthCheckGracePeriod: props.healthCheckGracePeriod,
    });

    this.configureAutoscalingForService(this.service);
    this.grantPermissionsToService(this.service);
  }
}
