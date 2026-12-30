import type { Construct } from 'constructs';
import type { ISecurityGroup, SubnetSelection } from '../../../aws-ec2';
import type { HealthCheck, PidMode } from '../../../aws-ecs';
import { FargateService, FargateTaskDefinition } from '../../../aws-ecs';
import { FeatureFlags, Token, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { propertyInjectable } from '../../../core/lib/prop-injectable';
import * as cxapi from '../../../cx-api';
import type { ApplicationLoadBalancedServiceBaseProps } from '../base/application-load-balanced-service-base';
import { ApplicationLoadBalancedServiceBase } from '../base/application-load-balanced-service-base';
import type { FargateServiceBaseProps } from '../base/fargate-service-base';
import { runtimePlatformForPidMode } from '../private/runtime-platform';
/**
 * The properties for the ApplicationLoadBalancedFargateService service.
 */
export interface ApplicationLoadBalancedFargateServiceProps extends ApplicationLoadBalancedServiceBaseProps, FargateServiceBaseProps {
  /**
   * Determines whether the service will be assigned a public IP address.
   *
   * @default false
   */
  readonly assignPublicIp?: boolean;

  /**
   * The subnets to associate with the service.
   *
   * @default - Public subnets if `assignPublicIp` is set, otherwise the first available one of Private, Isolated, Public, in that order.
   */
  readonly taskSubnets?: SubnetSelection;

  /**
   * The security groups to associate with the service. If you do not specify a security group, a new security group is created.
   *
   * @default - A new security group is created.
   */
  readonly securityGroups?: ISecurityGroup[];

  /**
   * The health check command and associated configuration parameters for the container.
   *
   * @default - Health check configuration from container.
   */
  readonly healthCheck?: HealthCheck;

  /**
   * The minimum number of CPU units to reserve for the container.
   *
   * @default - No minimum CPU units reserved.
   */
  readonly containerCpu?: number;

  /**
   * The amount (in MiB) of memory to present to the container.
   *
   * If your container attempts to exceed the allocated memory, the container
   * is terminated.
   *
   * @default - No memory limit.
   */
  readonly containerMemoryLimitMiB?: number;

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
 * A Fargate service running on an ECS cluster fronted by an application load balancer.
 */
@propertyInjectable
export class ApplicationLoadBalancedFargateService extends ApplicationLoadBalancedServiceBase {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-ecs-patterns.ApplicationLoadBalancedFargateService';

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
   * Constructs a new instance of the ApplicationLoadBalancedFargateService class.
   */
  constructor(scope: Construct, id: string, props: ApplicationLoadBalancedFargateServiceProps = {}) {
    super(scope, id, props);

    this.assignPublicIp = props.assignPublicIp ?? false;

    if (props.taskDefinition && props.taskImageOptions) {
      throw new ValidationError(lit`SpecifyTaskDefinitionImage`, 'You must specify either a taskDefinition or an image, not both.', this);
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

      // Create log driver if logging is enabled
      const enableLogging = taskImageOptions.enableLogging ?? true;
      const logDriver = taskImageOptions.logDriver !== undefined
        ? taskImageOptions.logDriver : enableLogging
          ? this.createAWSLogDriver(this.node.id) : undefined;

      this.validateContainerCpu(this.taskDefinition.cpu, props.containerCpu);
      this.validateContainerMemoryLimitMiB(this.taskDefinition.memoryMiB, props.containerMemoryLimitMiB);

      const containerName = taskImageOptions.containerName ?? 'web';
      const container = this.taskDefinition.addContainer(containerName, {
        image: taskImageOptions.image,
        healthCheck: props.healthCheck,
        logging: logDriver,
        environment: taskImageOptions.environment,
        secrets: taskImageOptions.secrets,
        dockerLabels: taskImageOptions.dockerLabels,
        command: taskImageOptions.command,
        entryPoint: taskImageOptions.entryPoint,
        cpu: props.containerCpu,
        memoryLimitMiB: props.containerMemoryLimitMiB,
      });
      container.addPortMappings({
        containerPort: taskImageOptions.containerPort || 80,
      });
    } else {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionImage`, 'You must specify one of: taskDefinition or image', this);
    }

    this.validateHealthyPercentage('minHealthyPercent', props.minHealthyPercent);
    this.validateHealthyPercentage('maxHealthyPercent', props.maxHealthyPercent);

    if (
      props.minHealthyPercent &&
      !Token.isUnresolved(props.minHealthyPercent) &&
      props.maxHealthyPercent &&
      !Token.isUnresolved(props.maxHealthyPercent) &&
      props.minHealthyPercent >= props.maxHealthyPercent
    ) {
      throw new ValidationError(lit`MinimumHealthyPercentLessMaximum`, 'Minimum healthy percent must be less than maximum healthy percent.', this);
    }

    const desiredCount = FeatureFlags.of(this).isEnabled(cxapi.ECS_REMOVE_DEFAULT_DESIRED_COUNT)
      ? this.internalDesiredCount
      : (this.internalDesiredCount || 1);

    this.service = new FargateService(this, 'Service', {
      cluster: this.cluster,
      desiredCount: desiredCount,
      taskDefinition: this.taskDefinition,
      assignPublicIp: this.assignPublicIp,
      serviceName: props.serviceName,
      healthCheckGracePeriod: props.healthCheckGracePeriod,
      minHealthyPercent: props.minHealthyPercent,
      maxHealthyPercent: props.maxHealthyPercent,
      propagateTags: props.propagateTags,
      enableECSManagedTags: props.enableECSManagedTags,
      cloudMapOptions: props.cloudMapOptions,
      platformVersion: props.platformVersion,
      deploymentController: props.deploymentController,
      circuitBreaker: props.circuitBreaker,
      securityGroups: props.securityGroups,
      vpcSubnets: props.taskSubnets,
      enableExecuteCommand: props.enableExecuteCommand,
      capacityProviderStrategies: props.capacityProviderStrategies,
    });
    this.addServiceAsTarget(this.service);
  }

  /**
   * Throws an error if the specified percent is not an integer or negative.
   */
  private validateHealthyPercentage(name: string, value?: number) {
    if (value === undefined || Token.isUnresolved(value)) { return; }
    if (!Number.isInteger(value) || value < 0) {
      throw new ValidationError(lit`MustBeNonNegativeInteger`, `${name}: Must be a non-negative integer; received ${value}`, this);
    }
  }

  private validateContainerCpu(cpu: number, containerCpu?: number) {
    if (containerCpu === undefined || Token.isUnresolved(containerCpu) || Token.isUnresolved(cpu)) {
      return;
    }
    if (containerCpu > cpu) {
      throw new ValidationError(lit`ContainerCpuLessCpuReceived`, `containerCpu must be less than to cpu; received containerCpu: ${containerCpu}, cpu: ${cpu}`, this);
    }
    // If containerCPU is 0, it is not an error.
    if (containerCpu < 0 || !Number.isInteger(containerCpu)) {
      throw new ValidationError(lit`ContainerCpuNonNegativeInteger`, `containerCpu must be a non-negative integer; received ${containerCpu}`, this);
    }
  }

  private validateContainerMemoryLimitMiB(memoryLimitMiB: number, containerMemoryLimitMiB?: number) {
    if (containerMemoryLimitMiB === undefined || Token.isUnresolved(containerMemoryLimitMiB) || Token.isUnresolved(memoryLimitMiB)) {
      return;
    }
    if (containerMemoryLimitMiB > memoryLimitMiB) {
      throw new ValidationError(lit`ContainerMemoryLimitMiLess`, `containerMemoryLimitMiB must be less than to memoryLimitMiB; received containerMemoryLimitMiB: ${containerMemoryLimitMiB}, memoryLimitMiB: ${memoryLimitMiB}`, this);
    }
    if (containerMemoryLimitMiB <= 0 || !Number.isInteger(containerMemoryLimitMiB)) {
      throw new ValidationError(lit`ContainerMemoryLimitMiPositive`, `containerMemoryLimitMiB must be a positive integer; received ${containerMemoryLimitMiB}`, this);
    }
  }
}
