import type { Construct } from 'constructs';
import { CfnDashboard } from './cloudwatch.generated';
import { Column, Row } from './layout';
import type { IVariable } from './variable';
import type { IWidget } from './widget';
import type { Duration } from '../../core';
import { Resource, Stack, Token, Annotations, ValidationError } from '../../core';
import type { IArrayBox } from '../../core/lib/helpers-internal';
import { Box, memoizedGetter } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * Specify the period for graphs when the CloudWatch dashboard loads
 */
export enum PeriodOverride {
  /**
   * Period of all graphs on the dashboard automatically adapt to the time range of the dashboard.
   */
  AUTO = 'auto',

  /**
   * Period set for each graph will be used
   */
  INHERIT = 'inherit',
}

/**
 * Properties for defining a CloudWatch Dashboard
 */
export interface DashboardProps {
  /**
   * Name of the dashboard.
   *
   * If set, must only contain alphanumerics, dash (-) and underscore (_)
   *
   * @default - automatically generated name
   */
  readonly dashboardName?: string;

  /**
   * Interval duration for metrics.
   * You can specify defaultInterval with the relative time (e.g. cdk.Duration.days(7)).
   *
   * Both properties `defaultInterval` and `start` cannot be set at once.
   *
   * @default When the dashboard loads, the defaultInterval time will be the default time range.
   */
  readonly defaultInterval?: Duration;

  /**
   * The start of the time range to use for each widget on the dashboard.
   * You can specify start without specifying end to specify a relative time range that ends with the current time.
   * In this case, the value of start must begin with -PT if you specify a time range in minutes or hours, and must begin with -P if you specify a time range in days, weeks, or months.
   * You can then use M, H, D, W and M as abbreviations for
   * minutes, hours, days, weeks and months. For example, -PT8H shows the last 8 hours and -P3M shows the last three months.
   * You can also use start along with an end field, to specify an absolute time range.
   * When specifying an absolute time range, use the ISO 8601 format. For example, 2018-12-17T06:00:00.000Z.
   *
   * Both properties `defaultInterval` and `start` cannot be set at once.
   *
   * @default When the dashboard loads, the start time will be the default time range.
   */
  readonly start?: string;

  /**
   * The end of the time range to use for each widget on the dashboard when the dashboard loads.
   * If you specify a value for end, you must also specify a value for start.
   * Specify an absolute time in the ISO 8601 format. For example, 2018-12-17T06:00:00.000Z.
   *
   * @default When the dashboard loads, the end date will be the current time.
   */
  readonly end?: string;

  /**
   * Use this field to specify the period for the graphs when the dashboard loads.
   * Specifying `Auto` causes the period of all graphs on the dashboard to automatically adapt to the time range of the dashboard.
   * Specifying `Inherit` ensures that the period set for each graph is always obeyed.
   *
   * @default Auto
   */
  readonly periodOverride?: PeriodOverride;

  /**
   * Initial set of widgets on the dashboard
   *
   * One array represents a row of widgets.
   *
   * @default - No widgets
   */
  readonly widgets?: IWidget[][];

  /**
   * A list of dashboard variables
   *
   * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch_dashboard_variables.html#cloudwatch_dashboard_variables_types
   *
   * @default - No variables
   */
  readonly variables?: IVariable[];
}

/**
 * A CloudWatch dashboard
 */
@propertyInjectable
export class Dashboard extends Resource {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.Dashboard';
  /**
   * The name of this dashboard
   *
   * @attribute
   */
  @memoizedGetter
  get dashboardName(): string {
    return this.getResourceNameAttribute(this.resource.ref);
  }

  /**
   * ARN of this dashboard
   *
   * @attribute
   */
  public readonly dashboardArn: string;

  private readonly rows: IArrayBox<IWidget> = Box.fromArray([], { omitEmpty: false });

  private readonly variables: IArrayBox<IVariable> = Box.fromArray([], { omitEmpty: false });
  private readonly resource: CfnDashboard;

  constructor(scope: Construct, id: string, props: DashboardProps = {}) {
    super(scope, id, {
      physicalName: props.dashboardName,
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    {
      const { dashboardName } = props;
      if (dashboardName && !Token.isUnresolved(dashboardName) && !dashboardName.match(/^[\w-]+$/)) {
        throw new ValidationError(lit`InvalidDashboardName`, [
          `The value ${dashboardName} for field dashboardName contains invalid characters.`,
          'It can only contain alphanumerics, dash (-) and underscore (_).',
        ].join(' '), this);
      }
    }

    if (props.start !== undefined && props.defaultInterval !== undefined) {
      throw new ValidationError(lit`BothPropertiesDefaultIntervalStart`, 'both properties defaultInterval and start cannot be set at once', this);
    }

    if (props.end !== undefined && props.start === undefined) {
      throw new ValidationError(lit`SpecifyValue`, 'If you specify a value for end, you must also specify a value for start.', this);
    }

    const dashboard = new CfnDashboard(this, 'Resource', {
      dashboardName: this.physicalName,
      // eslint-disable-next-line @cdklabs/no-unconditional-token-allocation
      dashboardBody: Token.asString(
        Box.combine({ rows: this.rows, variables: this.variables }, ({ rows, variables }) => {
          const column = new Column(...rows);
          column.position(0, 0);
          return Stack.of(this).toJsonString({
            start: props.defaultInterval !== undefined ? `-${props.defaultInterval?.toIsoString()}` : props.start,
            end: props.defaultInterval !== undefined ? undefined : props.end,
            periodOverride: props.periodOverride,
            widgets: column.toJson(),
            variables: variables.length > 0 ? variables.map(variable => variable.toJson()) : undefined,
          });
        }),
      ),
    });

    this.resource = dashboard;

    // CloudWatch rejects metric widgets that have neither metrics nor an alarm annotation.
    // Validated after construction because metrics can be added later (e.g. GraphWidget.addLeftMetric()).
    this.node.addValidation({
      validate: () => [...this.rows]
        .flatMap(w => w.toJson())
        .filter(w => w.type === 'metric' && w.properties?.metrics === undefined && w.properties?.annotations?.alarms === undefined)
        .map(w => `metric widget ${JSON.stringify(w.properties?.title ?? '(untitled)')} has no metrics, add at least one metric to it or remove it from the dashboard`),
    });

    (props.widgets || []).forEach(row => {
      this.addWidgets(...row);
    });

    (props.variables || []).forEach(variable => this.addVariable(variable));

    this.dashboardArn = Stack.of(this).formatArn({
      service: 'cloudwatch',
      resource: 'dashboard',
      region: '',
      resourceName: this.physicalName,
    });
  }

  /**
   * Add a widget to the dashboard.
   *
   * Widgets given in multiple calls to add() will be laid out stacked on
   * top of each other.
   *
   * Multiple widgets added in the same call to add() will be laid out next
   * to each other. **However**, keep in mind that CloudWatch will vertically
   * compact your dashboard. That means that if there is unused space
   * above a widget, it will be shifted upwards as far as possible to fill
   * that space. Add empty `TextWidget`s as a spacer in the row above
   * your widgets you need to keep multiple side-by-side widgets
   * consistently spaced.
   */
  @MethodMetadata()
  public addWidgets(...widgets: IWidget[]) {
    if (widgets.length === 0) {
      return;
    }

    const warnings = allWidgetsDeep(widgets).reduce((prev, curr) => {
      return {
        ...prev,
        ...curr.warningsV2,
      };
    }, {} as { [id: string]: string });
    for (const [id, message] of Object.entries(warnings ?? {})) {
      Annotations.of(this).addWarningV2(id, message);
    }

    const w = widgets.length > 1 ? new Row(...widgets) : widgets[0];
    this.rows.push(w);
  }

  /**
   * Add a variable to the dashboard.
   *
   * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch_dashboard_variables.html
   */
  @MethodMetadata()
  public addVariable(variable: IVariable) {
    this.variables.push(variable);
  }
}

function allWidgetsDeep(ws: IWidget[]) {
  const ret = new Array<IWidget>();
  ws.forEach(recurse);
  return ret;

  function recurse(w: IWidget) {
    ret.push(w);
    if (hasSubWidgets(w)) {
      w.widgets.forEach(recurse);
    }
  }
}

function hasSubWidgets(w: IWidget): w is IWidget & { widgets: IWidget[] } {
  return 'widgets' in w;
}
