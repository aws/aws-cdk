import type { IConstruct } from 'constructs';
import * as events from '../../../aws-events';
import * as iam from '../../../aws-iam';
import type { IKeyRef } from '../../../aws-kms';
import { CfnLogGroup, RetentionDays } from '../../../aws-logs';
import { Annotations, ArnFormat, CustomResource, RemovalPolicy, Stack, Token, ValidationError } from '../../../core';
import { ConstructReflection } from '../../../core/lib/helpers-internal';
import { Mixin } from '../../../core/lib/mixins';
import { lit } from '../../../core/lib/private/literal-string';
import { EventCaptureRuleNameProvider } from '../../../custom-resource-handlers/dist/aws-ecs/event-capture-rule-name-provider.generated';
import { RegionInfo } from '../../../region-info';
import type { ClusterEventCaptureOptions } from '../cluster';
import { CfnCluster } from '../ecs.generated';
import { consoleRuleName, eventCaptureLogGroupName, synthTimeClusterArn } from '../private/event-capture';

/**
 * Applies one or more cluster settings to an ECS cluster.
 *
 * If a setting with the same name already exists, its value is replaced.
 */
export class ClusterSettings extends Mixin {
  private readonly settings: CfnCluster.ClusterSettingsProperty[];

  constructor(settings: CfnCluster.ClusterSettingsProperty[]) {
    super();
    this.settings = settings;
  }

  public supports(construct: IConstruct): construct is CfnCluster {
    return CfnCluster.isCfnCluster(construct);
  }

  public applyTo(cluster: IConstruct): void {
    if (!this.supports(cluster)) {
      return;
    }

    const clusterSettings = Array.isArray(cluster.clusterSettings)
      ? [...cluster.clusterSettings] as any[]
      : cluster.clusterSettings === undefined
        ? []
        : [cluster.clusterSettings];

    for (const setting of this.settings) {
      const existingIndex = clusterSettings.findIndex((currentSetting) => (currentSetting as any)?.name === setting.name);
      if (existingIndex >= 0) {
        clusterSettings[existingIndex] = setting;
      } else {
        clusterSettings.push(setting);
      }
    }

    cluster.clusterSettings = clusterSettings;
  }
}

/**
 * Event capture options with all defaults applied.
 */
interface ResolvedEventCaptureOptions {
  readonly retention: RetentionDays;
  readonly removalPolicy: RemovalPolicy;
  readonly encryptionKey?: IKeyRef;
  readonly ensureConsoleEventHistory: boolean;
}

/**
 * The options event capture was first enabled with, per cluster.
 */
const appliedEventCaptureOptions = new WeakMap<CfnCluster, ResolvedEventCaptureOptions>();

/**
 * The resource type of the custom resource that computes the rule name during deployment.
 */
const EVENT_CAPTURE_RULE_NAME_RESOURCE_TYPE = 'Custom::EcsEventCaptureRuleName';

/**
 * Captures the Amazon ECS events of a cluster to CloudWatch Logs, the same way
 * the "Turn on event capture" button of the Amazon ECS console does.
 *
 * Creates a log group named `/aws/events/ecs/containerinsights/<cluster name>/performance`
 * with a resource policy that allows EventBridge to write to it, and an
 * EventBridge rule that sends the cluster's `aws.ecs` events to the log group.
 *
 * The rule only gets the name that the "Event history" tab of the Amazon ECS
 * console looks for if `ensureConsoleEventHistory` is `true`.
 *
 * The cluster name is read when the mixin is applied. Changing the
 * `clusterName` of the `CfnCluster` afterwards does not update the log group
 * name or the rule name.
 *
 * Applying the mixin to a scope, for example with `stack.with(...)`, enables
 * event capture for every `CfnCluster` below that scope. Each cluster gets its
 * own log group and rule.
 *
 * Applying the mixin to the same cluster again with the same options has no
 * effect. Applying it again with different options throws an error.
 *
 * @see https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-lifecycle-events.html
 */
export class ClusterEventCapture extends Mixin {
  private readonly options: ResolvedEventCaptureOptions;

  constructor(options: ClusterEventCaptureOptions = {}) {
    super();
    this.options = {
      retention: options.retention ?? RetentionDays.ONE_WEEK,
      removalPolicy: options.removalPolicy ?? RemovalPolicy.RETAIN,
      encryptionKey: options.encryptionKey,
      ensureConsoleEventHistory: options.ensureConsoleEventHistory ?? false,
    };
  }

  public supports(construct: IConstruct): construct is CfnCluster {
    return CfnCluster.isCfnCluster(construct);
  }

  public applyTo(cluster: IConstruct): void {
    if (!this.supports(cluster)) {
      return;
    }

    // We prefer to attach the auxiliary resources to the L2 scope if we have one
    const scope = ConstructReflection.of(cluster).defaultChildOwner ?? cluster;

    const appliedOptions = appliedEventCaptureOptions.get(cluster);
    if (appliedOptions !== undefined) {
      this.assertSameOptions(appliedOptions, scope);
      return;
    }
    appliedEventCaptureOptions.set(cluster, this.options);

    this.createResources(cluster, scope);
  }

  /**
   * Throws if event capture was already enabled on the cluster with options
   * that differ from the options of this mixin.
   */
  private assertSameOptions(appliedOptions: ResolvedEventCaptureOptions, scope: IConstruct): void {
    const fields = ['retention', 'removalPolicy', 'ensureConsoleEventHistory'] as const;
    for (const field of fields) {
      if (appliedOptions[field] !== this.options[field]) {
        throw new ValidationError(
          lit`EventCaptureConflictingOptions`,
          `event capture is already enabled for this cluster with different options: ${field} is ${JSON.stringify(appliedOptions[field])}, got ${JSON.stringify(this.options[field])}`,
          scope,
        );
      }
    }

    if (appliedOptions.encryptionKey !== this.options.encryptionKey) {
      const applied = describeKey(appliedOptions.encryptionKey);
      const requested = describeKey(this.options.encryptionKey);
      throw new ValidationError(
        lit`EventCaptureConflictingOptions`,
        `event capture is already enabled for this cluster with different options: encryptionKey is ${applied}, got ${requested === applied ? 'a different key' : requested}`,
        scope,
      );
    }
  }

  /**
   * Creates the log group and the rule that capture the cluster's events.
   *
   * If the rule has a name, either as literal text or computed by the custom
   * resource, the resource policy of the log group references the rule by a
   * formatted ARN, and the rule depends on the log group. The log group and
   * its resource policy then exist before the rule starts sending events, so
   * no events are lost.
   *
   * If CloudFormation generates the rule name, the resource policy can only
   * reference the rule by its `Arn` attribute, so the log group depends on the
   * rule. The rule targets the log group by a formatted ARN, so there is no
   * dependency cycle. Events sent before the resource policy exists are lost.
   */
  private createResources(cluster: CfnCluster, scope: IConstruct): void {
    const names = this.resolveNames(cluster, scope);

    if (names.ruleName !== undefined) {
      const ruleArn = names.stack.formatArn({
        service: 'events',
        resource: 'rule',
        resourceName: names.ruleName,
      });
      const logGroup = this.createLogGroup(scope, names, ruleArn);
      const rule = this.createRule(cluster, scope, names);
      rule.addDependency(logGroup);
    } else {
      const rule = this.createRule(cluster, scope, names);
      this.createLogGroup(scope, names, rule.attrArn);
    }
  }

  /**
   * Creates the rule that sends the cluster's `aws.ecs` events to the log group.
   *
   * The first branch of the event pattern matches events whose
   * `detail.clusterArn` is the cluster ARN. The second branch additionally
   * matches events whose `resources` contain a service ARN of the cluster.
   *
   * This uses `events.CfnRule` instead of `events.Rule`, because the event
   * pattern of `events.Rule` does not support `$or` across top-level fields.
   *
   * The target references the log group by a formatted ARN, not by an
   * attribute of the log group, so that the log group can depend on the rule.
   */
  private createRule(cluster: CfnCluster, scope: IConstruct, names: EventCaptureNames): events.CfnRule {
    const logGroupArn = names.stack.formatArn({
      service: 'logs',
      resource: 'log-group',
      resourceName: eventCaptureLogGroupName(names.clusterName),
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    });
    // The trailing slash restricts the prefix to services of this cluster,
    // e.g. `arn:aws:ecs:<region>:<account>:service/<cluster name>/<service name>`.
    const serviceArnPrefix = names.stack.formatArn({
      service: 'ecs',
      resource: 'service',
      resourceName: `${names.clusterName}/`,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });

    return new events.CfnRule(scope, 'EventCaptureRule', {
      name: names.ruleName,
      description: 'Captures Amazon ECS events of the cluster to CloudWatch Logs',
      state: 'ENABLED',
      eventPattern: {
        source: ['aws.ecs'],
        region: [names.region],
        $or: [
          { detail: { clusterArn: [cluster.attrArn] } },
          { resources: [{ prefix: serviceArnPrefix }] },
        ],
      },
      targets: [{
        id: 'EventCaptureLogGroup',
        arn: logGroupArn,
      }],
    });
  }

  /**
   * Creates the log group that the captured events are written to, with a
   * resource policy that allows the rule to write to it.
   *
   * This uses `CfnLogGroup` and a resource policy on the log group instead of
   * `logs.LogGroup` and its grant helpers:
   *
   * - The grant helpers of `AWS::Logs::LogGroup` (see
   *   `aws-logs/lib/private/default-traits.ts`) add an account-wide
   *   `AWS::Logs::ResourcePolicy`, of which there can be at most 10 per region.
   * - `logs.LogGroup` is `@propertyInjectable`, so property injectors of the
   *   user would also apply to this auxiliary log group.
   *
   * @param sourceArn - the ARN of the rule that is allowed to write to the log group
   */
  private createLogGroup(scope: IConstruct, names: EventCaptureNames, sourceArn: string): CfnLogGroup {
    const logGroupName = eventCaptureLogGroupName(names.clusterName);

    const resourcePolicyDocument = new iam.PolicyDocument({
      statements: [
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          principals: [new iam.ServicePrincipal('events.amazonaws.com')],
          actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          resources: [
            names.stack.formatArn({
              service: 'logs',
              resource: 'log-group',
              resourceName: `${logGroupName}:*`,
              arnFormat: ArnFormat.COLON_RESOURCE_NAME,
            }),
          ],
          conditions: {
            StringEquals: { 'aws:SourceAccount': names.account },
            ArnEquals: { 'aws:SourceArn': sourceArn },
          },
        }),
      ],
    });

    const logGroup = new CfnLogGroup(scope, 'EventCaptureLogGroup', {
      logGroupName,
      // RetentionDays.INFINITE means "never expire", which maps to omitting
      // RetentionInDays, the same way logs.LogGroup does it.
      retentionInDays: this.options.retention === RetentionDays.INFINITE ? undefined : this.options.retention,
      kmsKeyId: this.options.encryptionKey?.keyRef.keyArn,
      resourcePolicyDocument,
    });
    logGroup.applyRemovalPolicy(this.options.removalPolicy);

    return logGroup;
  }

  /**
   * Determines the cluster name, account and region to use in the template,
   * and the name of the rule.
   *
   * The rule only gets a name if `ensureConsoleEventHistory` is `true`. The name
   * is computed at synthesis time if the cluster ARN is fully known. Otherwise a
   * custom resource computes it during deployment.
   */
  private resolveNames(cluster: CfnCluster, scope: IConstruct): EventCaptureNames {
    const stack = Stack.of(scope);
    const clusterName = cluster.clusterName !== undefined && !Token.isUnresolved(cluster.clusterName)
      ? cluster.clusterName
      : cluster.ref;
    const names = { clusterName, stack, account: stack.account, region: stack.region };

    if (!this.options.ensureConsoleEventHistory) {
      return names;
    }

    warnIfUnverifiedPartition(stack.region, scope);

    const arn = synthTimeClusterArn({
      clusterName: cluster.clusterName,
      account: stack.account,
      region: stack.region,
    });
    if (arn !== undefined) {
      return { ...names, ruleName: consoleRuleName(arn.arn) };
    }

    const provider = EventCaptureRuleNameProvider.getOrCreateProvider(scope, EVENT_CAPTURE_RULE_NAME_RESOURCE_TYPE, {
      useCfnResponseWrapper: false,
      description: 'Lambda function that computes the Amazon ECS console event capture rule name',
    });
    const ruleNameResource = new CustomResource(scope, 'EventCaptureRuleName', {
      resourceType: EVENT_CAPTURE_RULE_NAME_RESOURCE_TYPE,
      serviceToken: provider.serviceToken,
      properties: {
        ClusterArn: cluster.attrArn,
      },
    });
    return { ...names, ruleName: ruleNameResource.getAttString('RuleName') };
  }
}

/**
 * The names that the event capture resources of a cluster are built from.
 */
interface EventCaptureNames {
  /**
   * The cluster name, either as literal text or as the `Ref` of the cluster.
   */
  readonly clusterName: string;

  /**
   * The stack that the event capture resources are created in.
   */
  readonly stack: Stack;

  /**
   * The account of the stack, possibly a token.
   */
  readonly account: string;

  /**
   * The region of the stack, possibly a token.
   */
  readonly region: string;

  /**
   * The name of the rule, either as literal text or as an attribute of the
   * custom resource that computes it.
   *
   * @default - CloudFormation generates the name of the rule
   */
  readonly ruleName?: string;
}

/**
 * Warns if the region is known at synthesis time and belongs to a partition
 * other than `aws`, where the console rule name is not verified.
 *
 * No warning is added if the region is a token or unknown to `RegionInfo`.
 *
 * @param region - the region of the stack, possibly a token
 * @param scope - the construct to add the warning to
 */
function warnIfUnverifiedPartition(region: string, scope: IConstruct): void {
  if (Token.isUnresolved(region)) {
    return;
  }
  const partition = RegionInfo.get(region).partition;
  if (partition === undefined || partition === 'aws') {
    return;
  }
  Annotations.of(scope).addWarningV2(
    '@aws-cdk/aws-ecs:eventCaptureUnverifiedPartition',
    `the name of the event capture rule that the Amazon ECS console expects is only verified in the aws partition, but this cluster is in the ${partition} partition. The "Event history" tab of the console may not show the captured events.`,
  );
}

/**
 * A readable description of a KMS key for error messages.
 */
function describeKey(key: IKeyRef | undefined): string {
  return key === undefined ? 'not set' : JSON.stringify(key.node.path);
}
