import type { PidMode, RuntimePlatform } from '../../../aws-ecs';
import { OperatingSystemFamily } from '../../../aws-ecs';

/**
 * Return the runtime platform for the task definition, with Linux as the operating system family if `pidMode` needs one.
 *
 * `FargateTaskDefinition` requires an explicit operating system family together with `pidMode`.
 * Linux is the default on Fargate and the only one that supports `pidMode`, so users do not have to set it themselves.
 */
export function runtimePlatformForPidMode(pidMode?: PidMode, runtimePlatform?: RuntimePlatform): RuntimePlatform | undefined {
  if (pidMode === undefined || runtimePlatform?.operatingSystemFamily) {
    return runtimePlatform;
  }
  return { ...runtimePlatform, operatingSystemFamily: OperatingSystemFamily.LINUX };
}
