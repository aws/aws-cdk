import { Token } from 'aws-cdk-lib';
import { ReadonlyState } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Action } from './actions/base/action';
import { collectActions, renderFlowContent, warnAboutActionLimit } from './private/graph';
import { registerRenderedFlow } from './private/reachability';

/**
 * The content of a contact flow or flow module: the Amazon Connect Customer flow
 * language document built from a graph of actions.
 *
 * Choose what the content is for with `forFlow` or `forModule`, then pass the
 * result of `render` to the `content` of a `CfnContactFlow` or
 * `CfnContactFlowModule`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-language-actions.html
 */
export class FlowContent {
  /**
   * The content of a contact flow, starting at `startAction`.
   *
   * The transitions out of `startAction` are followed to collect every action
   * in the flow, so only the first action is named here.
   *
   * @param startAction the first action to run when a contact enters the flow
   */
  public static forFlow(startAction: Action): FlowContent {
    return new FlowContent(startAction, false);
  }

  /**
   * The content of a flow module, starting at `startAction`.
   *
   * A module's content also declares the interface it presents to the flows
   * that invoke it, which Amazon Connect Customer requires on a module and rejects on a
   * contact flow. A module built this way exposes the default `Success` and
   * `Error` branches and takes no inputs.
   *
   * @param startAction the first action to run when the module is invoked
   */
  public static forModule(startAction: Action): FlowContent {
    return new FlowContent(startAction, true);
  }

  private sizeCheckRegistered = false;

  private constructor(private readonly startAction: Action, private readonly flowModule: boolean) {}

  /**
   * Render the content as a flow language document.
   *
   * The returned string is resolved at synthesis, so transitions added after
   * this call are still included. Problems with the flow as a whole are
   * reported against the start action: duplicate identifiers as errors, and
   * more actions than Amazon Connect Customer accepts as a warning.
   */
  public render(): string {
    registerRenderedFlow(this.startAction);
    if (!this.sizeCheckRegistered) {
      this.sizeCheckRegistered = true;
      this.startAction.node.addValidation({
        validate: () => {
          warnAboutActionLimit(this.startAction);
          return [];
        },
      });
    }
    return Token.asString(new FlowContentBox(this.startAction, this.flowModule));
  }
}

/**
 * A read-only box over the rendered document.
 *
 * Rendering is deferred to synthesis like `Lazy`, and, under `CDK_DEBUG`, the
 * stack traces of every transition in the flow are reported, so the `content`
 * property is attributed to the user code that built the graph.
 */
class FlowContentBox extends ReadonlyState<string> {
  constructor(private readonly startAction: Action, private readonly flowModule: boolean) {
    super('');
  }

  public get(): string {
    return renderFlowContent(this.startAction, this.flowModule);
  }

  public getMutable(): string {
    return this.get();
  }

  public getOrderedStackTraces(): ReturnType<ReadonlyState<string>['getOrderedStackTraces']> {
    const traces = collectActions(this.startAction)
      .flatMap((action) => action._transitionBoxes())
      .flatMap((box) => (box as unknown as ReadonlyState<unknown>).getOrderedStackTraces?.() ?? []);
    return traces.sort((a, b) => a.seq - b.seq);
  }

  public getStackTraces(): ReturnType<ReadonlyState<string>['getStackTraces']> {
    return this.getOrderedStackTraces().map((t) => t.trace);
  }
}
