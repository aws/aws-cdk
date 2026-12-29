/**
 * A principal in the shape of the `Principal` property of CloudWatch Omni access grants.
 */
export interface RenderedOmniPrincipal {
  readonly principalType: string;
  readonly principalId?: string;
  readonly principalAttributes?: { key: string; value: string }[];
}

/**
 * Renders a principal for an access grant, with its attribute map as a list of `{ key, value }` in insertion order.
 */
export function renderOmniPrincipal(
  principalType: string,
  principalId?: string,
  principalAttributes?: { [key: string]: string },
): RenderedOmniPrincipal {
  const attributes = Object.entries(principalAttributes ?? {}).map(([key, value]) => ({ key, value }));
  return {
    principalType,
    principalId,
    principalAttributes: attributes.length > 0 ? attributes : undefined,
  };
}
