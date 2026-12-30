import type { ContainerInsights } from '../../../aws-ecs';
import { Token } from '../../../core';
import type { CfnComputeEnvironment } from '../batch.generated';

/**
 * Render the `EcsSettings` of a Compute Environment.
 *
 * ECS uses lower case Container Insights values, Batch only accepts the same values in upper case.
 */
export function renderEcsSettings(containerInsights?: ContainerInsights): CfnComputeEnvironment.EcsSettingsProperty | undefined {
  // Don't default to DISABLED: unset leaves the ECS account setting in charge, and Batch can't go back to unset later.
  if (containerInsights === undefined) {
    return undefined;
  }

  return {
    // A token can't be converted at synthesis, so it has to resolve to the upper case Batch value itself.
    containerInsights: Token.isUnresolved(containerInsights) ? containerInsights : containerInsights.toUpperCase(),
  };
}
