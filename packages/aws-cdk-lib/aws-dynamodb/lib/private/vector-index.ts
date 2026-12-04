import type { IConstruct } from 'constructs';
import { Token, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import type { VectorIndexProps } from '../shared';
import { BillingMode, SearchSchemaElementType } from '../shared';

/**
 * Validate a vector index against the table's billing mode and check its
 * dimensions and search schema. `Table` and `TableV2` both call this, so they
 * reject the same input.
 *
 * The search schema check requires unique attribute names, at most one HASH
 * element and at most 18 INLINE_FILTER elements.
 *
 * @param scope the construct that reports a validation error
 * @param props the properties of the vector index
 * @param billingMode the billing mode of the table
 */
export function validateVectorIndexProps(scope: IConstruct, props: VectorIndexProps, billingMode: string): void {
  const indexName = JSON.stringify(props.indexName);

  if (billingMode !== BillingMode.PAY_PER_REQUEST) {
    throw new ValidationError(lit`VectorIndexRequiresOnDemand`, `vector index ${indexName} requires ${BillingMode.PAY_PER_REQUEST} billing mode, got ${JSON.stringify(billingMode)} (set the correct billing mode on the table)`, scope);
  }

  if (!Token.isUnresolved(props.dimensions) && (!Number.isInteger(props.dimensions) || props.dimensions < 1 || props.dimensions > 4096)) {
    throw new ValidationError(lit`VectorIndexInvalidDimensions`, `vector index ${indexName} has dimensions ${props.dimensions} (use an integer from 1 to 4096)`, scope);
  }

  if (!props.searchSchema) {
    return;
  }
  if (props.searchSchema.length === 0) {
    throw new ValidationError(lit`VectorIndexEmptySearchSchema`, `vector index ${indexName} has an empty search schema (omit searchSchema or add at least one element)`, scope);
  }
  const seen = new Set<string>();
  let hashCount = 0;
  let inlineFilterCount = 0;
  for (const element of props.searchSchema) {
    if (seen.has(element.attribute.name)) {
      throw new ValidationError(lit`VectorIndexDuplicateSearchSchemaAttribute`, `vector index ${indexName} lists the search schema attribute ${JSON.stringify(element.attribute.name)} more than once (list each attribute once)`, scope);
    }
    seen.add(element.attribute.name);
    if (element.type.value === SearchSchemaElementType.HASH.value) {
      hashCount++;
    }
    if (element.type.value === SearchSchemaElementType.INLINE_FILTER.value) {
      inlineFilterCount++;
    }
  }
  if (hashCount > 1) {
    throw new ValidationError(lit`VectorIndexMultipleHashElements`, `vector index ${indexName} can have at most one HASH search schema element, got ${hashCount} (keep one HASH element)`, scope);
  }
  // DynamoDB allows at most 18 inline filters per vector index, and the quota is not adjustable.
  if (inlineFilterCount > 18) {
    throw new ValidationError(lit`VectorIndexTooManyInlineFilters`, `vector index ${indexName} can have at most 18 INLINE_FILTER search schema elements, got ${inlineFilterCount} (remove ${inlineFilterCount - 18} of them)`, scope);
  }
}

/**
 * The dimensions and name of the first vector index on a vector attribute
 * whose dimensions are not a token.
 */
export interface VectorAttributeDimensions {
  readonly indexName: string;
  readonly dimensions: number;
}

/**
 * Record the dimensions of a vector index for its vector attribute. Throws when
 * the table already has a vector index with other dimensions on the same
 * attribute, because DynamoDB requires the same dimensions for all vector
 * indexes on one vector attribute. A vector index whose dimensions are a token
 * is not compared or recorded. A token vector attribute is compared by its
 * token string, so two vector indexes that use the same token are compared.
 *
 * @param scope the construct that reports a validation error
 * @param props the properties of the vector index
 * @param dimensionsByAttribute the dimensions of the table's vector indexes, by vector attribute
 */
export function addVectorAttributeDimensions(
  scope: IConstruct,
  props: VectorIndexProps,
  dimensionsByAttribute: Map<string, VectorAttributeDimensions>,
): void {
  if (Token.isUnresolved(props.dimensions)) {
    return;
  }
  const existing = dimensionsByAttribute.get(props.vectorAttribute);
  if (existing === undefined) {
    dimensionsByAttribute.set(props.vectorAttribute, { indexName: props.indexName, dimensions: props.dimensions });
    return;
  }
  if (existing.dimensions !== props.dimensions) {
    throw new ValidationError(lit`VectorIndexDimensionsConflict`, `vector index ${JSON.stringify(props.indexName)} has dimensions ${props.dimensions}, but vector index ${JSON.stringify(existing.indexName)} on the same vector attribute ${JSON.stringify(props.vectorAttribute)} has dimensions ${existing.dimensions} (use the same dimensions, or store these vectors in a different vectorAttribute)`, scope);
  }
}
