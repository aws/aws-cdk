import { AssumptionError } from '../errors';
import { lit } from './literal-string';

/**
 * Assertions on the return value of a contract that potentially has
 * multiple implementors, who might make mistakes (for example, a custom
 * stack synthesizer returning a resolved CloudFormation intrinsic object
 * where a token string is expected).
 *
 * This is an internal helper and is not exported from `core`.
 */
export interface Contract {
  assertString<A extends object, K extends keyof A>(obj: A, key: K): void;
}

export function contract(contractName: string, block: (c: Contract) => void) {
  block({
    assertString<A extends object, K extends keyof A>(obj: A, key: K) {
      if (typeof obj[key] !== 'string') {
        throw new AssumptionError(lit`InvalidType`, `${contractName}: ${String(key)} should be a string, got ${JSON.stringify(obj[key])}`);
      }
    },
  });
}
