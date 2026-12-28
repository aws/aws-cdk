import type { Construct, IConstruct } from 'constructs';
import { DependencyGroup } from 'constructs';
import * as iam from '../../../aws-iam';
import type * as lambda from '../../../aws-lambda';
import { Stack } from '../../../core';

/** Extensions run when AWS AppConfig creates a version or a deployment, validators only for a deployment. */
export type InvokePermissionKind = 'extension' | 'validator';

const invokePermissions: Record<InvokePermissionKind, WeakMap<IConstruct, DependencyGroup>> = {
  extension: new WeakMap(),
  validator: new WeakMap(),
};

const importedOwners = new WeakMap<object, IConstruct>();

/** Permissions are always created in the owner's stack, which `dependOnInvokePermissions` relies on. */
function invokePermissionsOf(kind: InvokePermissionKind, owner: IConstruct): DependencyGroup {
  let permissions = invokePermissions[kind].get(owner);
  if (!permissions) {
    permissions = new DependencyGroup();
    invokePermissions[kind].set(owner, permissions);
  }
  return permissions;
}

/** Keeps permissions per import, because several imports can share one scope. */
export function extensibleOfImport<T extends object>(owner: IConstruct, extensible: T): T {
  importedOwners.set(extensible, owner);
  return extensible;
}

export function invokePermissionOwnerOf(extensible: object, scope: IConstruct): IConstruct {
  return importedOwners.get(extensible) ?? scope;
}

/** AWS AppConfig invokes the functions while it creates `resource`, so `resource` waits for their permissions. */
export function dependOnInvokePermissions(resource: IConstruct, kind: InvokePermissionKind, ...owners: IConstruct[]) {
  const stack = Stack.of(resource);
  for (const owner of owners) {
    // Skip other stacks: most already deploy after the owner, and a nested one below it would form a cycle
    if (Stack.of(owner) === stack) {
      resource.node.addDependency(invokePermissionsOf(kind, owner));
    }
  }
}

/** Lets AWS AppConfig invoke `func` only for `sourceArn` in this account, and adds the permission to `owner`'s group. */
export function grantAppConfigInvoke(
  scope: Construct,
  id: string,
  func: lambda.IFunction,
  sourceArn: string,
  kind: InvokePermissionKind,
  owner: IConstruct = scope,
) {
  if (scope.node.tryFindChild(id)) {
    return;
  }
  // In the stack of `scope`, so a function in another top-level or sibling nested stack can't refer back to it
  func.addPermission(id, {
    principal: new iam.ServicePrincipal('appconfig.amazonaws.com'),
    sourceAccount: Stack.of(scope).account,
    sourceArn,
    scope,
  });
  // addPermission creates nothing for a function in another account
  const permission = scope.node.tryFindChild(id);
  if (permission) {
    invokePermissionsOf(kind, owner).add(permission);
  }
}
