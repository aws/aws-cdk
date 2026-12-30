import type { CfnResource } from '../cfn-resource';
import type { Stack } from '../stack';
import { MarkedClassType } from './associated-data';

/**
 * A stack whose template is deployed by a resource of another stack
 *
 * For example a nested stack, deployed by an `AWS::CloudFormation::Stack` resource, or a StackSet,
 * deployed by an `AWS::CloudFormation::StackSet` resource.
 *
 * Implementations mark themselves with `EMBEDDED_STACK_TYPE` once their deploying resource exists.
 *
 * All implementations are stacks, but jsii does not allow an interface to extend a class. Use
 * `EmbeddedStack` for a value that is known to be both.
 */
export interface IEmbeddedStack {
  /**
   * The resource of another stack that deploys the template of this stack
   *
   * Dependencies on this stack are dependencies on that resource, and values that this stack
   * references from other stacks are passed to its template as parameters, resolved in the stack
   * of that resource.
   */
  readonly _deployingResource: CfnResource;

  /**
   * Registers the template of this stack as an asset of the stack that deploys it
   *
   * Called while the app is prepared, children first, so a template is registered
   * before the templates of the stacks that contain it are hashed.
   *
   * @returns the resource that consumes the template asset
   */
  _prepareTemplateAsset(): CfnResource;

  /**
   * Sets a parameter of the template of this stack, passed by its deploying resource
   *
   * @param name - the logical ID of the parameter
   * @param value - the value, resolved in the stack of the deploying resource
   */
  _setTemplateParameter(name: string, value: string): void;
}

export type EmbeddedStack = Stack & IEmbeddedStack;

export const EMBEDDED_STACK_TYPE = new MarkedClassType<EmbeddedStack>('@aws-cdk/core.EmbeddedStack');
