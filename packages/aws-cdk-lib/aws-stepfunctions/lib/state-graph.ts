import { FieldUtils } from './fields';
import type { StateMachine } from './state-machine';
import { DistributedMap } from './states/distributed-map';
import type { State } from './states/state';
import { QueryLanguage } from './types';
import * as iam from '../../aws-iam';
import type { Duration } from '../../core';
import { Annotations, Arn, ArnFormat, Stack, UnscopedValidationError, ValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';

/**
 * State fields that Step Functions rejects if the query language is JSONata
 */
const JSON_PATH_ONLY_FIELDS = [
  'InputPath',
  'Parameters',
  'Result',
  'ResultSelector',
  'ResultPath',
  'OutputPath',
  'ItemsPath',
  'MaxConcurrencyPath',
  'ToleratedFailurePercentagePath',
  'ToleratedFailureCountPath',
  'SecondsPath',
  'TimestampPath',
  'TimeoutSecondsPath',
  'HeartbeatSecondsPath',
  'ErrorPath',
  'CausePath',
];

/**
 * A collection of connected states
 *
 * A StateGraph is used to keep track of all states that are connected (have
 * transitions between them). It does not include the substatemachines in
 * a Parallel's branches: those are their own StateGraphs, but the graphs
 * themselves have a hierarchical relationship as well.
 *
 * By assigning states to a definitive StateGraph, we verify that no state
 * machines are constructed. In particular:
 *
 * - Every state object can only ever be in 1 StateGraph, and not inadvertently
 *   be used in two graphs.
 * - Every stateId must be unique across all states in the entire state
 *   machine.
 *
 * All policy statements in all states in all substatemachines are bubbled so
 * that the top-level StateMachine instantiation can read them all and add
 * them to the IAM Role.
 *
 * You do not need to instantiate this class; it is used internally.
 */
export class StateGraph {
  /**
   * Set a timeout to render into the graph JSON.
   *
   * Read/write. Only makes sense on the top-level graph, subgraphs
   * do not support this feature.
   *
   * @default No timeout
   */
  public timeout?: Duration;

  /**
   * The accumulated policy statements
   */
  public readonly policyStatements = new Array<iam.PolicyStatement>();

  /**
   * All states in this graph
   */
  private readonly allStates = new Set<State>();

  /**
   * A mapping of stateId `->` Graph for all states in this graph and subgraphs
   */
  private readonly allContainedStates = new Map<string, StateGraph>();

  /**
   * Containing graph of this graph
   */
  private superGraph?: StateGraph;

  /**
   * @param startState - state that gets executed when the state machine is launched
   * @param graphDescription - description of the state machine
   */
  constructor(public readonly startState: State, private readonly graphDescription: string) {
    this.allStates.add(startState);
    startState.bindToGraph(this);
  }

  /**
   * Register a state as part of this graph
   *
   * Called by State.bindToGraph().
   */
  public registerState(state: State) {
    this.registerContainedState(state.stateId, this);
    this.allStates.add(state);
  }

  /**
   * Register a Policy Statement used by states in this graph
   */
  public registerPolicyStatement(statement: iam.PolicyStatement) {
    if (this.superGraph) {
      this.superGraph.registerPolicyStatement(statement);
    } else {
      this.policyStatements.push(statement);
    }
  }

  /**
   * Register this graph as a child of the given graph
   *
   * Resource changes will be bubbled up to the given graph.
   */
  public registerSuperGraph(graph: StateGraph) {
    if (this.superGraph === graph) { return; }
    if (this.superGraph) {
      throw new UnscopedValidationError(lit`StateGraphAlreadyRegistered`, 'Every StateGraph can only be registered into one other StateGraph');
    }
    this.superGraph = graph;
    this.pushContainedStatesUp(graph);
    this.pushPolicyStatementsUp(graph);
  }

  /**
   * Return the Amazon States Language JSON for this graph
   */
  public toGraphJson(queryLanguage?: QueryLanguage): object {
    const states: any = {};
    for (const state of this.allStates) {
      const stateJson = state.toStateJson(queryLanguage);
      if (queryLanguage === QueryLanguage.JSONATA) {
        checkJsonPathInJsonata(state, stateJson);
      }
      states[state.stateId] = stateJson;
    }

    return {
      StartAt: this.startState.stateId,
      States: states,
      TimeoutSeconds: this.timeout && this.timeout.toSeconds(),
    };
  }

  /**
   * Return a string description of this graph
   */
  public toString() {
    const someNodes = Array.from(this.allStates).slice(0, 3).map(x => x.stateId);
    if (this.allStates.size > 3) { someNodes.push('...'); }
    return `${this.graphDescription} (${someNodes.join(', ')})`;
  }

  /**
   * Register a stateId and graph where it was registered
   */
  private registerContainedState(stateId: string, graph: StateGraph) {
    if (this.superGraph) {
      this.superGraph.registerContainedState(stateId, graph);
    } else {
      const existingGraph = this.allContainedStates.get(stateId);
      if (existingGraph) {
        throw new UnscopedValidationError(lit`DuplicateStateId`, `State with name '${stateId}' occurs in both ${graph} and ${existingGraph}. All states must have unique names.` );
      }

      this.allContainedStates.set(stateId, graph);
    }
  }

  /**
   * Push all contained state info up to the given super graph
   */
  private pushContainedStatesUp(superGraph: StateGraph) {
    for (const [stateId, graph] of this.allContainedStates) {
      superGraph.registerContainedState(stateId, graph);
    }
  }

  /**
   * Push all policy statements to into the given super graph
   */
  private pushPolicyStatementsUp(superGraph: StateGraph) {
    for (const policyStatement of this.policyStatements) {
      superGraph.registerPolicyStatement(policyStatement);
    }
  }

  /**
   * Binds this StateGraph to the StateMachine it defines and updates state machine permissions if there are DistributedMap states.
   */
  public bind(stateMachine: StateMachine) {
    const distributedMapStates = this.getAllStatesInThisAndChildStateGraphs()
      .filter(state => DistributedMap.isDistributedMap(state))
      .map(state => state.toStateJson() as any);

    if (distributedMapStates.length === 0) return;

    const distributedMapPolicy = new iam.Policy(stateMachine, 'DistributedMapPolicy');
    stateMachine.role.attachInlinePolicy(distributedMapPolicy);
    stateMachine.grantStartExecution(distributedMapPolicy);
    stateMachine.grantExecution(distributedMapPolicy, 'states:DescribeExecution', 'states:StopExecution');

    const hasAnyUnlabeledDistributedMapStates = distributedMapStates.find(stateJson => stateJson.Label === undefined);
    if (hasAnyUnlabeledDistributedMapStates) {
      iam.Grant.addToPrincipal({
        grantee: distributedMapPolicy,
        actions: ['states:RedriveExecution'],
        resourceArns: [this.getStateMachineExecutionArnWithLabel(stateMachine, '*')],
      });
      return;
    }

    const distributedMapLabeledExecutionArns = distributedMapStates
      .map(stateJson => this.getStateMachineExecutionArnWithLabel(stateMachine, stateJson.Label));
    iam.Grant.addToPrincipal({
      grantee: distributedMapPolicy,
      actions: ['states:RedriveExecution'],
      resourceArns: distributedMapLabeledExecutionArns,
    });
  }

  /**
   * Helper method for returning executionArn with mapRunLabel
   */
  private getStateMachineExecutionArnWithLabel(stateMachine: StateMachine, mapRunLabel: string) {
    return Stack.of(stateMachine).formatArn({
      resource: 'execution',
      service: 'states',
      resourceName: `${Arn.split(stateMachine.stateMachineArn, ArnFormat.COLON_RESOURCE_NAME).resourceName}/${mapRunLabel}:*`,
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    });
  }

  /**
   * Returns all the states referenced in this StateGraph and all child StateGraphs
   */
  private getAllStatesInThisAndChildStateGraphs(): State[] {
    const discoveredStateGraphs = new Set<StateGraph>();
    const stateGraphsToSearch: StateGraph[] = [this];

    // Do a BFS of all sub graphs
    while (stateGraphsToSearch.length > 0) {
      const stateGraph = stateGraphsToSearch.pop()!;

      discoveredStateGraphs.add(stateGraph);
      Array.from(stateGraph.allContainedStates.values())
        .filter(subGraph => !discoveredStateGraphs.has(subGraph))
        .forEach(subGraph => stateGraphsToSearch.push(subGraph));
    }

    return Array.from(discoveredStateGraphs)
      .flatMap(stateGraph => Array.from(stateGraph.allStates));
  }
}

/**
 * Check that a state does not rely on JSONPath, if the state machine uses JSONata
 *
 * Fields that only exist for JSONPath always fail to deploy. A path inside of a JSONata field
 * can be deployed, but it is used as a literal string.
 */
function checkJsonPathInJsonata(state: State, stateJson: { [field: string]: any }) {
  const jsonPathFields = JSON_PATH_ONLY_FIELDS.filter(field => stateJson[field] !== undefined);
  if (jsonPathFields.length > 0) {
    throw new ValidationError(lit`JsonPathFieldsInJsonataStateMachine`,
      `'${state.node.path}' uses fields that are only supported for JSONPath (${jsonPathFields.map(field => `'${field}'`).join(', ')}), but the state machine uses JSONata. ` +
      'Use the JSONata alternatives for this state, or remove \'queryLanguage\' from the state machine and select JSONata for individual states instead', state);
  }

  for (const field of ['Arguments', 'Output', 'Assign']) {
    for (const path of FieldUtils.findReferencedPaths({ [field]: stateJson[field] })) {
      const expression = path.replace(/^\$\$/, '$states.context').replace(/^\$(?=\.|$)/, '$states.input');
      Annotations.of(state).addWarningV2('@aws-cdk/aws-stepfunctions:jsonPathInJsonataState',
        `The JSONPath '${path}' in '${field}' is not evaluated but used as a literal string, because the state machine uses JSONata. Use a JSONata expression such as '{% ${expression} %}' instead.`);
    }
  }
}
