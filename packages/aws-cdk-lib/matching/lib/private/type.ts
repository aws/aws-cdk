export type Type = 'string' | 'number' | 'bigint' | 'boolean' | 'symbol' | 'undefined' | 'object' | 'function' | 'array';

export function getType(obj: any): Type {
  return Array.isArray(obj) ? 'array' : typeof obj;
}

/**
 * The type of a value as used in mismatch messages. `null` gets its own name, because
 * `typeof null` is `'object'`.
 */
export function typeName(value: any): string {
  return value === null ? 'null' : getType(value);
}
