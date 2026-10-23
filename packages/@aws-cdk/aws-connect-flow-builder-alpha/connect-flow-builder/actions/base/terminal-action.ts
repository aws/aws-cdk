import { Action } from './action';

/**
 * An action that ends the flow.
 *
 * A terminal action has no transitions at all, so it is always the last action
 * on any path through the flow.
 */
export abstract class TerminalAction extends Action {
  public get outboundActions(): Action[] {
    return [];
  }

  public renderTransitions(): object {
    return {};
  }
}
