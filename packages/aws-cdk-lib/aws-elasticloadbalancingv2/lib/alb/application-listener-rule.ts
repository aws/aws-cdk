import { Construct } from 'constructs';
import type { IApplicationListener } from './application-listener';
import { ListenerAction } from './application-listener-action';
import type { IApplicationTargetGroup } from './application-target-group';
import type { ListenerCondition } from './conditions';
import type { ListenerTransform } from './transforms';
import * as cdk from '../../../core';
import { ValidationError } from '../../../core/lib/errors';
import type { IArrayBox, IBox } from '../../../core/lib/helpers-internal';
import { Box } from '../../../core/lib/helpers-internal';
import { noBoxStackTraces } from '../../../core/lib/no-box-stack-traces';
import { lit } from '../../../core/lib/private/literal-string';
import { CfnListenerRule } from '../elasticloadbalancingv2.generated';
import type { IListenerAction } from '../shared/listener-action';

/**
 * Basic properties for defining a rule on a listener
 */
export interface BaseApplicationListenerRuleProps {
  /**
   * Priority of the rule
   *
   * The rule with the lowest priority will be used for every request.
   *
   * Priorities must be unique.
   */
  readonly priority: number;

  /**
   * Target groups to forward requests to.
   *
   * Only one of `action` or `targetGroups` can be specified.
   *
   * Implies a `forward` action.
   *
   * @default - No target groups.
   */
  readonly targetGroups?: IApplicationTargetGroup[];

  /**
   * Action to perform when requests are received
   *
   * Only one of `action` or `targetGroups` can be specified.
   *
   * @default - No action
   */
  readonly action?: ListenerAction;

  /**
   * Rule applies if matches the conditions.
   *
   * @see https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html
   *
   * @default - No conditions.
   */
  readonly conditions?: ListenerCondition[];

  /**
   * Transforms to apply to the request before routing to targets.
   *
   * You can add one host header rewrite transform and one URL rewrite transform per rule.
   *
   * @see https://docs.aws.amazon.com/elasticloadbalancing/latest/application/rule-transforms.html
   * @default - No transforms are applied
   */
  readonly transforms?: ListenerTransform[];
}

/**
 * Properties for defining a listener rule
 */
export interface ApplicationListenerRuleProps extends BaseApplicationListenerRuleProps {
  /**
   * The listener to attach the rule to
   */
  readonly listener: IApplicationListener;
}

/**
 * Define a new listener rule
 */
@noBoxStackTraces
export class ApplicationListenerRule extends Construct {
  /**
   * The ARN of this rule
   */
  public readonly listenerRuleArn: string;

  private readonly conditions: IArrayBox<ListenerCondition>;
  private readonly transforms: IArrayBox<ListenerTransform>;

  private readonly listener: IApplicationListener;
  private readonly _action: IBox<IListenerAction | undefined>;

  constructor(scope: Construct, id: string, props: ApplicationListenerRuleProps) {
    super(scope, id);

    this.conditions = Box.fromArray(props.conditions ?? [], { omitEmpty: false });
    this.transforms = Box.fromArray(props.transforms ?? [], { omitEmpty: false });

    this.validateTransforms();

    if (this.conditions.length === 0) {
      throw new ValidationError(lit`LeastConditions`, '\'conditions\' is required when defining a load balancing rule.', this);
    }

    const possibleActions: Array<keyof ApplicationListenerRuleProps> = ['action', 'targetGroups'];
    const providedActions = possibleActions.filter(action => props[action] !== undefined);
    if (providedActions.length > 1) {
      throw new ValidationError(lit`SpecifiedTogether`, `'${providedActions}' specified together, specify only one`, this);
    }

    if (!cdk.Token.isUnresolved(props.priority) && props.priority <= 0) {
      throw new ValidationError(lit`PriorityValueGreaterEqual`, 'Priority must have value greater than or equal to 1', this);
    }

    this._action = Box.fromValue<IListenerAction | undefined>(undefined);
    this.listener = props.listener;

    const resource = new CfnListenerRule(this, 'Resource', {
      listenerArn: props.listener.listenerArn,
      priority: props.priority,
      conditions: this.conditions.derive(_ => this.renderConditions()),
      actions: this._action.derive(a => a ? a.renderRuleActions() : []),
      transforms: this.transforms.derive(_ => this.renderTransforms()),
    });

    if (props.action) {
      this.configureAction(props.action);
    }

    if (props.targetGroups) {
      this.configureAction(ListenerAction.forward(props.targetGroups));
    }

    this.listenerRuleArn = resource.ref;

    this.node.addValidation({ validate: () => this.validateListenerRule() });
  }

  /**
   * Add a non-standard condition to this rule
   */
  public addCondition(condition: ListenerCondition) {
    this.conditions.push(condition);
  }

  /**
   * Add transforms to this rule
   */
  public addTransforms(transforms: ListenerTransform[]) {
    this.transforms.push(...transforms);
    this.validateTransforms();
  }

  /**
   * Configure the action to perform for this rule
   */
  public configureAction(action: ListenerAction) {
    // It might make sense to 'throw' here.
    //
    // However, programs may already exist out there which configured an action twice,
    // in which case the second action accidentally overwrite the initial action, and in some
    // way ended up with a program that did what the author intended. If we were to add throw now,
    // the previously working program would be broken.
    //
    // Instead, signal this through a warning.
    // @deprecate: upon the next major version bump, replace this with a `throw`
    if (this._action.get()) {
      cdk.Annotations.of(this).addWarningV2('@aws-cdk/aws-elbv2:albListnerRuleDefaultActionReplaced', 'An Action already existed on this ListenerRule and was replaced. Configure exactly one default Action.');
    }

    action.bind(this, this.listener, this);
    this._action.set(action);
  }

  /**
   * Validate the rule
   */
  private validateListenerRule() {
    if (this._action.get() === undefined) {
      return ['Listener rule needs at least one action'];
    }

    if (this.conditions.length === 0) {
      return ['Listener rule needs at least one condition'];
    }

    return [];
  }

  /**
   * Render the conditions for this rule
   */
  private renderConditions(): any {
    return Array.from(this.conditions).map(condition => condition.renderRawCondition());
  }

  /**
   * Render the transforms for this rule
   */
  private renderTransforms(): CfnListenerRule.TransformProperty[] | undefined {
    const transforms = Array.from(this.transforms);
    if (transforms.length === 0) {
      return undefined;
    }

    return transforms.map(transform => transform._render());
  }

  /**
   * Validate that at most one transform of each type is set
   */
  private validateTransforms() {
    const rendered = Array.from(this.transforms).map(transform => transform._render());
    const hostHeaderRewriteCount = rendered.filter(t => t.type === 'host-header-rewrite').length;
    const urlRewriteCount = rendered.filter(t => t.type === 'url-rewrite').length;

    if (hostHeaderRewriteCount > 1) {
      throw new ValidationError(lit`HostHeaderRewriteLimit`, 'Only one host-header-rewrite transform is allowed per rule', this);
    }
    if (urlRewriteCount > 1) {
      throw new ValidationError(lit`UrlRewriteLimit`, 'Only one url-rewrite transform is allowed per rule', this);
    }
  }
}
