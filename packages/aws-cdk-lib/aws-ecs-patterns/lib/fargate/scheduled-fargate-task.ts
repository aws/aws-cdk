import type { Construct } from 'constructs';
import type { RuntimePlatform } from '../../../aws-ecs';
import { CpuArchitecture, FargateTaskDefinition, OperatingSystemFamily } from '../../../aws-ecs';
import { EcsTask } from '../../../aws-events-targets';
import { Annotations, FeatureFlags, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import { ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK } from '../../../cx-api';
import type { FargateServiceBaseProps } from '../base/fargate-service-base';
import type { ScheduledTaskBaseProps, ScheduledTaskImageProps } from '../base/scheduled-task-base';
import { ScheduledTaskBase } from '../base/scheduled-task-base';

/**
 * The properties for the ScheduledFargateTask task.
 *
 * `runtimePlatform` only takes effect if the feature flag
 * `@aws-cdk/aws-ecs-patterns:useRuntimePlatformInScheduledFargateTask` is enabled. It is ignored if
 * `scheduledFargateTaskDefinitionOptions` is used, or if `scheduledFargateTaskImageOptions.runtimePlatform` is set.
 */
export interface ScheduledFargateTaskProps extends ScheduledTaskBaseProps, FargateServiceBaseProps {
  /**
   * The properties to define if using an existing TaskDefinition in this construct.
   * ScheduledFargateTaskDefinitionOptions or ScheduledFargateTaskImageOptions must be defined, but not both.
   *
   * @default none
   */
  readonly scheduledFargateTaskDefinitionOptions?: ScheduledFargateTaskDefinitionOptions;

  /**
   * The properties to define if the construct is to create a TaskDefinition.
   * ScheduledFargateTaskDefinitionOptions or ScheduledFargateTaskImageOptions must be defined, but not both.
   *
   * @default none
   */
  readonly scheduledFargateTaskImageOptions?: ScheduledFargateTaskImageOptions;
}

/**
 * The properties for the ScheduledFargateTask using an image.
 *
 * `runtimePlatform` only takes effect if the feature flag
 * `@aws-cdk/aws-ecs-patterns:useRuntimePlatformInScheduledFargateTask` is enabled. It takes precedence over the
 * `runtimePlatform` of the ScheduledFargateTask itself.
 */
export interface ScheduledFargateTaskImageOptions extends ScheduledTaskImageProps, FargateServiceBaseProps {

}

/**
 * The properties for the ScheduledFargateTask using a task definition.
 */
export interface ScheduledFargateTaskDefinitionOptions {
  /**
   * The task definition to use for tasks in the service.
   *
   * [disable-awslint:ref-via-interface]
   */
  readonly taskDefinition: FargateTaskDefinition;
}

/**
 * A scheduled Fargate task that will be initiated off of CloudWatch Events.
 */
export class ScheduledFargateTask extends ScheduledTaskBase {
  /**
   * The Fargate task definition in this construct.
   */
  public readonly taskDefinition: FargateTaskDefinition;

  /**
   * The ECS task in this construct.
   */
  public readonly task: EcsTask;

  /**
   * Constructs a new instance of the ScheduledFargateTask class.
   */
  constructor(scope: Construct, id: string, props: ScheduledFargateTaskProps) {
    super(scope, id, props);

    const usesRuntimePlatform = FeatureFlags.of(this).isEnabled(ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK);

    if (props.scheduledFargateTaskDefinitionOptions && props.scheduledFargateTaskImageOptions) {
      throw new ValidationError(lit`SpecifyScheduledFargateTaskDefinition`, 'You must specify either a scheduledFargateTaskDefinitionOptions or scheduledFargateTaskOptions, not both.', this);
    } else if (props.scheduledFargateTaskDefinitionOptions) {
      this.taskDefinition = props.scheduledFargateTaskDefinitionOptions.taskDefinition;
    } else if (props.scheduledFargateTaskImageOptions) {
      const taskImageOptions = props.scheduledFargateTaskImageOptions;
      const containerName = taskImageOptions.containerName ?? 'ScheduledContainer';
      if (!usesRuntimePlatform && !isFargateDefaultPlatform(taskImageOptions.runtimePlatform)) {
        Annotations.of(this).addWarningV2(
          '@aws-cdk/aws-ecs-patterns:scheduledFargateTaskRuntimePlatformIgnored',
          `Property 'scheduledFargateTaskImageOptions.runtimePlatform' is ignored, enable the feature flag '${ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK}' to use it.`,
        );
      }
      this.taskDefinition = new FargateTaskDefinition(this, 'ScheduledTaskDef', {
        memoryLimitMiB: taskImageOptions.memoryLimitMiB || 512,
        cpu: taskImageOptions.cpu || 256,
        ephemeralStorageGiB: taskImageOptions.ephemeralStorageGiB,
        runtimePlatform: usesRuntimePlatform ? taskImageOptions.runtimePlatform ?? props.runtimePlatform : undefined,
      });
      this.taskDefinition.addContainer(containerName, {
        image: taskImageOptions.image,
        command: taskImageOptions.command,
        environment: taskImageOptions.environment,
        secrets: taskImageOptions.secrets,
        logging: taskImageOptions.logDriver ?? this.createAWSLogDriver(this.node.id),
      });
    } else {
      throw new ValidationError(lit`SpecifyOneTaskDefinitionImage`, 'You must specify one of: taskDefinition or image', this);
    }

    if (props.taskDefinition) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'taskDefinition\' is ignored, use \'scheduledFargateTaskDefinitionOptions\' or \'scheduledFargateTaskImageOptions\' instead.');
    }
    if (props.cpu) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'cpu\' is ignored, use \'scheduledFargateTaskImageOptions.cpu\' instead.');
    }
    if (props.memoryLimitMiB) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'memoryLimitMiB\' is ignored, use \'scheduledFargateTaskImageOptions.memoryLimitMiB\' instead.');
    }
    if (props.ephemeralStorageGiB) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'ephemeralStorageGiB\' is ignored, use \'scheduledFargateTaskImageOptions.ephemeralStorageGiB\' instead.');
    }
    if (props.runtimePlatform) {
      if (props.scheduledFargateTaskDefinitionOptions) {
        Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'runtimePlatform\' is ignored, set it on your own task definition instead.');
      } else if (!usesRuntimePlatform) {
        Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', `Property 'runtimePlatform' is ignored, enable the feature flag '${ECS_PATTERNS_USE_RUNTIME_PLATFORM_IN_SCHEDULED_FARGATE_TASK}' to use it.`);
      } else if (props.scheduledFargateTaskImageOptions?.runtimePlatform) {
        Annotations.of(this).addWarningV2('@aws-cdk/aws-ecs-patterns:propertyIgnored', 'Property \'runtimePlatform\' is ignored, because \'scheduledFargateTaskImageOptions.runtimePlatform\' is set.');
      }
    }

    // Use the EcsTask as the target of the EventRule
    this.task = new EcsTask( {
      cluster: this.cluster,
      taskDefinition: this.taskDefinition,
      taskCount: this.desiredTaskCount,
      subnetSelection: this.subnetSelection,
      platformVersion: props.platformVersion,
      securityGroups: props.securityGroups,
      propagateTags: props.propagateTags,
      tags: props.tags,
      role: props.role,
    });

    this.addTaskAsTarget(this.task);
  }
}

/**
 * Whether the platform is the one that Fargate uses if the task definition does not specify any.
 */
function isFargateDefaultPlatform(platform: RuntimePlatform = {}): boolean {
  const { cpuArchitecture = CpuArchitecture.X86_64, operatingSystemFamily = OperatingSystemFamily.LINUX } = platform;
  return cpuArchitecture._cpuArchitecture === CpuArchitecture.X86_64._cpuArchitecture && operatingSystemFamily.isLinux();
}
