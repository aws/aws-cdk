import type { Construct } from 'constructs';
import type { CfnGlobalTable } from './dynamodb.generated';
import { TableEncryption } from './shared';
import type { IKey } from '../../aws-kms';
import { Stack, Token, ValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * Represents server-side encryption for a DynamoDB table.
 */
export abstract class TableEncryptionV2 {
  /**
   * Configure server-side encryption using a DynamoDB owned key.
   */
  public static dynamoOwnedKey(): TableEncryptionV2 {
    return new (class extends TableEncryptionV2 {
      public _renderSseSpecification() {
        return {
          sseEnabled: false,
        } satisfies CfnGlobalTable.SSESpecificationProperty;
      }

      public _renderReplicaSseSpecification(_scope: Construct, _region: string) {
        return undefined;
      }
    }) (TableEncryption.DEFAULT);
  }

  /**
   * Configure server-side encryption using an AWS managed key.
   */
  public static awsManagedKey(): TableEncryptionV2 {
    return new (class extends TableEncryptionV2 {
      public _renderSseSpecification() {
        return {
          sseEnabled: true,
          sseType: 'KMS',
        } satisfies CfnGlobalTable.SSESpecificationProperty;
      }

      public _renderReplicaSseSpecification(_scope: Construct, _region: string) {
        return undefined;
      }
    }) (TableEncryption.AWS_MANAGED);
  }

  /**
   * Configure server-side encryption using customer managed keys.
   *
   * @param tableKey - the KMS key for the primary table.
   * @param replicaKeyArns - an object containing the ARN of the KMS key to use for each replica table.
   */
  public static customerManagedKey(tableKey: IKey, replicaKeyArns: { [region: string]: string } = {}): TableEncryptionV2 {
    return new (class extends TableEncryptionV2 {
      public _renderSseSpecification() {
        return {
          sseEnabled: true,
          sseType: 'KMS',
        } satisfies CfnGlobalTable.SSESpecificationProperty;
      }

      public _renderReplicaSseSpecification(scope: Construct, replicaRegion: string) {
        const stackRegion = Stack.of(scope).region;
        if (Token.isUnresolved(stackRegion)) {
          throw new ValidationError(lit`ReplicaSpecificationCannotRenderedRegion`, 'Replica SSE specification cannot be rendered in a region agnostic stack', scope);
        }

        if (replicaKeyArns.hasOwnProperty(stackRegion)) {
          throw new ValidationError(lit`DeploymentRegionCannotDefined`, `KMS key for deployment region ${stackRegion} cannot be defined in 'replicaKeyArns'`, scope);
        }

        if (replicaRegion === stackRegion) {
          return {
            kmsMasterKeyId: tableKey.keyArn,
          } satisfies CfnGlobalTable.ReplicaSSESpecificationProperty;
        }

        const regionInReplicaKeyArns = replicaKeyArns.hasOwnProperty(replicaRegion);
        if (!regionInReplicaKeyArns) {
          throw new ValidationError(lit`FoundReplicakeyarns`, `KMS key for ${replicaRegion} was not found in 'replicaKeyArns'`, scope);
        }

        return {
          kmsMasterKeyId: replicaKeyArns[replicaRegion],
        } satisfies CfnGlobalTable.ReplicaSSESpecificationProperty;
      }
    }) (TableEncryption.CUSTOMER_MANAGED, tableKey, replicaKeyArns);
  }

  private constructor (
    public readonly type: TableEncryption,
    public readonly tableKey?: IKey,
    public readonly replicaKeyArns?: { [region: string]: string }) {}

  /**
   * @internal
   */
  public abstract _renderSseSpecification(): any;

  /**
   * @internal
   */
  public abstract _renderReplicaSseSpecification(scope: Construct, region: string): any;
}
