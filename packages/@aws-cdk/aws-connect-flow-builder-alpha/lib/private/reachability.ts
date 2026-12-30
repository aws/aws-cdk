import { Annotations } from 'aws-cdk-lib';
import type { IConstruct } from 'constructs';
import { collectActions } from './graph';
import type { Action } from '../actions/base/action';

/**
 * Tracks the start actions of every flow rendered in an app, so that an action
 * no flow reaches can be reported instead of silently left out of the content.
 */

/** The start actions of the flows rendered in each app, keyed by the root of the construct tree. */
const startActionsByApp = new WeakMap<IConstruct, Set<Action>>();

/** The actions reachable from those start actions, cached until another flow is rendered. */
const reachableByApp = new WeakMap<IConstruct, Set<Action>>();

/**
 * Record that a flow starting at `startAction` is rendered.
 */
export function registerRenderedFlow(startAction: Action): void {
  const root = startAction.node.root;
  let starts = startActionsByApp.get(root);
  if (starts === undefined) {
    starts = new Set();
    startActionsByApp.set(root, starts);
  }
  starts.add(startAction);
  reachableByApp.delete(root);
}

/**
 * Warn on `action` if no rendered flow in its app reaches it.
 */
export function warnIfUnreachable(action: Action): void {
  if (!reachableActions(action.node.root).has(action)) {
    Annotations.of(action).addWarningV2(
      '@aws-cdk/aws-connect-flow-builder-alpha:unreachableAction',
      `action ${JSON.stringify(action.identifier)} isn't reachable from any flow, so it's left out of every flow's content; ` +
        'connect it with next(), a branch or an error transition, or remove it',
    );
  }
}

function reachableActions(root: IConstruct): Set<Action> {
  let reachable = reachableByApp.get(root);
  if (reachable === undefined) {
    reachable = new Set();
    for (const start of startActionsByApp.get(root) ?? []) {
      for (const action of collectActions(start)) {
        reachable.add(action);
      }
    }
    reachableByApp.set(root, reachable);
  }
  return reachable;
}
