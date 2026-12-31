import { Annotations, Stack, ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import { FLOW_LANGUAGE_VERSION, MAX_ACTIONS_PER_FLOW } from './constants';
import type { ActionJson, FlowContentJson, FlowModuleSettingsJson } from './flow-language';
import type { Action } from '../actions/base/action';

/**
 * The interface every flow module exposes when it declares none of its own.
 *
 * The service requires `Settings` on a flow module document, and the flow
 * designer writes out these two transitions for a module that has not been
 * given custom ones. They are what an `InvokeFlowModule` action branches on.
 */
const DEFAULT_FLOW_MODULE_SETTINGS: FlowModuleSettingsJson = {
  InputParameters: [],
  OutputParameters: [],
  Transitions: [
    { DisplayName: 'Success', ReferenceName: 'Success', Description: '' },
    { DisplayName: 'Error', ReferenceName: 'Error', Description: '' },
  ],
};

/**
 * Render the flow reachable from `startAction` to a flow language document.
 *
 * @param startAction the first action of the flow
 * @param flowModule whether the document is for a flow module rather than a
 *   contact flow, which decides whether `Settings` is emitted
 */
export function renderFlowContent(startAction: Action, flowModule: boolean): string {
  const actions = collectActions(startAction);
  const content: FlowContentJson = {
    Version: FLOW_LANGUAGE_VERSION,
    StartAction: startAction.identifier,
    Actions: actions.map((action) => action.renderAction() as ActionJson),
    // Required on a flow module, and rejected on a contact flow.
    ...flowModule ? { Settings: DEFAULT_FLOW_MODULE_SETTINGS } : {},
  };

  // toJsonString escapes values that resolve later, such as the ARN of a resource
  // in the same app, as they're substituted into the document.
  return Stack.of(startAction).toJsonString(content);
}

/**
 * Walk the transitions out of `startAction` breadth-first and collect every
 * action reachable from it.
 *
 * The start action comes first, and the rest follow in the order they were
 * discovered, so the rendered document is stable across synthesis.
 */
export function collectActions(startAction: Action): Action[] {
  const collected = new Array<Action>();
  const seen = new Set<Action>();
  const byIdentifier = new Map<string, Action>();
  const queue = [startAction];

  while (queue.length > 0) {
    const action = queue.shift()!;
    if (seen.has(action)) {
      continue;
    }
    seen.add(action);

    const clash = byIdentifier.get(action.identifier);
    if (clash !== undefined) {
      throw new ValidationError(
        lit`DuplicateActionIdentifier`,
        `two actions in the same flow share the identifier ${JSON.stringify(action.identifier)}: ` +
          `${clash.node.path} and ${action.node.path}`,
        startAction,
      );
    }
    byIdentifier.set(action.identifier, action);
    collected.push(action);

    queue.push(...action.outboundActions);
  }

  return collected;
}

/**
 * Warn when the flow reachable from `startAction` has more actions than Amazon
 * Connect Customer accepts.
 *
 * A warning rather than an error because it is the service's current limit, not
 * a rule that follows from the flow itself: the service rejects an oversized
 * flow with an empty error message, and a user can acknowledge the warning if
 * the limit has been raised. The content's length is not checked here: its
 * CloudFormation limit is part of the resource schema, which CDK's own template
 * validation already checks.
 */
export function warnAboutActionLimit(startAction: Action): void {
  const actions = collectActions(startAction);
  if (actions.length > MAX_ACTIONS_PER_FLOW) {
    Annotations.of(startAction).addWarningV2(
      '@aws-cdk/aws-connect-flow-builder-alpha:tooManyActions',
      `the flow starting at ${JSON.stringify(startAction.identifier)} has ${actions.length} actions, ` +
        `more than the ${MAX_ACTIONS_PER_FLOW} Amazon Connect Customer accepts; move some of them into a flow module`,
    );
  }
}
