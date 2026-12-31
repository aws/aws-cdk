/**
 * One scoped action of a CloudWatch Omni access grant: actions, optionally limited to resources and conditions.
 */
export interface ScopedAction {
  /**
   * 1 to 50 actions in `service:Action` form, for example `cloudwatch:GetOmniDashboard`.
   */
  readonly actions: string[];

  /**
   * Up to 10 resource scopes that limit the actions.
   *
   * @default - the actions are not limited to resources
   */
  readonly resources?: ResourceScope[];

  /**
   * Up to 10 condition keys, each with the values it accepts.
   *
   * The keys limit which integration target a `cloudwatch:InvokeIntegration` request can name:
   * `channelNames` for Slack channels and `serviceIds` for PagerDuty services. One scoped action
   * can use one of the two keys, not both.
   *
   * Write-only in CloudFormation, so drift detection does not see it.
   *
   * @default - no conditions
   */
  readonly contextConditions?: { [key: string]: string[] };
}

/**
 * Limits scoped actions to resources of one type.
 */
export interface ResourceScope {
  /**
   * The resource type.
   */
  readonly resourceType: ScopedResourceType;

  /**
   * Up to 5 resource ARNs.
   *
   * @default - every resource of the type
   */
  readonly resourceArns?: string[];

  /**
   * Up to 3 tags that a resource must carry.
   *
   * @default - no tag condition
   */
  readonly tags?: { [key: string]: string };

  /**
   * The signal types and row conditions that filter which log and trace rows the principal reads.
   *
   * Only on `ScopedResourceType.DATASET`. The filter applies at read time and is not a containment
   * boundary: it does not filter metrics, dataset creation and export, AI-assisted summaries or
   * prompt playground runs.
   *
   * @default - rows are not limited
   */
  readonly dataScope?: DataScope;
}

/**
 * Filters the log and trace rows that a principal reads, at read time.
 *
 * Not a containment boundary: it does not filter metrics, dataset creation and export,
 * AI-assisted summaries or prompt playground runs.
 */
export interface DataScope {
  /**
   * 1 to 3 signal types that the row conditions apply to.
   *
   * The principal reads every row of a signal type this list does not name.
   */
  readonly signalTypes: SignalType[];

  /**
   * 1 to 20 groups of row conditions. A row matches when it matches every condition of any one group.
   */
  readonly rowScopeGroups: RowScopeGroup[];
}

/**
 * A group of row conditions that a row must all match.
 */
export interface RowScopeGroup {
  /**
   * 1 to 20 conditions.
   */
  readonly conditions: RowScope[];
}

/**
 * A row condition: the field must equal one of the values.
 */
export interface RowScope {
  /**
   * The field name, 1 to 256 characters, for example `service` or `attributes['env']`.
   */
  readonly field: string;

  /**
   * 1 to 100 distinct values.
   */
  readonly values: string[];
}

/**
 * A resource type that a resource scope limits scoped actions to.
 */
export class ScopedResourceType {
  /**
   * The telemetry of the space, for the query actions `GetRecords`, `GetMetricData` and `ListMetrics`.
   */
  public static readonly DATASET = new ScopedResourceType('DataSet');

  /**
   * CloudWatch Omni dashboards.
   */
  public static readonly OMNI_DASHBOARD = new ScopedResourceType('OmniDashboard');

  /**
   * Access profiles.
   */
  public static readonly ACCESS_PROFILE = new ScopedResourceType('AccessProfile');

  /**
   * CloudWatch Omni alerts.
   */
  public static readonly ALERT = new ScopedResourceType('Alert');

  /**
   * A resource type without a static member.
   *
   * @param value - the CloudFormation `ResourceType` value
   */
  public static of(value: string): ScopedResourceType {
    return new ScopedResourceType(value);
  }

  private constructor(
    /**
     * The CloudFormation `ResourceType` value.
     */
    public readonly value: string,
  ) {}
}

/**
 * A signal type that row scopes apply to.
 */
export class SignalType {
  /**
   * Log events.
   */
  public static readonly LOGS = new SignalType('LOGS');

  /**
   * Trace spans.
   */
  public static readonly TRACES = new SignalType('TRACES');

  /**
   * A signal type without a static member.
   *
   * @param value - the CloudFormation `SignalTypes` value
   */
  public static of(value: string): SignalType {
    return new SignalType(value);
  }

  private constructor(
    /**
     * The CloudFormation `SignalTypes` value.
     */
    public readonly value: string,
  ) {}
}
