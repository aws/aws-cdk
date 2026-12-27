import type {
  AddToResourcePolicyResult,
  IResourcePolicyFactory,
  IResourceWithPolicyV2,
} from '../../../aws-iam';
import {
  AccountRootPrincipal,
  DefaultPolicyFactories,
  PolicyDocument,
  PolicyStatement,
} from '../../../aws-iam';
import type { CfnResource } from '../../../core';
import { Token, ValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';
import type { ResourceEnvironment } from '../../../interfaces';
import { CfnKey } from '../kms.generated';

/**
 * Factory to create a resource policy for a KMS Key.
 */
class KeyWithPolicyFactory implements IResourcePolicyFactory {
  public forResource(resource: CfnResource): IResourceWithPolicyV2 {
    if (!CfnKey.isCfnKey(resource)) {
      throw new ValidationError(lit`Construct`, `Construct ${resource.node.path} is not of type CfnKey`, resource);
    }

    return new CfnKeyWithPolicy(resource);
  }
}

class CfnKeyWithPolicy implements IResourceWithPolicyV2 {
  public readonly env: ResourceEnvironment;
  private policyDocument?: PolicyDocument;

  constructor(private readonly key: CfnKey) {
    this.env = key.env;
  }

  public addToResourcePolicy(statement: PolicyStatement): AddToResourcePolicyResult {
    if (Token.isResolved(this.key.keyPolicy)) {
      if (this.policyDocument == null) {
        this.policyDocument = this.key.keyPolicy == null
          ? defaultKeyPolicy()
          : PolicyDocument.fromJson(this.key.keyPolicy);
      }

      this.policyDocument.addStatements(statement);
      this.key.keyPolicy = this.policyDocument.toJSON();

      return { statementAdded: true, policyDependable: this.policyDocument };
    }
    return { statementAdded: false };
  }
}

/**
 * The policy that KMS gives a key that is created without one.
 *
 * Setting any key policy replaces this default, so it has to be made explicit before
 * adding statements. Otherwise the account loses access to the key.
 *
 * @see https://docs.aws.amazon.com/kms/latest/developerguide/key-policy-default.html
 */
function defaultKeyPolicy(): PolicyDocument {
  return new PolicyDocument({
    statements: [
      new PolicyStatement({
        actions: ['kms:*'],
        principals: [new AccountRootPrincipal()],
        resources: ['*'],
      }),
    ],
  });
}

DefaultPolicyFactories.set('AWS::KMS::Key', new KeyWithPolicyFactory());
