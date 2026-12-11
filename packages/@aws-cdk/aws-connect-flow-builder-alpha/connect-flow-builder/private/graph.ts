import { Token, ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import { FLOW_LANGUAGE_VERSION, MAX_ACTIONS_PER_FLOW, MAX_FLOW_CONTENT_LENGTH } from './constants';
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
 * @param scope the construct the flow content is being rendered for, used to
 *   scope any validation error
 * @param startAction the first action of the flow
 * @param flowModule whether the document is for a flow module rather than a
 *   contact flow, which decides whether `Settings` is emitted
 */
export function renderFlowContent(scope: Construct, startAction: Action, flowModule: boolean): string {
  const actions = collectActions(scope, startAction);
  // Amazon Connect rejects an oversized flow with an empty error message, so
  // say why here instead.
  if (actions.length > MAX_ACTIONS_PER_FLOW) {
    throw new ValidationError(
      lit`TooManyActions`,
      `the flow starting at ${JSON.stringify(startAction.identifier)} has ${actions.length} actions, ` +
        `more than the ${MAX_ACTIONS_PER_FLOW} Amazon Connect accepts; move some of them into a flow module`,
      scope,
    );
  }

  const content: FlowContentJson = {
    Version: FLOW_LANGUAGE_VERSION,
    StartAction: startAction.identifier,
    Actions: actions.map((action) => action.renderAction() as ActionJson),
    // Required on a flow module, and rejected on a contact flow.
    ...flowModule ? { Settings: DEFAULT_FLOW_MODULE_SETTINGS } : {},
  };

  const json = JSON.stringify(content);
  // The length is only known when nothing in the content resolves later, such
  // as the ARN of a resource in the same app.
  if (!Token.isUnresolved(json) && json.length > MAX_FLOW_CONTENT_LENGTH) {
    throw new ValidationError(
      lit`FlowContentTooLong`,
      `the flow starting at ${JSON.stringify(startAction.identifier)} renders to ${json.length} characters, ` +
        `more than the ${MAX_FLOW_CONTENT_LENGTH} Amazon Connect accepts; move some of its actions into a flow module`,
      scope,
    );
  }
  return json;
}

/**
 * Walk the transitions out of `startAction` breadth-first and collect every
 * action reachable from it.
 *
 * The start action comes first, and the rest follow in the order they were
 * discovered, so the rendered document is stable across synthesis.
 */
export function collectActions(scope: Construct, startAction: Action): Action[] {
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
        scope,
      );
    }
    byIdentifier.set(action.identifier, action);
    collected.push(action);

    queue.push(...action.outboundActions);
  }

  return collected;
}
