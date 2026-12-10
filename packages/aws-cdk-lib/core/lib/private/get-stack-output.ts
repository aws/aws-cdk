import { Construct } from 'constructs';
import type {
  PolicyReference,
  RoleReference,
} from '../../../interfaces/generated/aws-iam-interfaces.generated';
import { ArnFormat } from '../arn';
import { Fn } from '../cfn-fn';
import { CfnOutput } from '../cfn-output';
import { CfnResource } from '../cfn-resource';
import { Lazy } from '../lazy';
import { Names } from '../names';
import type { Reference } from '../reference';
import type { Stack } from '../stack';
import { Token, Tokenization } from '../token';
import { ResolutionTypeHint } from '../type-hints';
import { templateStackOf } from './core-construct-finders';
import type { Intrinsic } from './intrinsic';
import { STRING_LIST_REFERENCE_DELIMITER } from './refs';

export function createGetStackOutput(reference: Reference, options: GetStackOutputOptions = {}): Intrinsic {
  const exportingStack = templateStackOf(reference.target);

  const resolved = JSON.stringify(exportingStack.resolve(reference));
  const outputId = 'Output' + resolved;
  const roleId = 'GetStackOutputRole';
  const policyId = 'GetStackOutputPolicy';

  function createScope(stack: Stack) {
    const scopeName = 'Publish';
    let scope = stack.node.tryFindChild(scopeName) as Construct;
    if (scope === undefined) {
      scope = new Construct(stack, scopeName);
    }

    return scope;
  }

  const scope = createScope(exportingStack);

  let output = scope.node.tryFindChild(outputId) as CfnOutput;
  if (output == null) {
    if (reference.typeHint === ResolutionTypeHint.STRING_LIST) {
      output = new CfnOutput(scope, outputId, { value: Fn.join(STRING_LIST_REFERENCE_DELIMITER, Token.asList(reference)) });
    } else {
      output = new CfnOutput(scope, outputId, {
        value: Token.asString(reference),
      });
    }
  }

  let roleArn: string | undefined = undefined;
  if (options.consumerRoleArn) {
    let roleResource = scope.node.tryFindChild(roleId) as CfnResource;
    if (roleResource == null) {
      const { resource, roleRef } = createGetStackOutputRole(scope, roleId, {
        consumerRoleArn: options.consumerRoleArn,
        producerAccount: options.producerAccount,
      });
      roleResource = resource;
      roleArn = roleRef.roleArn;
    } else {
      addConsumerToRole(roleResource, options.consumerRoleArn);
      const roleName = Names.uniqueResourceName(roleResource, { maxLength: 64 });
      roleArn = exportingStack.formatArn({
        service: 'iam',
        resource: 'role',
        resourceName: roleName,
        account: options.producerAccount,
        arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
        region: '',
      });
    }

    let policy = scope.node.tryFindChild(policyId) as CfnResource;
    if (policy == null) {
      createGetStackOutputPolicy(scope, policyId, {
        role: roleResource,
        producerStackArn: options.producerStackArn,
      });
    }
  }

  const getStackOutput = Fn.getStackOutput(exportingStack.stackName, output.logicalId, exportingStack.region, roleArn);

  if (reference.typeHint === ResolutionTypeHint.STRING_LIST) {
    return Tokenization.reverseList(Fn.split(STRING_LIST_REFERENCE_DELIMITER, getStackOutput)) as Intrinsic;
  }

  return Tokenization.reverseCompleteString(getStackOutput) as Intrinsic;
}

interface GetStackOutputOptions {
  consumerRoleArn?: string;
  producerRegion?: string;
  producerAccount?: string;
  producerStackArn?: string;
}

interface GetStackOutputRoleProps {
  readonly consumerRoleArn: string;
  readonly producerAccount?: string;
}

function createGetStackOutputRole(scope: Construct, id: string, props: GetStackOutputRoleProps): { resource: CfnResource; roleRef: RoleReference } {
  const consumers = new Set<string>([props.consumerRoleArn]);
  const resource = new CfnResource(scope, id, {
    type: 'AWS::IAM::Role',
    properties: {
      AssumeRolePolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: {
              AWS: Lazy.any({
                produce: () => {
                  const arns = [...consumers].map(arn => ({ 'Fn::Sub': arn }));
                  return arns.length === 1 ? arns[0] : arns;
                },
              }),
            },
            Action: [
              'sts:AssumeRole',
            ],
          },
        ],
      },
    },
  });
  ROLE_CONSUMERS.set(resource, consumers);

  const roleName = Names.uniqueResourceName(resource, {
    maxLength: 64,
  });
  resource.addPropertyOverride('RoleName', roleName);

  const roleArn = templateStackOf(scope).formatArn({
    service: 'iam',
    resource: 'role',
    resourceName: roleName,
    account: props.producerAccount,
    arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    region: '',
  });

  return { resource, roleRef: { roleArn, roleName } };
}

function addConsumerToRole(roleResource: CfnResource, consumerRoleArn: string): void {
  const consumers = ROLE_CONSUMERS.get(roleResource);
  if (consumers) {
    consumers.add(consumerRoleArn);
  }
}

interface GetStackOutputPolicyProps {
  readonly role: CfnResource;
  readonly producerStackArn?: string;
}

function createGetStackOutputPolicy(
  scope: Construct,
  id: string,
  props: GetStackOutputPolicyProps,
): { resource: CfnResource; policyRef: PolicyReference } {
  const resource = new CfnResource(scope, id, {
    type: 'AWS::IAM::Policy',
    properties: {
      Roles: [Fn.ref(props.role.logicalId)],
      PolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: 'cloudformation:DescribeStacks',
            Resource: props.producerStackArn,
          },
        ],
      },
    },
  });

  const policyName = Names.uniqueResourceName(resource, {
    maxLength: 128,
  });
  resource.addPropertyOverride('PolicyName', policyName);

  return { resource, policyRef: { policyId: policyName } };
}

const ROLE_CONSUMERS = new WeakMap<CfnResource, Set<string>>();
