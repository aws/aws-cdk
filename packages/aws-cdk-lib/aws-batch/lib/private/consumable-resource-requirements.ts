import type { Construct } from 'constructs';
import { Token, ValidationError } from '../../../core';
import type { LiteralString } from '../../../core/lib/private/literal-string';
import { lit } from '../../../core/lib/private/literal-string';
import type { CfnJobDefinition } from '../batch.generated';
import type { ConsumableResourceRequirement } from '../consumable-resource';

/**
 * The maximum number of consumable resources in a single `ConsumableResourceList`
 *
 * AWS Batch enforces this per list. For multi-node jobs, that is per node range.
 */
const MAX_CONSUMABLE_RESOURCES = 5;

interface RequirementProblem {
  readonly code: LiteralString;
  readonly message: string;
}

/**
 * Find everything that is wrong with the consumable resources of a job definition or a node range
 *
 * AWS Batch rejects everything that is reported here when the job definition is registered.
 */
export function findConsumableResourceProblems(requirements: ConsumableResourceRequirement[] = []): RequirementProblem[] {
  const problems: RequirementProblem[] = [];

  if (requirements.length > MAX_CONSUMABLE_RESOURCES) {
    problems.push({
      code: lit`TooManyConsumableResources`,
      message: `at most ${MAX_CONSUMABLE_RESOURCES} consumable resources can be required, got ${requirements.length}`,
    });
  }

  const arns = new Set<string>();
  for (const { consumableResource, quantity } of requirements) {
    if (!Token.isUnresolved(quantity) && (!Number.isInteger(quantity) || quantity < 0)) {
      problems.push({
        code: lit`ConsumableResourceQuantityMustBeNonNegativeInteger`,
        message: `quantity of the required consumable resource ${JSON.stringify(consumableResource.node.path)} must be a non-negative integer, got ${quantity}`,
      });
    }

    // The same reference always renders to the same string, so this also finds duplicates of unresolved ARNs
    const arn = consumableResource.consumableResourceRef.consumableResourceArn;
    if (arns.has(arn)) {
      problems.push({
        code: lit`DuplicateConsumableResource`,
        message: `each consumable resource can only be required once, got a duplicate of ${JSON.stringify(consumableResource.node.path)}; combine the quantities instead`,
      });
    }
    arns.add(arn);
  }

  return problems;
}

/**
 * Validate the consumable resources of a job definition or a node range, and throw for the first problem
 */
export function validateConsumableResourceRequirements(scope: Construct, requirements?: ConsumableResourceRequirement[]): void {
  const [problem] = findConsumableResourceProblems(requirements);
  if (problem) {
    throw new ValidationError(problem.code, problem.message, scope);
  }
}

/**
 * Render the given requirements to the `ConsumableResourceProperties` of a job definition or a node range
 */
export function renderConsumableResourceProperties(
  requirements: ConsumableResourceRequirement[] = [],
): CfnJobDefinition.ConsumableResourcePropertiesProperty | undefined {
  if (requirements.length === 0) {
    return undefined;
  }

  return {
    consumableResourceList: requirements.map(({ consumableResource, quantity }) => ({
      // CloudFormation only accepts the ARN here, not the name
      consumableResource: consumableResource.consumableResourceRef.consumableResourceArn,
      quantity,
    })),
  };
}
