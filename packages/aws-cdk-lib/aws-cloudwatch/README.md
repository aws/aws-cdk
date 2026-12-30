# Amazon CloudWatch Construct Library


## Metric objects

Metric objects represent a metric that is emitted by AWS services or your own
application, such as `CPUUsage`, `FailureCount` or `Bandwidth`.

Metric objects can be constructed directly or are exposed by resources as
attributes. Resources that expose metrics will have functions that look
like `metricXxx()` which will return a Metric object, initialized with defaults
that make sense.

For example, `lambda.Function` objects have the `fn.metricErrors()` method, which
represents the amount of errors reported by that Lambda function:

```ts
declare const fn: lambda.Function;

const errors = fn.metricErrors();
```

`Metric` objects can be account and region aware. You can specify `account` and `region` as properties of the metric, or use the `metric.attachTo(Construct)` method. `metric.attachTo()` will automatically copy the `region` and `account` fields of the `Construct`, which can come from anywhere in the Construct tree.

You can also instantiate `Metric` objects to reference any
[published metric](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/aws-services-cloudwatch-metrics.html)
that's not exposed using a convenience method on the CDK construct.
For example:

```ts
const hostedZone = new route53.HostedZone(this, 'MyHostedZone', { zoneName: "example.org" });
const metric = new cloudwatch.Metric({
  namespace: 'AWS/Route53',
  metricName: 'DNSQueries',
  dimensionsMap: {
    HostedZoneId: hostedZone.hostedZoneId
  }
});
```

### Instantiating a new Metric object

If you want to reference a metric that is not yet exposed by an existing construct,
you can instantiate a `Metric` object to represent it. For example:

```ts
const metric = new cloudwatch.Metric({
  namespace: 'MyNamespace',
  metricName: 'MyMetric',
  dimensionsMap: {
    ProcessingStep: 'Download'
  }
});
```

### Metric ID

Metrics can be assigned a unique identifier using the `id` property. This is
useful when referencing metrics in math expressions:

```ts
const metric = new cloudwatch.Metric({
  namespace: 'AWS/Lambda',
  metricName: 'Invocations',
  dimensionsMap: {
    FunctionName: 'MyFunction'
  },
  id: 'invocations'
});
```

The `id` must start with a lowercase letter and can only contain letters, numbers, and underscores.

### Metric Visible
Metrics can be hidden from dashboard graphs using the `visible` property:

```ts
declare const fn: lambda.Function;

const metric = fn.metricErrors({
  visible: false
});
```

By default, all metrics are visible (`visible: true`). Setting `visible: false`
hides the metric from dashboard visualizations while still allowing it to be
used in math expressions given that it has an `id` set to it.

### Metric Math

Math expressions are supported by instantiating the `MathExpression` class.
For example, a math expression that sums two other metrics looks like this:

```ts
declare const fn: lambda.Function;

const allProblems = new cloudwatch.MathExpression({
  expression: "errors + throttles",
  usingMetrics: {
    errors: fn.metricErrors(),
    throttles: fn.metricThrottles(),
  }
});
```

You can use `MathExpression` objects like any other metric, including using
them in other math expressions:

```ts
declare const fn: lambda.Function;
declare const allProblems: cloudwatch.MathExpression;

const problemPercentage = new cloudwatch.MathExpression({
  expression: "(problems / invocations) * 100",
  usingMetrics: {
    problems: allProblems,
    invocations: fn.metricInvocations()
  }
});
```

Like `Metric`, a `MathExpression` can be hidden from a graph by setting
`visible: false`. This keeps the expression available (for example, as an input
to another expression) while removing its line from the widget:

```ts
declare const fn: lambda.Function;
declare const dashboard: cloudwatch.Dashboard;

const errorRate = new cloudwatch.MathExpression({
  expression: "errors / invocations * 100",
  usingMetrics: {
    errors: fn.metricErrors(),
    invocations: fn.metricInvocations(),
  },
  visible: false,
});

dashboard.addWidgets(new cloudwatch.GraphWidget({
  left: [fn.metricInvocations(), errorRate],
}));
```

The array form of `MAX`, `MIN`, `AVG` and `SUM` (for example `MAX([m1, m2])`)
only accepts time series. CloudWatch rejects an array that mixes a metric with a
scalar number, so an alarm using it fails to deploy.
See [Metric math syntax and functions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/using-metric-math.html#metric-math-syntax-functions-list)
for the arguments each function accepts.

### Metric ID Usage in Math Expressions

When metrics have custom IDs, you can reference them directly in math expressions.

```ts
declare const fn: lambda.Function;

const invocations = fn.metricInvocations({
  id: 'lambda_invocations',
});

const errors = fn.metricErrors({
  id: 'lambda_errors',
});
```

When metrics have predefined IDs, they can be referenced directly in math expressions by their ID without requiring the `usingMetrics` property.

```ts
const errorRate = new cloudwatch.MathExpression({
  expression: 'lambda_errors / lambda_invocations * 100',
  label: 'Error Rate (%)',
});
```

### Search Expressions

Search expressions allow you to dynamically discover and display metrics that match specific criteria, making them ideal for monitoring dynamic infrastructure where the exact metrics aren't known in advance. A single search expression can return up to 500 time series.


#### Using SearchExpression Class

Following is an example of a search expression that returns all CPUUtilization metrics with the graph showing the Average statistic with an aggregation period of 5 minutes:

```ts
const cpuUtilization = new cloudwatch.SearchExpression({
  expression: "SEARCH('{AWS/EC2,InstanceId} MetricName=\"CPUUtilization\"', 'Average', 900)",
  label: 'EC2 CPU Utilization',
  color: '#ff7f0e',
});
```

Cross-account and cross-region search expressions are also supported. Use
the `searchAccount` and `searchRegion` properties to specify the account
and/or region to evaluate the search expression against.

```ts
const crossAccountSearch = new cloudwatch.SearchExpression({
  expression: "SEARCH('{AWS/Lambda,FunctionName} MetricName=\"Invocations\"', 'Sum', 300)",
  searchAccount: '123456789012',
  searchRegion: 'us-west-2',
  label: 'Production Lambda Invocations',
});
```

Like `Metric` and `MathExpression`, a `SearchExpression` can be hidden from a
graph by setting `visible: false`. The time series stay on the widget without
being rendered, so they can still be toggled on in the CloudWatch console:

```ts
declare const dashboard: cloudwatch.Dashboard;

const hiddenSearch = new cloudwatch.SearchExpression({
  expression: "SEARCH('{AWS/EC2,InstanceId} MetricName=\"CPUUtilization\"', 'Average', 300)",
  label: 'EC2 CPU Utilization',
  visible: false,
});

dashboard.addWidgets(new cloudwatch.GraphWidget({
  left: [hiddenSearch],
}));
```

### Aggregation

To graph or alarm on metrics you must aggregate them first, using a function
like `Average` or a percentile function like `P99`. By default, most Metric objects
returned by CDK libraries will be configured as `Average` over `300 seconds` (5 minutes).
The exception is if the metric represents a count of discrete events, such as
failures. In that case, the Metric object will be configured as `Sum` over `300
seconds`, i.e. it represents the number of times that event occurred over the
time period.

If you want to change the default aggregation of the Metric object (for example,
the function or the period), you can do so by passing additional parameters
to the metric function call:

```ts
declare const fn: lambda.Function;

const minuteErrorRate = fn.metricErrors({
  statistic: cloudwatch.Stats.AVERAGE,
  period: Duration.minutes(1),
  label: 'Lambda failure rate'
});
```

The `statistic` field accepts a `string`; the `cloudwatch.Stats` object has a
number of predefined factory functions that help you constructs strings that are
appropriate for CloudWatch. The `metricErrors` function also allows changing the
metric label or color, which will be useful when embedding them in graphs (see
below).

> Rates versus Sums
>
> The reason for using `Sum` to count discrete events is that *some* events are
> emitted as either `0` or `1` (for example `Errors` for a Lambda) and some are
> only emitted as `1` (for example `NumberOfMessagesPublished` for an SNS
> topic).
>
> In case `0`-metrics are emitted, it makes sense to take the `Average` of this
> metric: the result will be the fraction of errors over all executions.
>
> If `0`-metrics are not emitted, the `Average` will always be equal to `1`,
> and not be very useful.
>
> In order to simplify the mental model of `Metric` objects, we default to
> aggregating using `Sum`, which will be the same for both metrics types. If you
> happen to know the Metric you want to alarm on makes sense as a rate
> (`Average`) you can always choose to change the statistic.

### Available Aggregation Statistics

For your metrics aggregation, you can use the following statistics:

| Statistic                |    Short format     |                 Long format                  | Factory name         |
| ------------------------ | :-----------------: | :------------------------------------------: | -------------------- |
| SampleCount (n)          |         ❌          |                      ❌                      | `Stats.SAMPLE_COUNT` |
| Average (avg)            |         ❌          |                      ❌                      | `Stats.AVERAGE`      |
| Sum                      |         ❌          |                      ❌                      | `Stats.SUM`          |
| Minimum (min)            |         ❌          |                      ❌                      | `Stats.MINIMUM`      |
| Maximum (max)            |         ❌          |                      ❌                      | `Stats.MAXIMUM`      |
| Interquartile mean (IQM) |         ❌          |                      ❌                      | `Stats.IQM`          |
| Percentile (p)           |        `p99`        |                      ❌                      | `Stats.p(99)`        |
| Winsorized mean (WM)     | `wm99` = `WM(:99%)` | `WM(x:y) \| WM(x%:y%) \| WM(x%:) \| WM(:y%)` | `Stats.wm(10, 90)`   |
| Trimmed count (TC)       | `tc99` = `TC(:99%)` | `TC(x:y) \| TC(x%:y%) \| TC(x%:) \| TC(:y%)` | `Stats.tc(10, 90)`   |
| Trimmed sum (TS)         | `ts99` = `TS(:99%)` | `TS(x:y) \| TS(x%:y%) \| TS(x%:) \| TS(:y%)` | `Stats.ts(10, 90)`   |
| Percentile rank (PR)     |         ❌          |        `PR(x:y) \| PR(x:) \| PR(:y)`         | `Stats.pr(10, 5000)` |

The most common values are provided in the `cloudwatch.Stats` class. You can provide any string if your statistic is not in the class.

Read more at [CloudWatch statistics definitions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Statistics-definitions.html).

```ts
declare const hostedZone: route53.HostedZone;

new cloudwatch.Metric({
  namespace: 'AWS/Route53',
  metricName: 'DNSQueries',
  dimensionsMap: {
    HostedZoneId: hostedZone.hostedZoneId
  },
  statistic: cloudwatch.Stats.SAMPLE_COUNT,
  period: Duration.minutes(5)
});

new cloudwatch.Metric({
  namespace: 'AWS/Route53',
  metricName: 'DNSQueries',
  dimensionsMap: {
    HostedZoneId: hostedZone.hostedZoneId
  },
  statistic: cloudwatch.Stats.p(99),
  period: Duration.minutes(5)
});

new cloudwatch.Metric({
  namespace: 'AWS/Route53',
  metricName: 'DNSQueries',
  dimensionsMap: {
    HostedZoneId: hostedZone.hostedZoneId
  },
  statistic: 'TS(7.5%:90%)',
  period: Duration.minutes(5)
});
```

### Labels

Metric labels are displayed in the legend of graphs that include the metrics.

You can use [dynamic labels](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/graph-dynamic-labels.html)
to show summary information about the displayed time series
in the legend. For example, if you use:

```ts
declare const fn: lambda.Function;

const minuteErrorRate = fn.metricErrors({
  statistic: cloudwatch.Stats.SUM,
  period: Duration.hours(1),

  // Show the maximum hourly error count in the legend
  label: '[max: ${MAX}] Lambda failure rate',
});
```

As the metric label, the maximum value in the visible range will
be shown next to the time series name in the graph's legend.

If the metric is a math expression producing more than one time series, the
maximum will be individually calculated and shown for each time series produce
by the math expression.

## Alarms

Alarms can be created on metrics in one of two ways. Either create an `Alarm`
object, passing the `Metric` object to set the alarm on:

```ts
declare const fn: lambda.Function;

new cloudwatch.Alarm(this, 'Alarm', {
  metric: fn.metricErrors(),
  threshold: 100,
  evaluationPeriods: 2,
});
```

Alternatively, you can call `metric.createAlarm()`:

```ts
declare const fn: lambda.Function;

fn.metricErrors().createAlarm(this, 'Alarm', {
  threshold: 100,
  evaluationPeriods: 2,
});
```

The most important properties to set while creating an Alarms are:

- `threshold`: the value to compare the metric against.
- `comparisonOperator`: the comparison operation to use, defaults to `metric >= threshold`.
- `evaluationPeriods`: how many consecutive periods the metric has to be
  breaching the threshold for the alarm to trigger.

To create a cross-account alarm, make sure you have enabled [cross-account functionality](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Cross-Account-Cross-Region.html) in CloudWatch. Then, set the `account` property in the `Metric` object either manually or via the `metric.attachTo()` method.

Please note that it is **not possible** to:

- Create a cross-Account alarm that has `evaluateLowSampleCountPercentile: "ignore"`. The reason is that the only
  way to pass an AccountID is to use the [`Metrics` field of the Alarm resource](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-resource-cloudwatch-alarm.html#cfn-cloudwatch-alarm-metrics). If we use the `Metrics` field, the CloudWatch event that is
  used to evaluate the Alarm doesn't have a `SampleCount` field anymore ("[When CloudWatch evaluates alarms, periods are aggregated into single data points](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Create-alarm-on-metric-math-expression.html)"). The result is that the Alarm cannot evaluate at all.
- Create a cross-Region alarm ([source](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Cross-Account-Cross-Region.html)).

### Alarm warm-up periods

A warm-up period delays alarm evaluation after an alarm is created. This reduces noise while a new
resource or service starts to publish data: during warm-up the alarm stays in `INSUFFICIENT_DATA` and
does not perform alarm actions. By default the warm-up ends early as soon as enough metric data is
available to fill the evaluation window (`period` x `evaluationPeriods`); set
`onlyStartEvaluatingAfterWarmUpPeriodEnds` to wait for the whole warm-up period instead.

```ts
declare const fn: lambda.Function;

new cloudwatch.Alarm(this, 'Alarm', {
  metric: fn.metricErrors(),
  threshold: 100,
  evaluationPeriods: 2,
  warmUpConfiguration: {
    warmUpPeriod: Duration.minutes(10),
    onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
  },
});
```

`warmUpPeriod` must be a whole number of minutes between 1 minute and 2 days (2880 minutes).

Warm-up applies once, when the alarm is created. Changing `warmUpConfiguration` on an alarm that is still
in its warm-up period changes or ends the warm-up; other updates to the alarm leave the warm-up in progress.
Adding or changing `warmUpConfiguration` on an alarm whose warm-up has already ended updates the stored
configuration but does not start a new warm-up period.

Warm-up is available for metric alarms, including metric math, Metrics Insights queries (with or without
`GROUP BY`) and `AnomalyDetectionAlarm`. It is not available for `PromQLAlarm` or `CompositeAlarm`.
See [Alarm warm-up periods](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-warm-up.html)
in the CloudWatch User Guide.

### Alarm Actions

To add actions to an alarm, use the integration classes from the
`aws-cdk-lib/aws-cloudwatch-actions` package. For example, to post a message to
an SNS topic when an alarm breaches, do the following:

```ts
import * as cw_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
declare const alarm: cloudwatch.Alarm;

const topic = new sns.Topic(this, 'Topic');
alarm.addAlarmAction(new cw_actions.SnsAction(topic));
```

#### Notification formats

Alarms can be created in one of two "formats":

- With "top-level parameters" (these are the classic style of CloudWatch Alarms).
- With a list of metrics specifications (these are the modern style of CloudWatch Alarms).

For backwards compatibility, CDK will try to create classic, top-level CloudWatch alarms
as much as possible, unless you are using features that cannot be expressed in that format.
Features that require the new-style alarm format are:

- Metric math
- Cross-account metrics
- Labels

The difference between these two does not impact the functionality of the alarm
in any way, *except* that the format of the notifications the Alarm generates is
different between them. This affects both the notifications sent out over SNS,
as well as the EventBridge events generated by this Alarm. If you are writing
code to consume these notifications, be sure to handle both formats.

### Composite Alarms

[Composite Alarms](https://aws.amazon.com/about-aws/whats-new/2020/03/amazon-cloudwatch-now-allows-you-to-combine-multiple-alarms/)
can be created from existing Alarm resources.

```ts
declare const alarm1: cloudwatch.Alarm;
declare const alarm2: cloudwatch.Alarm;
declare const alarm3: cloudwatch.Alarm;
declare const alarm4: cloudwatch.Alarm;

const alarmRule = cloudwatch.AlarmRule.anyOf(
  cloudwatch.AlarmRule.allOf(
    cloudwatch.AlarmRule.anyOf(
      alarm1,
      cloudwatch.AlarmRule.fromAlarm(alarm2, cloudwatch.AlarmState.OK),
      alarm3,
    ),
    cloudwatch.AlarmRule.not(cloudwatch.AlarmRule.fromAlarm(alarm4, cloudwatch.AlarmState.INSUFFICIENT_DATA)),
    // AT_LEAST with count: at least 2 of these alarms must be in ALARM state
    cloudwatch.AlarmRule.atLeast(cloudwatch.AlarmState.ALARM, {
      operands: [alarm1, alarm2, alarm3],
      threshold: cloudwatch.AtLeastThreshold.count(2),
    }),
    // AT_LEAST with percentage and NOT: at least 60% must NOT be in OK state
    cloudwatch.AlarmRule.atLeastNot(cloudwatch.AlarmState.OK, {
      operands: [alarm1, alarm2, alarm3],
      threshold: cloudwatch.AtLeastThreshold.percentage(60),
    }),
  ),
  cloudwatch.AlarmRule.fromBoolean(false),
);

new cloudwatch.CompositeAlarm(this, 'MyAwesomeCompositeAlarm', {
  alarmRule,
});
```

#### Actions Suppressor

If you want to disable actions of a Composite Alarm based on a certain condition, you can use [Actions Suppression](https://www.amazonaws.cn/en/new/2022/amazon-cloudwatch-supports-composite-alarm-actions-suppression/).

```ts
declare const alarm1: cloudwatch.Alarm;
declare const alarm2: cloudwatch.Alarm;
declare const onAlarmAction: cloudwatch.IAlarmAction;
declare const onOkAction: cloudwatch.IAlarmAction;
declare const actionsSuppressor: cloudwatch.Alarm;

const alarmRule = cloudwatch.AlarmRule.anyOf(alarm1, alarm2);

const myCompositeAlarm = new cloudwatch.CompositeAlarm(this, 'MyAwesomeCompositeAlarm', {
  alarmRule,
  actionsSuppressor,
});
myCompositeAlarm.addAlarmAction(onAlarmAction);
myCompositeAlarm.addOkAction(onOkAction);
```

In the provided example, if `actionsSuppressor` is in `ALARM` state, `onAlarmAction` won't be triggered even if `myCompositeAlarm` goes into `ALARM` state.
Similar, if `actionsSuppressor` is in `ALARM` state and `myCompositeAlarm` goes from `ALARM` into `OK` state, `onOkAction` won't be triggered.

### Wall clock evaluation windows

By default, an alarm evaluates the most recent data points as they arrive (a *sliding window*).
You can instead align the evaluated range to fixed clock boundaries that match the alarm's period,
such as the top of the hour, midnight, or the start of the calendar week (a *wall clock window*).
Choose a wall clock window when monitoring is tied to a business or calendar period; it also avoids
false alarms that can occur when events span rolling window boundaries.

```ts
declare const metric: cloudwatch.Metric;

new cloudwatch.Alarm(this, 'WallClockAlarm', {
  metric: metric.with({ period: Duration.hours(1) }),
  threshold: 100,
  evaluationPeriods: 1,
  evaluationWindow: cloudwatch.EvaluationWindow.wallClockWindow({ timeZone: TimeZone.AMERICA_NEW_YORK }),
});
```

The optional `timeZone` determines where the clock boundaries fall. Use a predefined IANA zone such as
`TimeZone.AMERICA_NEW_YORK` or `TimeZone.ASIA_KOLKATA`, or `TimeZone.of()` with a fixed UTC offset
(`'+05:30'`, `'-08:00'`, `'Z'`) or an offset-prefixed identifier (`'UTC+05:30'`, `'GMT-08:00'`); the
offset must be a multiple of 5 minutes. Only IANA zones follow daylight saving time transitions. If not
specified, UTC is used. `EvaluationWindow.slidingWindow()` selects the default behavior explicitly.

Wall clock windows work with single-metric alarms, metric math alarms, Metrics Insights alarms,
and anomaly detection alarms. They are not available for high-resolution alarms, composite alarms,
or PromQL alarms, and all metric periods must be one of 1 minute, 5 minutes, 1 hour, 1 day, or
1 week. For Metrics Insights alarms, CloudWatch reserves one extra period to align a wall clock
window, so `period x (evaluationPeriods + 1)` must be 3 hours or less (a 1-hour period allows at most
2 evaluation periods). See [Alarm evaluation window](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html)
in the CloudWatch User Guide.

### A note on units

In CloudWatch, Metrics datums are emitted with units, such as `seconds` or
`bytes`. When `Metric` objects are given a `unit` attribute, it will be used to
*filter* the stream of metric datums for datums emitted using the same `unit`
attribute.

In particular, the `unit` field is *not* used to rescale datums or alarm threshold
values (for example, it cannot be used to specify an alarm threshold in
*Megabytes* if the metric stream is being emitted as *bytes*).

You almost certainly don't want to specify the `unit` property when creating
`Metric` objects (which will retrieve all datums regardless of their unit),
unless you have very specific requirements. Note that in any case, CloudWatch
only supports filtering by `unit` for Alarms, not in Dashboard graphs.

Please see the following GitHub issue for a discussion on real unit
calculations in CDK: https://github.com/aws/aws-cdk/issues/5595

## Anomaly Detection Alarms

CloudWatch anomaly detection applies machine learning algorithms to create a model of expected metric behavior. You can use anomaly detection to:

- Detect anomalies with minimal configuration
- Visualize expected metric behavior
- Create alarms that trigger when metrics deviate from expected patterns

### Creating an Anomaly Detection Alarm

To build an Anomaly Detection Alarm, you should create a MathExpression that
uses an `ANOMALY_DETECTION_BAND()` function, and use one of the band comparison
operators (see the next section). Anomaly Detection Alarms have a dynamic
threshold, not a fixed one, so the value for `threshold` is ignored. Specify the
value `0` or use the symbolic `Alarm.ANOMALY_DETECTION_NO_THRESHOLD` value.

You can use the `AnomalyDetectionAlarm` class for convenience, which takes care
of building the right metric math expression and passing in a magic value for
the treshold for you:

```ts
// Create a metric
const metric = new cloudwatch.Metric({
  namespace: 'AWS/EC2',
  metricName: 'CPUUtilization',
  statistic: 'Average',
  period: Duration.hours(1), // Alarm will use the metric's period
});

// Create an anomaly detection alarm
const alarm = new cloudwatch.AnomalyDetectionAlarm(this, 'AnomalyAlarm', {
  metric: metric,
  evaluationPeriods: 1,

  // Number of standard deviations for the band (default: 2)
  stdDevs: 2,
  // Alarm outside on either side of the band, or just below or above it (default: outside)
  comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD,
  alarmDescription: 'Alarm when metric is outside the expected band',
});
```

### Comparison Operators for Anomaly Detection

When creating an anomaly detection alarm, you must use one of the following comparison operators:

- `LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD`: Alarm when the metric is outside the band, on either side of it
- `GREATER_THAN_UPPER_THRESHOLD`: Alarm only when the metric is above the band
- `LESS_THAN_LOWER_THRESHOLD`: Alarm only when the metric is below the band

For more information on anomaly detection in CloudWatch, see the [AWS documentation](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Anomaly_Detection.html).

## PromQL Alarms

PromQL alarms evaluate a [PromQL](https://prometheus.io/docs/prometheus/latest/querying/basics/) instant query against metrics ingested through the CloudWatch OTLP endpoint on a recurring schedule. All matching time series returned by the query are considered breaching, and each is tracked independently as a _contributor_.

### How PromQL Alarms Differ from Standard CloudWatch Alarms

The existing `Alarm` construct is designed around the standard CloudWatch alarm model: a metric, a comparison operator, a threshold, and evaluation periods. PromQL alarms have a fundamentally different configuration model:

- Instead of using alarm condition (threshold + comparison), all matching time series returned by the PromQL alarm query are considered to be breaching.
- Instead of `evaluationPeriods` and `period`, PromQL alarms use `evaluationInterval`, `pendingPeriod`, and `recoveryPeriod`.
- PromQL alarms do not use `MetricName`, `Namespace`, `Statistic`, `Dimensions`, or `Threshold` properties.
- PromQL alarms only work with metrics ingested through the CloudWatch OTLP endpoint. Standard CloudWatch namespace metrics (e.g., `AWS/EC2`, `AWS/Lambda`) are not queryable via PromQL.

### Creating a PromQL Alarm

```ts
new cloudwatch.PromQLAlarm(this, 'HighCpuAlarm', {
  alarmName: 'HighCpuAlarm',
  alarmDescription: 'Alarm when average CPU exceeds 80%',
  query: 'avg(cpu_utilization_percent) > 80',
  evaluationInterval: Duration.seconds(60),
});
```

### Pending and Recovery Periods

Use `pendingPeriod` to require a contributor to breach continuously for a duration before entering ALARM state (equivalent to Prometheus `for` duration). Use `recoveryPeriod` to require a contributor to stop breaching for a duration before returning to OK state (equivalent to Prometheus `keep_firing_for` duration).

```ts
new cloudwatch.PromQLAlarm(this, 'HighLatencyAlarm', {
  alarmDescription: 'P99 latency exceeds 500ms for 5 minutes',
  query: 'histogram_quantile(0.99, rate(http_request_duration_seconds_bucket[5m])) > 0.5',
  evaluationInterval: Duration.seconds(60),
  pendingPeriod: Duration.seconds(300),
  recoveryPeriod: Duration.seconds(600),
});
```

### Adding Actions

`PromQLAlarm` extends `AlarmBase`, so you can add alarm, OK, and insufficient-data actions the same way as standard alarms:

```ts
import * as cloudwatch_actions from 'aws-cdk-lib/aws-cloudwatch-actions';

declare const topic: sns.Topic;

const alarm = new cloudwatch.PromQLAlarm(this, 'ServiceDownAlarm', {
  query: 'up == 0',
  evaluationInterval: Duration.seconds(60),
  pendingPeriod: Duration.seconds(300),
  recoveryPeriod: Duration.seconds(300),
});

alarm.addAlarmAction(new cloudwatch_actions.SnsAction(topic));
alarm.addOkAction(new cloudwatch_actions.SnsAction(topic));
```

### Importing an Existing PromQL Alarm

```ts
const importedByArn = cloudwatch.PromQLAlarm.fromPromQLAlarmArn(
  this, 'ImportedAlarm',
  'arn:aws:cloudwatch:us-east-1:123456789012:alarm:MyPromQLAlarm',
);

const importedByName = cloudwatch.PromQLAlarm.fromPromQLAlarmName(
  this, 'ImportedByName',
  'MyPromQLAlarm',
);
```

### Using in Composite Alarms

Since `PromQLAlarm` implements `IAlarm`, it can be used in composite alarm rules alongside standard alarms:

```ts
declare const promqlAlarm: cloudwatch.PromQLAlarm;
declare const standardAlarm: cloudwatch.Alarm;

new cloudwatch.CompositeAlarm(this, 'CompositeAlarm', {
  alarmRule: cloudwatch.AlarmRule.allOf(promqlAlarm, standardAlarm),
});
```

## Alarm Mute Rules

Alarm Mute Rules is a CloudWatch feature that provides you a mechanism to
automatically mute alarm actions during predefined time windows.
When you create a mute rule, you define specific time periods and target
alarms whose actions will be muted.
CloudWatch will continue monitoring and evaluating alarm states while preventing
unwanted notifications or automated alarm actions during expected operational events.

```ts
declare const alarm1: cloudwatch.Alarm;
declare const alarm2: cloudwatch.Alarm;

const alarmMuteRule = new cloudwatch.AlarmMuteRule(this, 'AlarmMuteRule', {
  alarms: [alarm1],
  // Defines the mute period begins at 0:00 everyday in UTC
  schedule: cloudwatch.ScheduleExpression.cron({ minute: '0', hour: '0' }),
  // Specifies the mute rule lasts 1 hour.
  duration: Duration.hours(1),
})

// The mute target can be added after construction.
alarmMuteRule.addAlarm(alarm2);
```

For more information on alarm mute rules, see the [AWS documentation](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-mute-rules.html).

## Log Alarms

Log alarms evaluate a scheduled CloudWatch Logs query against one or more log
groups and alarm on the aggregated results. Instead of a metric, a `LogAlarm`
runs a query on a schedule and compares an aggregation of the results (for
example `count(*)`) against a threshold using an M-out-of-N evaluation.

### How Log Alarms Differ from Standard CloudWatch Alarms

The standard `Alarm` construct is built around a metric, a comparison operator,
a threshold, and evaluation periods. Log alarms have a different model:

- Instead of a metric, a log alarm runs a scheduled query (`queryString`) against log groups.
- Instead of `evaluationPeriods` and `datapointsToAlarm`, log alarms use `queryResultsToEvaluate` (N) and `queryResultsToAlarm` (M).
- The alarm can optionally include matching log lines in its notifications via `actionLogLines`.

### Creating a Log Alarm

```ts
import * as logs from 'aws-cdk-lib/aws-logs';

declare const logGroup: logs.LogGroup;

new cloudwatch.LogAlarm(this, 'ErrorRateAlarm', {
  threshold: 5,
  comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
  queryResultsToEvaluate: 3,
  queryResultsToAlarm: 2,
  queryString: 'fields @message | filter @message like /ERROR/',
  aggregationExpression: 'count(*)',
  logGroups: [logGroup],
  scheduleRate: Duration.minutes(5),
});
```

Each run queries the window that ends at the run's scheduled time and starts `scheduleRate` before it, so consecutive runs cover adjacent windows. Set `scheduleStartTimeOffset` and `scheduleEndTimeOffset` to query a different window, for example to wait for late-arriving logs.

The construct creates the scheduled query role and grants it query access to `logGroups`. Pass `scheduledQueryRole` to supply your own role instead. That role must trust `logs.amazonaws.com`.

### Selecting Log Groups in the Query

Omit `logGroups` when the query selects its own log groups with a `SOURCE` command. The construct cannot know those log groups at synthesis time, so it grants query access to every log group in the alarm's account and region. It emits a synthesis-time warning about that grant.

```ts
new cloudwatch.LogAlarm(this, 'SourceQueryAlarm', {
  threshold: 5,
  comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
  queryResultsToEvaluate: 3,
  queryResultsToAlarm: 2,
  queryString: "SOURCE logGroups(namePrefix: ['/aws/lambda/']) | fields @message | filter @message like /ERROR/",
  aggregationExpression: 'count(*)',
  scheduleRate: Duration.minutes(5),
});
```

### Querying Encrypted Log Groups

A log group encrypted with a KMS key can only be queried with `kms:Decrypt` on that key.
The construct does not grant it.
Grant it to the scheduled query role yourself:

```ts
declare const logGroupKey: kms.IKey;
declare const logAlarm: cloudwatch.LogAlarm;

logGroupKey.grantDecrypt(logAlarm.scheduledQueryRole);
```

### Including Log Lines in Notifications

Set `actionLogLines` to include matching log lines in alarm notifications.
A role that lets CloudWatch read the log lines is auto-created.
Pass `role` to supply your own instead.
Set `alarmName` to a literal name to scope the auto-created role's trust policy to this alarm.
With a generated name, that trust policy matches any alarm in the account and region.

The log lines are delivered verbatim to the alarm action targets.
Those targets may reach a wider audience than the source log group.
Shape the output with `fields` in the query.
Mask sensitive data with CloudWatch Logs data protection.
Restrict and encrypt the targets.

```ts
import * as logs from 'aws-cdk-lib/aws-logs';

declare const logGroup: logs.LogGroup;

new cloudwatch.LogAlarm(this, 'ErrorRateAlarm', {
  threshold: 5,
  comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
  queryResultsToEvaluate: 3,
  queryResultsToAlarm: 2,
  actionLogLines: {
    count: 10,
  },
  queryString: 'fields @message | filter @message like /ERROR/',
  aggregationExpression: 'count(*)',
  logGroups: [logGroup],
  scheduleRate: Duration.minutes(5),
});
```

### Adding Actions

`LogAlarm` extends `AlarmBase`, so you can add alarm, OK, and insufficient-data
actions the same way as standard alarms:

```ts
import * as cw_actions from 'aws-cdk-lib/aws-cloudwatch-actions';

declare const logAlarm: cloudwatch.LogAlarm;
declare const topic: sns.Topic;

logAlarm.addAlarmAction(new cw_actions.SnsAction(topic));
```

Log alarms dispatch a narrower set of action types than metric alarms.
Each action list accepts at most 5 actions.
See [PutLogAlarm](https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/API_PutLogAlarm.html) for the action types each alarm state supports.
Adding an action of a type log alarms do not dispatch emits a synthesis-time warning.
The type is only checked when the action ARN is known at synthesis time.

The warning's context carries the action ARN's `service` and `resource` type, and the alarm `state` that triggers the action.
Acknowledge it with a `where` filter on those keys to suppress it only for matching actions:

```ts
import { Validations } from 'aws-cdk-lib';

declare const logAlarm: cloudwatch.LogAlarm;

Validations.of(logAlarm).acknowledge({
  id: 'aws-cdk-lib/aws-cloudwatch:logAlarmUnsupportedAction',
  reason: 'this OpsItem action is attached to the OK state intentionally',
  where: { service: 'ssm', resource: 'opsitem', state: cloudwatch.AlarmState.OK },
});
```

### Delaying Evaluation with a Warm-Up Period

Set `warmUp` to hold the alarm in `INSUFFICIENT_DATA` for a period after
it is created or updated. This reduces alarm noise while a new resource starts
publishing data. Alarm actions are not performed during the warm-up period.

```ts
import * as logs from 'aws-cdk-lib/aws-logs';

declare const logGroup: logs.LogGroup;

new cloudwatch.LogAlarm(this, 'ErrorRateAlarm', {
  threshold: 5,
  queryResultsToEvaluate: 1,
  queryString: 'fields @message | filter @message like /ERROR/',
  aggregationExpression: 'count(*)',
  logGroups: [logGroup],
  scheduleRate: Duration.minutes(5),
  warmUp: {
    warmUpPeriod: Duration.minutes(30),
  },
});
```

By default the alarm ends the warm-up period early once it has enough data to fill its
evaluation window. Set `onlyStartEvaluatingAfterWarmUpPeriodEnds` to make it wait for
the whole period.

### Tagging a Log Alarm

`tags` applies to the alarm.
The scheduled query that backs the alarm is a separate CloudWatch Logs resource.
Tag it through `scheduledQueryTags`:

```ts
import * as logs from 'aws-cdk-lib/aws-logs';

declare const logGroup: logs.LogGroup;

new cloudwatch.LogAlarm(this, 'TaggedAlarm', {
  threshold: 5,
  queryResultsToEvaluate: 1,
  queryString: 'fields @message | filter @message like /ERROR/',
  aggregationExpression: 'count(*)',
  logGroups: [logGroup],
  scheduleRate: Duration.minutes(5),
  tags: { team: 'payments' },
  scheduledQueryTags: { team: 'payments' },
});
```

### Importing an Existing Log Alarm

```ts
const importedByArn = cloudwatch.LogAlarm.fromLogAlarmArn(
  this, 'ImportedAlarm',
  'arn:aws:cloudwatch:us-east-1:123456789012:alarm:MyLogAlarm',
);

const importedByName = cloudwatch.LogAlarm.fromLogAlarmName(
  this, 'ImportedByName',
  'MyLogAlarm',
);
```

## Dashboards

Dashboards are set of Widgets stored server-side which can be accessed quickly
from the AWS console. Available widgets are graphs of a metric over time, the
current value of a metric, or a static piece of Markdown which explains what the
graphs mean.

The following widgets are available:

- `GraphWidget` -- shows any number of metrics on both the left and right
  vertical axes.
- `AlarmWidget` -- shows the graph and alarm line for a single alarm.
- `SingleValueWidget` -- shows the current value of a set of metrics.
- `TextWidget` -- shows some static Markdown.
- `AlarmStatusWidget` -- shows the status of your alarms in a grid view.

### Metric Math in widgets

All widgets that can display metrics can also display math expressions. The
constituent metrics in a math expression are hidden. The visible metrics appear
first in the widget, followed by the hidden metrics.

### Graph widget

A graph widget can display any number of metrics on either the `left` or
`right` vertical axis:

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const executionCountMetric: cloudwatch.Metric;
declare const errorCountMetric: cloudwatch.Metric;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  title: "Executions vs error rate",

  left: [executionCountMetric],

  right: [errorCountMetric.with({
    statistic: cloudwatch.Stats.AVERAGE,
    label: "Error rate",
    color: cloudwatch.Color.GREEN,
  })]
}));
```

Using the methods `addLeftMetric()` and `addRightMetric()` you can add metrics to a graph widget later on.

Graph widgets can also display annotations attached to the left or right y-axis or the x-axis.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  leftAnnotations: [
    { value: 1800, label: Duration.minutes(30).toHumanString(), color: cloudwatch.Color.RED, },
    { value: 3600, label: '1 hour', color: '#2ca02c', }
  ],
  verticalAnnotations: [
    { date: '2022-10-19T00:00:00Z', label: 'Deployment', color: cloudwatch.Color.RED, }
  ]
}));
```

The graph legend can be adjusted from the default position at bottom of the widget.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  legendPosition: cloudwatch.LegendPosition.RIGHT,
}));
```

The graph can publish live data within the last minute that has not been fully aggregated.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  liveData: true,
}));
```

The graph view can be changed from default 'timeSeries' to 'bar' or 'pie'.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  view: cloudwatch.GraphWidgetView.BAR,
}));
```

The `displayLabelsOnChart` property can be set to `true` to show labels on the chart. Note that this only has an effect when the `view` property is set to `cloudwatch.GraphWidgetView.PIE`.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  view: cloudwatch.GraphWidgetView.PIE,
  displayLabelsOnChart: true,
}));
```

The `start` and `end` properties can be used to specify the time range for each graph widget independently from those of the dashboard.
The parameters can be specified at `GraphWidget`, `GaugeWidget`, and `SingleValueWidget`.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...

  start: '-P7D',
  end: '2018-12-17T06:00:00.000Z',
}));
```

### Table Widget

A `TableWidget` can display any number of metrics in tabular form.

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const executionCountMetric: cloudwatch.Metric;

dashboard.addWidgets(new cloudwatch.TableWidget({
  title: "Executions",
  metrics: [executionCountMetric],
}));
```

The `layout` property can be used to invert the rows and columns of the table.
The default `cloudwatch.TableLayout.HORIZONTAL` means that metrics are shown in rows and datapoints in columns.
`cloudwatch.TableLayout.VERTICAL` means that metrics are shown in columns and datapoints in rows.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TableWidget({
  // ...

  layout: cloudwatch.TableLayout.VERTICAL,
}));
```

The `summary` property allows customizing the table to show summary columns (`columns` sub property),
whether to make the summary columns sticky remaining in view while scrolling (`sticky` sub property),
and to optionally only present summary columns (`hideNonSummaryColumns` sub property).

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TableWidget({
  // ...

  summary: {
    columns: [cloudwatch.TableSummaryColumn.AVERAGE],
    hideNonSummaryColumns: true,
    sticky: true,
  },
}));
```

The `thresholds` property can be used to highlight cells with a color when the datapoint value falls within the threshold.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TableWidget({
  // ...

  thresholds: [
    cloudwatch.TableThreshold.above(1000, cloudwatch.Color.RED),
    cloudwatch.TableThreshold.between(500, 1000, cloudwatch.Color.ORANGE),
    cloudwatch.TableThreshold.below(500, cloudwatch.Color.GREEN),
  ],
}));
```

The `showUnitsInLabel` property can be used to display what unit is associated with a metric in the label column.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TableWidget({
  // ...

  showUnitsInLabel: true,
}));
```

The `fullPrecision` property can be used to show as many digits as can fit in a cell, before rounding.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TableWidget({
  // ...

  fullPrecision: true,
}));
```

### Gauge widget

Gauge graph requires the max and min value of the left Y axis, if no value is informed the limits will be from 0 to 100.

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const errorAlarm: cloudwatch.Alarm;
declare const gaugeMetric: cloudwatch.Metric;

dashboard.addWidgets(new cloudwatch.GaugeWidget({
  metrics: [gaugeMetric],
  leftYAxis: {
    min: 0,
    max: 1000,
  }
}));
```

### Alarm widget

An alarm widget shows the graph and the alarm line of a single alarm:

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const errorAlarm: cloudwatch.Alarm;

dashboard.addWidgets(new cloudwatch.AlarmWidget({
  title: "Errors",
  alarm: errorAlarm,
}));
```

### Single value widget

A single-value widget shows the latest value of a set of metrics (as opposed
to a graph of the value over time):

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const visitorCount: cloudwatch.Metric;
declare const purchaseCount: cloudwatch.Metric;

dashboard.addWidgets(new cloudwatch.SingleValueWidget({
  metrics: [visitorCount, purchaseCount],
}));
```

Show as many digits as can fit, before rounding.


```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.SingleValueWidget({
  metrics: [ /* ... */ ],

  fullPrecision: true,
}));
```

Sparkline allows you to glance the trend of a metric by displaying a simplified linegraph below the value. You can't use `sparkline: true` together with `setPeriodToTimeRange: true`

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.SingleValueWidget({
  metrics: [ /* ... */ ],

  sparkline: true,
}));
```

Period allows you to set the default period for the widget:

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.SingleValueWidget({
  metrics: [ /* ... */ ],

  period: Duration.minutes(15),
}));
```

The widget can show live data published within the last minute that has not been fully aggregated.

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.SingleValueWidget({
  metrics: [ /* ... */ ],

  liveData: true,
}));
```

### Text widget

A text widget shows an arbitrary piece of MarkDown. Use this to add explanations
to your dashboard:

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TextWidget({
  markdown: '# Key Performance Indicators'
}));
```

Optionally set the TextWidget background to be transparent

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.TextWidget({
  markdown: '# Key Performance Indicators',
  background: cloudwatch.TextWidgetBackground.TRANSPARENT
}));
```

### Alarm Status widget

An alarm status widget displays instantly the status of any type of alarms and gives the
ability to aggregate one or more alarms together in a small surface.

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const errorAlarm: cloudwatch.Alarm;

dashboard.addWidgets(
  new cloudwatch.AlarmStatusWidget({
    alarms: [errorAlarm],
  })
);
```

An alarm status widget only showing firing alarms, sorted by state and timestamp:

```ts
declare const dashboard: cloudwatch.Dashboard;
declare const errorAlarm: cloudwatch.Alarm;

dashboard.addWidgets(new cloudwatch.AlarmStatusWidget({
  title: "Errors",
  alarms: [errorAlarm],
  sortBy: cloudwatch.AlarmStatusWidgetSortBy.STATE_UPDATED_TIMESTAMP,
  states: [cloudwatch.AlarmState.ALARM],
}));
```

### Query results widget

A `LogQueryWidget` shows the results of a query from Logs Insights:

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.LogQueryWidget({
  logGroupNames: ['my-log-group'],
  view: cloudwatch.LogQueryVisualizationType.TABLE,
  // The lines will be automatically combined using '\n|'.
  queryLines: [
    'fields @message',
    'filter @message like /Error/',
  ]
}));
```

Log Insights QL is the default query language. You may specify an [alternate query language: OpenSearch PPL or SQL](https://aws.amazon.com/blogs/aws/new-amazon-cloudwatch-and-amazon-opensearch-service-launch-an-integrated-analytics-experience/), if desired:

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.LogQueryWidget({
  logGroupNames: ['my-log-group'],
  view: cloudwatch.LogQueryVisualizationType.TABLE,
  queryString: "SELECT count(*) as count FROM 'my-log-group'",
  queryLanguage: cloudwatch.LogQueryLanguage.SQL,
}));
```

### Custom widget

A `CustomWidget` shows the result of an AWS Lambda function:

```ts
declare const dashboard: cloudwatch.Dashboard;

// Import or create a lambda function
const fn = lambda.Function.fromFunctionArn(
  dashboard,
  'Function',
  'arn:aws:lambda:us-east-1:123456789012:function:MyFn',
);

dashboard.addWidgets(new cloudwatch.CustomWidget({
  functionArn: fn.functionArn,
  title: 'My lambda baked widget',
}));
```

You can learn more about custom widgets in the [Amazon Cloudwatch User Guide](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/add_custom_widget_dashboard.html).

### Dashboard Layout

The widgets on a dashboard are visually laid out in a grid that is 24 columns
wide. Normally you specify X and Y coordinates for the widgets on a Dashboard,
but because this is inconvenient to do manually, the library contains a simple
layout system to help you lay out your dashboards the way you want them to.

Widgets have a `width` and `height` property, and they will be automatically
laid out either horizontally or vertically stacked to fill out the available
space.

Widgets are added to a Dashboard by calling `add(widget1, widget2, ...)`.
Widgets given in the same call will be laid out horizontally. Widgets given
in different calls will be laid out vertically. To make more complex layouts,
you can use the following widgets to pack widgets together in different ways:

- `Column`: stack two or more widgets vertically.
- `Row`: lay out two or more widgets horizontally.
- `Spacer`: take up empty space

### Column widget

A column widget contains other widgets and they will be laid out in a
vertical column. Widgets will be put one after another in order.

```ts
declare const widgetA: cloudwatch.IWidget;
declare const widgetB: cloudwatch.IWidget;

new cloudwatch.Column(widgetA, widgetB);
```

You can add a widget after object instantiation with the method
`addWidget()`. Each new widget will be put at the bottom of the column.

### Row widget

A row widget contains other widgets and they will be laid out in a
horizontal row. Widgets will be put one after another in order.
If the total width of the row exceeds the max width of the grid of 24
columns, the row will wrap automatically and adapt its height.

```ts
declare const widgetA: cloudwatch.IWidget;
declare const widgetB: cloudwatch.IWidget;

new cloudwatch.Row(widgetA, widgetB);
```

You can add a widget after object instantiation with the method
`addWidget()`.

### Interval duration for dashboard

Interval duration for metrics in dashboard. You can specify `defaultInterval` with
the relative time (e.g. 7 days) as `Duration.days(7)`.

```ts
import * as cw from 'aws-cdk-lib/aws-cloudwatch';

const dashboard = new cw.Dashboard(this, 'Dash', {
  defaultInterval: Duration.days(7),
});
```

Here, the dashboard would show the metrics for the last 7 days.

### Dashboard variables

Dashboard variables are a convenient way to create flexible dashboards that display different content depending
on the value of an input field within a dashboard. They create a dashboard on which it's possible to quickly switch between
different Lambda functions, Amazon EC2 instances, etc.

You can learn more about Dashboard variables in the [Amazon Cloudwatch User Guide](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch_dashboard_variables.html)

There are two types of dashboard variables available: a property variable and a pattern variable.
- Property variables can change any JSON property in the JSON source of a dashboard like `region`. It can also change the dimension name for a metric.
- Pattern variables use a regular expression pattern to change all or part of a JSON property.

A use case of a **property variable** is a dashboard with the ability to toggle the `region` property to see the same dashboard in different regions:

```ts
import * as cw from 'aws-cdk-lib/aws-cloudwatch';

const dashboard = new cw.Dashboard(this, 'Dash', {
  defaultInterval: Duration.days(7),
  variables: [new cw.DashboardVariable({
    id: 'region',
    type: cw.VariableType.PROPERTY,
    label: 'Region',
    inputType: cw.VariableInputType.RADIO,
    value: 'region',
    values: cw.Values.fromValues({ label: 'IAD', value: 'us-east-1' }, { label: 'DUB', value: 'us-west-2' }),
    defaultValue: cw.DefaultValue.value('us-east-1'),
    visible: true,
  })],
});
```

This example shows how to change `region` everywhere, assuming the current dashboard is showing region `us-east-1` already, by using **pattern variable**

```ts
import * as cw from 'aws-cdk-lib/aws-cloudwatch';

const dashboard = new cw.Dashboard(this, 'Dash', {
  defaultInterval: Duration.days(7),
  variables: [new cw.DashboardVariable({
    id: 'region2',
    type: cw.VariableType.PATTERN,
    label: 'RegionPattern',
    inputType: cw.VariableInputType.INPUT,
    value: 'us-east-1',
    defaultValue: cw.DefaultValue.value('us-east-1'),
    visible: true,
  })],
});
```

The following example generates a Lambda function variable, with a radio button for each function. Functions are discovered by a metric query search.
The `values` with `cw.Values.fromSearchComponents` indicates that the values will be populated from `FunctionName` values retrieved from the search expression `{AWS/Lambda,FunctionName} MetricName=\"Duration\"`.
The `defaultValue` with `cw.DefaultValue.FIRST` indicates that the default value will be the first value returned from the search.

```ts
import * as cw from 'aws-cdk-lib/aws-cloudwatch';

const dashboard = new cw.Dashboard(this, 'Dash', {
  defaultInterval: Duration.days(7),
  variables: [new cw.DashboardVariable({
    id: 'functionName',
    type: cw.VariableType.PATTERN,
    label: 'Function',
    inputType: cw.VariableInputType.RADIO,
    value: 'originalFuncNameInDashboard',
    // equivalent to cw.Values.fromSearch('{AWS/Lambda,FunctionName} MetricName=\"Duration\"', 'FunctionName')
    values: cw.Values.fromSearchComponents({
      namespace: 'AWS/Lambda',
      dimensions: ['FunctionName'],
      metricName: 'Duration',
      populateFrom: 'FunctionName',
    }),
    defaultValue: cw.DefaultValue.FIRST,
    visible: true,
  })],
});
```

You can add a variable after object instantiation with the method `dashboard.addVariable()`.

### Cross-Account Visibility

Both Log and Metric Widget objects support cross-account visibility by allowing you to specify the AWS Account ID that the data (logs or metrics) originates from.

**Prerequisites:**
1. The monitoring account must be set up as a monitoring account
2. The source account must grant permissions to the monitoring account
3. Appropriate IAM roles and policies must be configured

For detailed setup instructions, see [Cross-Account Cross-Region CloudWatch Console](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Cross-Account-Cross-Region.html).


To use this feature, you can set the `accountId` property on `LogQueryWidget`, `GraphWidget`, `AlarmWidget`, `SingleValueWidget`, and `GaugeWidget` constructs:

```ts
declare const dashboard: cloudwatch.Dashboard;

dashboard.addWidgets(new cloudwatch.GraphWidget({
  // ...
  accountId: '123456789012',
}));

dashboard.addWidgets(new cloudwatch.LogQueryWidget({
  logGroupNames: ['my-log-group'],
  // ...
  accountId: '123456789012',
  queryLines: [
    'fields @message',
  ],
}));
```

## CloudWatch Omni

[CloudWatch Omni](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-omni.html) is an observability
experience for applications and AI agents that users reach through a sign-in URL, with identities they already have in IAM
or IAM Identity Center. Its resources form a tree: a domain configures sign-in, the spaces under a domain give access to
the telemetry of one account and Region, and a space holds content such as dashboards.

### Domains

A domain is the root of CloudWatch Omni in an account. Users reach it at two URLs: one based on the domain ID,
`https://<domain-id>.cloudwatch-omni.global.app.aws`, and one based on the domain name,
`https://<domain-name>.cloudwatch-omni.global.app.aws`. `identityProviders` sets how users sign in: with IAM users and
roles, through IAM Identity Center, or both. An account has at most one domain across all Regions.

```ts
const domain = new cloudwatch.Domain(this, 'Domain', {
  domainName: 'observability',
  identityProviders: [cloudwatch.IdentityProvider.IAM],
  tags: { Team: 'observability' },
});

// The ID-based URL of the domain
new CfnOutput(this, 'DomainUrl', { value: domain.domainEndpointUrl! });
```

Sign-in through IAM Identity Center needs the Identity Center instance. Give it by ARN, or pass an L1 `CfnInstance`
with `IdentityCenterInstance.fromInstance()`:

```ts
new cloudwatch.Domain(this, 'Domain', {
  domainName: 'observability',
  identityProviders: [cloudwatch.IdentityProvider.IDC, cloudwatch.IdentityProvider.IAM],
  identityCenterInstance: cloudwatch.IdentityCenterInstance.fromInstanceArn(
    'arn:aws:sso:::instance/ssoins-1a2b3c4d5e6f7a8b'),
});
```

`IdentityProvider.of()` names a provider that has no static member yet.

`identityProviders` that include `IdentityProvider.IDC` require `identityCenterInstance`, and a domain without one fails
synthesis. Without `IdentityProvider.IDC`, users cannot sign in through an `identityCenterInstance`, and synthesis
adds a warning.

By default the domain is retained when it is removed from the stack. Set `removalPolicy: RemovalPolicy.DESTROY` to delete it
with the stack.

To reference an existing domain, use `Domain.fromDomainArn()`, or `Domain.fromDomainId()` when only the ID is known. A domain
referenced by ID has no known ARN, and reading its `domainArn` throws.

```ts
const byArn = cloudwatch.Domain.fromDomainArn(this, 'ByArn',
  'arn:aws:cloudwatch:us-east-1:123456789012:domain/d-abc456');
const byId = cloudwatch.Domain.fromDomainId(this, 'ById', 'd-abc456');
```

### Spaces

A space gives access to the telemetry of the account and Region it is created in, and controls who can see it. A domain can
contain many spaces, but an account has at most one space per Region, so teams that need separate spaces use separate
accounts or Regions.

A space names its domain with a `DomainIdentifier`. Pass a domain from the same app with `DomainIdentifier.fromDomain()`:

```ts
declare const domain: cloudwatch.Domain;

const space = new cloudwatch.Space(this, 'Space', {
  domain: cloudwatch.DomainIdentifier.fromDomain(domain),
  spaceName: 'observability',
  tags: { Team: 'observability' },
});
```

In a member account of an organization, the space belongs to the organization domain that the management account created.
That domain is defined in another app, so use its ID. `DomainIdentifier.fromDomainForOrganization()` takes an organization
domain defined in the same app or referenced, such as a `DomainForOrganization` (see
[Organization domains](#organization-domains)). The management account itself cannot create a space
in its organization domain.

```ts
const space = new cloudwatch.Space(this, 'Space', {
  domain: cloudwatch.DomainIdentifier.fromDomainId('d-abc456'),
  spaceName: 'payments',
});
```

Every space defined in the app knows its domain ID, as `space.domainId`.

#### Data access role

CloudWatch Omni assumes the space's data access role when it gives the space's users access to telemetry. When
`dataAccessRole` is omitted, the construct creates a role that trusts `cloudwatch.amazonaws.com` for `sts:AssumeRole`,
`sts:TagSession`, `sts:SetSourceIdentity` and `sts:SetContext`, on the condition that `aws:SourceAccount` is the stack's
account, and attaches the AWS managed policy `CloudWatchOmniSpaceAccessPolicy`. A role you supply needs the same trust and
permissions. The role is available as `space.dataAccessRole`.

```ts
declare const domain: cloudwatch.Domain;

new cloudwatch.Space(this, 'Space', {
  domain: cloudwatch.DomainIdentifier.fromDomain(domain),
  spaceName: 'observability',
  dataAccessRole: iam.Role.fromRoleArn(this, 'DataAccessRole', 'arn:aws:iam::123456789012:role/MySpaceDataAccessRole'),
});
```

`agentCoreEvaluationRole` sets the role that Amazon Bedrock AgentCore assumes to evaluate the space's agent telemetry. The
construct never creates or changes this role; see the AgentCore
[evaluations prerequisites](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/evaluations-prerequisites.html) for
the trust policy it needs.

The identity that deploys the stack passes the space's roles to the service, so it needs `iam:PassRole` on the data access
role (with `iam:PassedToService` equal to `cloudwatch.amazonaws.com`) and, if set, on the evaluation role (with
`iam:PassedToService` equal to `bedrock-agentcore.amazonaws.com`). The default CDK bootstrap execution role already allows
this.

#### Encryption

By default a space is encrypted with an AWS owned key. Set `encryptionKey` to use a customer managed key:

```ts
declare const domain: cloudwatch.Domain;

const key = new kms.Key(this, 'Key');

new cloudwatch.Space(this, 'Space', {
  domain: cloudwatch.DomainIdentifier.fromDomain(domain),
  spaceName: 'observability',
  encryptionKey: key,
});
```

For a key defined in the app, the construct:

- adds a key-policy statement that allows `cloudwatch.amazonaws.com` to call `kms:Decrypt` and `kms:GenerateDataKey`, on the
  conditions that `aws:SourceAccount` is the stack's account and that both `aws:SourceArn` and the encryption context key
  `aws:cloudwatch:arn` match `arn:<partition>:cloudwatch:<region>:<account>:space/*`;
- allows the data access role to call `kms:Decrypt` and `kms:GenerateDataKey` on the key through
  `cloudwatch.<region>.amazonaws.com`, for the same encryption context; a role imported with `mutable: false` gets no
  statement for an L2 key, so grant it these permissions yourself;
- tags the key with `cw-omni=true`, so that the key permissions in `CloudWatchOmniSpaceAccessPolicy` apply to it.

`encryptionKey` must be a key, not an alias. An L1 `CfnKey` must have an explicit `keyPolicy` that keeps account access,
because adding the statements replaces the default key policy. For a referenced key, such as one from
`kms.Key.fromKeyArn()`, the construct changes nothing: add these statements and the tag to the key yourself. The identity that deploys the stack also needs `kms:DescribeKey`, `kms:Decrypt` and
`kms:GenerateDataKey` on the key, which the default key policy allows to the account.

Removing `encryptionKey` from an existing space moves the space to an AWS owned key in the same deployment, and removes the
key-policy statements, the role statement and the tag that the construct added.

#### Removal and replacement

By default the space is retained when it is removed from the stack or the stack is deleted. Set
`removalPolicy: RemovalPolicy.DESTROY` to delete it with the stack.

The space's `domain` and `dataAccessRole` are create-only. CloudFormation replaces a space by creating the new space before
it deletes the old one, and an account has at most one space per Region, so changing either of them, including switching
between the default data access role and a role you supply, fails the deployment and rolls it back, and the old space
stays as it was. To move a space to another domain or data access role, delete the space in one deployment and create it
again in the next. Deleting a space deletes everything in it, such as its dashboards, alerts, access profiles and access
grants.

To reference an existing space, use `Space.fromSpaceArn()`, or `Space.fromSpaceAttributes()` to also give its domain ID,
which an access grant on the space needs:

```ts
const byArn = cloudwatch.Space.fromSpaceArn(this, 'ByArn',
  'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab');
const withDomain = cloudwatch.Space.fromSpaceAttributes(this, 'WithDomain', {
  spaceArn: 'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab',
  domainId: 'd-abc456',
});
```

### Omni dashboards

A CloudWatch Omni dashboard is a saved arrangement of panels in a space. Its body is one JSON document in the format that
CloudWatch Omni defines. `OmniDashboardBody` produces the body from an object, a string or a file:

```ts
declare const space: cloudwatch.Space;

new cloudwatch.OmniDashboard(this, 'ServiceHealth', {
  space,
  omniDashboardName: 'service-health',
  description: 'Service health for OrderProcessor',
  body: cloudwatch.OmniDashboardBody.fromObject({
    panels: [
      {
        type: 'markdown',
        title: 'Overview',
        layout: { x: 0, y: 0, w: 60, h: 120 },
        config: { content: 'Service health for OrderProcessor.' },
      },
      {
        type: 'explore',
        title: 'Lambda errors',
        layout: { x: 0, y: 120, w: 60, h: 400 },
        config: {
          queries: [{
            queryId: 'A',
            queryLanguage: 'promql',
            queryString: 'sum(rate(aws_lambda_errors_sum{function_name="OrderProcessor"}[5m]))',
          }],
          visualization: 'line',
        },
      },
    ],
  }),
});
```

`OmniDashboardBody.fromString()` takes the JSON as a string. `OmniDashboardBody.fromFile()` reads it from a file when the
dashboard is defined; build the path from `__dirname` so that it does not depend on the directory the app runs in:

```ts
declare const space: cloudwatch.Space;

new cloudwatch.OmniDashboard(this, 'FromFile', {
  space,
  omniDashboardName: 'from-file',
  body: cloudwatch.OmniDashboardBody.fromFile(path.join(__dirname, 'dashboard.json')),
});
```

The construct passes the body through without checking it: CloudFormation and the service reject a body they cannot read
when the stack is deployed.

A space, including one referenced with `Space.fromSpaceArn()` or `Space.fromSpaceAttributes()`, can also add the
dashboard itself, with `addOmniDashboard()`:

```ts
declare const space: cloudwatch.ISpace;

space.addOmniDashboard('Overview', {
  omniDashboardName: 'overview',
  body: cloudwatch.OmniDashboardBody.fromString('{"panels":[]}'),
});
```

The dashboard's `space` is create-only, so moving a dashboard to another space replaces it. Its name, body, description
and tags update in place. Removing `description` leaves the previous description on the dashboard. Who can see and edit a
dashboard is set by the space's access grants, in addition to the IAM permissions that let a principal reach CloudWatch
Omni.

To reference an existing dashboard, use `OmniDashboard.fromOmniDashboardAttributes()` with its space and ID. A dashboard
referenced with `OmniDashboard.fromOmniDashboardArn()` has no known space, because the ARN does not carry it, so reading its
`omniDashboardRef` throws.

```ts
declare const space: cloudwatch.ISpace;

const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardAttributes(this, 'Existing', {
  space,
  omniDashboardId: 'c3d4e5f6-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
});
```

`OmniDashboard` and the [`Dashboard`](#dashboards) construct are separate resources. `Dashboard` creates a classic
CloudWatch dashboard (`AWS::CloudWatch::Dashboard`) from widgets and metrics, and `OmniDashboard` creates a CloudWatch Omni
dashboard (`AWS::CloudWatch::OmniDashboard`) in a space. They share no widget or metric classes.

### Access grants

An access grant gives a principal a permission in a space. The principal is who gets access, such as an IAM role or an
IAM Identity Center group, and the permission is either a built-in level that covers the whole space or a list of
specific actions (see [Scoped actions and custom permissions](#scoped-actions-and-custom-permissions)). The built-in
levels are:

- `AccessGrantPermission.READ` (Viewer): read-only access to the whole space, including queries and the Omni agent.
- `AccessGrantPermission.READ_WRITE_DELETE` (Editor): everything a Viewer can do, plus creating, changing and deleting
  resources other than integrations, and managing datasets.
- `AccessGrantPermission.SPACE_ADMIN` (Space Admin): full access, including managing members and their permissions, and
  connecting, changing and removing integrations.

```ts
declare const space: cloudwatch.Space;
declare const operators: iam.IRole;

new cloudwatch.AccessGrant(this, 'OperatorsView', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.iamRole(operators),
  permission: cloudwatch.AccessGrantPermission.READ,
});
new cloudwatch.AccessGrant(this, 'SreEditors', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.identityCenterGroup('a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6'),
  permission: cloudwatch.AccessGrantPermission.READ_WRITE_DELETE,
});
```

`space.addAccessGrant()` defines the grant as a child of the space, with the space filled in:

```ts
declare const space: cloudwatch.Space;
declare const operators: iam.IRole;

space.addAccessGrant('OperatorsAdmin', {
  principal: cloudwatch.AccessGrantPrincipal.iamRole(operators),
  permission: cloudwatch.AccessGrantPermission.SPACE_ADMIN,
});
```

`AccessGrantPrincipal` sends the identifier that the service expects:

| Factory | Principal type | Principal ID |
| --- | --- | --- |
| `iamRole(role)` | `IAM_ROLE` | The role ARN |
| `iamUser(user)` | `IAM_USER` | The user ARN |
| `accountRoot()` | `IAM_ROOT` | `arn:<partition>:iam::<account>:root` of the account the grant is deployed in |
| `identityCenterUser(options)` | `IDC_USER` | The Identity Store user ID, and optionally user attributes |
| `identityCenterGroup(groupId)` | `IDC_GROUP` | The Identity Store group ID |
| `accessProfile(profile)` | `ACCESS_PROFILE` | The access profile ID |
| `allAlerts()` | `ALERT` | `ALL`, every alert in the space |
| `of(principalType, principalId)` | as given | as given |

An IAM principal must be in the space's account. An
access profile cannot get `SPACE_ADMIN`.

An Identity Center user is selected by user ID, by user attributes, or both. With attributes and no user ID, the grant
applies to every Identity Center user who matches all the attributes, including users added later. With both, it applies
to that user while the user matches the attributes. The attribute keys are `userName`, `active`, `userStatus`,
`displayName`, `email`, `name.givenName`, `name.familyName`, `enterprise.department`, `enterprise.division`,
`enterprise.organization`, `enterprise.costCenter` and `enterprise.employeeNumber`, and the value of `active` is `true` or
`false`.

```ts
declare const space: cloudwatch.Space;

// Every active Identity Center user in the SRE department gets Viewer access
new cloudwatch.AccessGrant(this, 'SreDepartmentView', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.identityCenterUser({
    attributes: { 'enterprise.department': 'sre', 'active': 'true' },
  }),
  permission: cloudwatch.AccessGrantPermission.READ,
});
```

#### Scoped actions and custom permissions

`AccessGrantPermission.custom()` gives exactly the listed actions, optionally limited to resources, and nothing else. Each
`ScopedAction` lists actions in `service:Action` form, and each `ResourceScope` limits them to one `ScopedResourceType`, to
specific resource ARNs, or to resources with given tags. A grant has at most 20 scoped actions. See
[Custom grant actions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-custom-grant-actions.html) for
the actions and what each one needs; for example, viewing a dashboard also needs the query actions.

```ts
declare const space: cloudwatch.Space;
declare const sre: iam.IRole;

// Lists and opens only the dashboards tagged Team=sre
new cloudwatch.AccessGrant(this, 'SreDashboards', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.iamRole(sre),
  permission: cloudwatch.AccessGrantPermission.custom([{
    actions: ['cloudwatch:ListOmniDashboards', 'cloudwatch:GetOmniDashboard'],
    resources: [{ resourceType: cloudwatch.ScopedResourceType.OMNI_DASHBOARD, tags: { Team: 'sre' } }],
  }]),
});
```

`contextConditions` limits which integration target a `cloudwatch:InvokeIntegration` request can name: `channelNames`
for Slack channels and `serviceIds` for PagerDuty services. Use one key per scoped action, and put Slack and PagerDuty in
separate scoped actions.

```ts
declare const space: cloudwatch.Space;
declare const responders: iam.IRole;

// Posts only to the Slack channels oncall-alerts and sre
new cloudwatch.AccessGrant(this, 'SlackResponders', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.iamRole(responders),
  permission: cloudwatch.AccessGrantPermission.custom([{
    actions: ['cloudwatch:InvokeIntegration'],
    contextConditions: { channelNames: ['oncall-alerts', 'sre'] },
  }]),
});
```

`withActionScopes()` narrows a built-in level: each scoped action limits only the actions it names, which must belong to
the level, and the principal keeps the rest of the level. To allow only the listed actions, use `custom()`, which lists
every scoped action of a custom permission; `withActionScopes()` throws on a custom permission.

On `ScopedResourceType.DATASET`, a `dataScope` limits which rows of telemetry the principal can read. A row matches when
it matches every condition of any one `RowScopeGroup`, and a condition matches when the field equals one of its values.
The conditions filter only the signal types in `signalTypes`: the principal reads every row of a signal type the list
does not name. Dataset scopes allow the actions `GetRecords`, `GetMetricData` and `ListMetrics`.

A data scope filters log and trace rows at read time; it is not a containment boundary. It does not filter metrics, and it
does not apply to dataset creation and export, AI-assisted summaries or prompt playground runs, so a principal that can
build a dataset can still reach the filtered rows. Scope or leave out those actions as well. See
[Control access to your space](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-control-access-to-your-space.html).

```ts
declare const space: cloudwatch.Space;
declare const checkoutTeam: iam.IRole;

// Viewer access, with log and trace queries filtered to rows where
// (service.name = checkout AND environment = prod) OR (service.name = payments)
new cloudwatch.AccessGrant(this, 'CheckoutView', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.iamRole(checkoutTeam),
  permission: cloudwatch.AccessGrantPermission.READ.withActionScopes([{
    actions: ['cloudwatch:GetRecords', 'cloudwatch:GetMetricData', 'cloudwatch:ListMetrics'],
    resources: [{
      resourceType: cloudwatch.ScopedResourceType.DATASET,
      dataScope: {
        signalTypes: [cloudwatch.SignalType.LOGS, cloudwatch.SignalType.TRACES],
        rowScopeGroups: [
          {
            conditions: [
              { field: "resource['attributes']['service.name']", values: ['checkout'] },
              { field: "resource['attributes']['deployment.environment.name']", values: ['prod'] },
            ],
          },
          { conditions: [{ field: "resource['attributes']['service.name']", values: ['payments'] }] },
        ],
      },
    }],
  }]),
});
```

A principal with several grants gets the union of what they allow, so a grant without a row scope gives the full view
whatever the others limit.

`AccessGrantPermission.assumeAccessProfile()` lets a principal run as an access profile. It renders a custom permission
with the action `cloudwatch:AssumeAccessProfile` on the profile's ARN. `AccessGrantPrincipal.allAlerts()` names every
alert in the space and accepts only this permission:

```ts
declare const space: cloudwatch.Space;
declare const profile: cloudwatch.AccessProfile;

new cloudwatch.AccessGrant(this, 'AlertsAssumeProfile', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
  permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(profile),
});
```

`ScopedResourceType.of()` and `SignalType.of()` name values that have no static member yet.

#### Domain ID and replacement

An access grant needs the ID of its space's domain. A `Space` or `CfnSpace` of the app carries it, and so does a space
referenced with `Space.fromSpaceAttributes({ spaceArn, domainId })`. For a space that does not carry it, such as one
referenced with `Space.fromSpaceArn()`, pass `domain`; without it, the grant throws at synthesis. When the space carries
a domain ID, `domain` is not used.

```ts
declare const sre: iam.IRole;

const space = cloudwatch.Space.fromSpaceArn(this, 'Space', 'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab');
space.addAccessGrant('SreView', {
  domain: cloudwatch.DomainIdentifier.fromDomainId('d-abc456'),
  principal: cloudwatch.AccessGrantPrincipal.iamRole(sre),
  permission: cloudwatch.AccessGrantPermission.READ,
});
```

Every property of an access grant is create-only, so any change to a grant replaces it. Unlike the CloudFormation default,
the `AWS::CloudWatch::AccessGrant` resource type declares the replacement strategy `delete_then_create`: CloudFormation
deletes the old grant before it creates the new one, and the principal has no access in between. This includes tags, and
tags added with `Tags.of()` to a scope that contains the grant, so a tag change on a stack replaces every grant in it. When
`accessGrantName` is omitted, the construct generates a name from the construct path.

The service does not delete the last grant that gives Space Admin access in a space, so replacing or removing that grant
fails. Before you change or remove it, add another Space Admin grant. The identity that creates a space gets a
service-managed Space Admin grant, so a grant defined in the app is usually not the last one. See
[Manage space members and permissions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-manage-space-members-and-permissions.html).

To reference an existing access grant, use `AccessGrant.fromAccessGrantArn()`:

```ts
const grant = cloudwatch.AccessGrant.fromAccessGrantArn(this, 'Grant',
  'arn:aws:cloudwatch:us-east-1:123456789012:access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d');
```

### Access profiles

An access profile is an identity in a space for work that runs when no one is signed in, such as an alert that evaluates
its query on a schedule. A profile has no access of its own: access grants whose principal is the profile decide what it
can read, and grants with `AccessGrantPermission.assumeAccessProfile()` decide who can run as it. `space` takes any
`ISpaceRef`, so a `Space`, a `CfnSpace` or a referenced space works.

```ts
declare const space: cloudwatch.Space;

const profile = new cloudwatch.AccessProfile(this, 'ReadersProfile', {
  space,
  accessProfileName: 'readers',
  description: 'Read-only access profile for the service space.',
});
```

`accessProfileName`, `description` and `tags` update in place, and a change to `space` replaces the profile. Removing
`description` leaves the previous description on the profile. An update to the profile also replaces every access grant
in the stack that refers to it, both the grants to the profile and the `assumeAccessProfile()` grants, because every
property of an access grant is create-only. A replaced grant is deleted before its replacement is created, so the
access it gives stops until the new grant exists.

`profile.addAccessGrant()` defines an access grant in the profile's space whose principal is the profile, as a child of
the profile. It takes the same options as `space.addAccessGrant()` without `principal`, and the service rejects
`AccessGrantPermission.SPACE_ADMIN` for a profile. The two grants below give the profile the same permission; they differ
only in their construct path, and so in their generated `accessGrantName`:

```ts
declare const profile: cloudwatch.AccessProfile;

profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ });

new cloudwatch.AccessGrant(this, 'ProfileView', {
  space: profile.space,
  principal: cloudwatch.AccessGrantPrincipal.accessProfile(profile),
  permission: cloudwatch.AccessGrantPermission.READ,
});
```

To reference an existing access profile, use `AccessProfile.fromAccessProfileAttributes()` with its space and ID. The
profile's ARN does not carry the ID of its space, so there is no method that takes only the ARN. A referenced profile
also has `addAccessGrant()`:

```ts
declare const space: cloudwatch.ISpace;

const profile = cloudwatch.AccessProfile.fromAccessProfileAttributes(this, 'Profile', {
  space,
  accessProfileId: 'cw-ap-123456789012-use1-readers-a1b2c3d4',
});
profile.addAccessGrant('View', { permission: cloudwatch.AccessGrantPermission.READ });
```

### Alerts

An alert runs a SQL or PromQL query in a space on a schedule, compares the result with a warning threshold, a critical
threshold, or both, and is always in one of four states: `OK`, `WARNING`, `CRITICAL` or `NODATA`. An alert runs as an
access profile, so the profile, and not the identity that deploys the alert, decides what the query can read.

#### Defining an alert

Every alert needs an access profile, a grant that lets alerts run as the profile, and a grant that lets the profile read
the data the query references when the alert is evaluated:

```ts
declare const space: cloudwatch.Space;

const profile = new cloudwatch.AccessProfile(this, 'CheckoutAlertsProfile', {
  space,
  accessProfileName: 'checkout-alerts',
  description: 'The identity that checkout alerts run as.',
});

// Every alert in the space may run as the profile
new cloudwatch.AccessGrant(this, 'AlertsAssumeCheckoutProfile', {
  space,
  principal: cloudwatch.AccessGrantPrincipal.allAlerts(),
  permission: cloudwatch.AccessGrantPermission.assumeAccessProfile(profile),
});

// The profile can read the space's telemetry
profile.addAccessGrant('Read', { permission: cloudwatch.AccessGrantPermission.READ });

new cloudwatch.Alert(this, 'CheckoutServerErrors', {
  space,
  alertName: 'checkout-5xx-responses',
  profile,
  rule: cloudwatch.AlertRule.telemetry({
    query: 'SELECT * FROM "logs.default" '
      + "WHERE resource['attributes']['service.name'] = 'checkout' "
      + "AND attributes['http.response.status_code'] >= 500",
    language: cloudwatch.AlertQueryLanguage.SQL,
    condition: cloudwatch.AlertCondition.rowCount({
      comparator: cloudwatch.AlertComparator.GREATER_THAN,
      warningThreshold: 10,
      criticalThreshold: 50,
    }),
    evaluationInterval: Duration.minutes(1),
    pendingDuration: Duration.minutes(2),
  }),
});
```

When it creates or updates an alert, the service checks that alerts can assume the profile, that the identity deploying
the alert can assume the profile, and that the profile can invoke the integrations the alert notifies, and rejects the
alert otherwise. It does not check that the profile can read the data the query references: without that access the
alert is created, then fails or reports `NODATA` when it is evaluated. The alert depends on the
profile and on every access grant in the profile's stack that names the profile, as its principal or through
`assumeAccessProfile()`, so CloudFormation creates those grants before the alert without an explicit `addDependency()`.
This holds for an `AccessProfile`, and for a profile referenced with `AccessProfile.fromAccessProfileAttributes()` in the
alert's stack. A referenced profile in another stack adds no dependency on its grants, because that stack can depend on
the alert's stack.
A grant with a scoped action limited to `ScopedResourceType.ALERT` resources is the exception: it can reference an
alert on the profile, and the service does not need it to create the alert, so the alert does not depend on it. This
applies to the whole grant, so keep alert resources and other resources in separate grants when the alert must wait
for the others.
CDK cannot see grants that are defined as `CfnAccessGrant` or outside the app, or grants that name a
`CfnAccessProfile`; add a dependency on them with `alert.node.addDependency(...)`. A grant in another stack than the
profile is not a dependency of the alert either. When that grant is in the alert's stack, add the dependency with
`alert.node.addDependency(grant)`; otherwise make the alert's stack depend on the grant's stack, for example
`alertStack.addDependency(grantStack)`. When the profile is in the alert's stack, define its grants in that stack too:
a grant in another stack already depends on the alert's stack through the profile, so a dependency the other way would
be a cycle. A deploy role with least privilege also needs `cloudwatch:AssumeAccessProfile` on the profile.

`space.addAlert()` defines an alert in the space, as a child of the space, and takes the same options without `space`.

`alertName`, `profile`, `rule`, `description`, `notificationRules`, `notificationsEnabled` and `tags` update in place,
and a change to `space` replaces the alert. `notificationsEnabled: false` keeps the alert evaluating and recording its
state but stops its notifications.

#### Alert rules

`AlertRule.telemetry()` runs a query and compares its result with the thresholds of a condition.
`AlertCondition.rowCount()` compares the number of rows the query returns. `AlertCondition.fieldValue()` compares the
value of a field in each row and tracks each row as a contributor; a PromQL query returns the series value in the field
`value`:

```ts
declare const space: cloudwatch.Space;
declare const profile: cloudwatch.AccessProfile;

new cloudwatch.Alert(this, 'TargetsDown', {
  space,
  alertName: 'scrape-targets-down',
  profile,
  rule: cloudwatch.AlertRule.telemetry({
    query: 'up',
    language: cloudwatch.AlertQueryLanguage.PROMQL,
    condition: cloudwatch.AlertCondition.fieldValue('value', {
      comparator: cloudwatch.AlertComparator.LESS_THAN,
      criticalThreshold: 1,
    }),
    evaluationInterval: Duration.seconds(30),
    recoveryDuration: Duration.minutes(5),
    treatNoDataAs: cloudwatch.AlertState.CRITICAL,
  }),
});
```

`evaluationInterval` is 30 seconds, 1, 2, 5, 10, 15 or 30 minutes, or 1 hour. `pendingDuration` sets how long results
must stay past a threshold before the alert changes state, and `recoveryDuration` how long they must stay clear before
it returns to `OK`; each is a whole multiple of `evaluationInterval`, and zero changes the state at once. The construct
rejects a duration that is not a whole multiple of the interval, and the service rejects another interval at deployment. `treatNoDataAs` sets the state the alert reports when the query
returns nothing to evaluate, `NODATA` by default.

To reference an existing alert, use `Alert.fromAlertAttributes()` with its space and ID, or `Alert.fromAlertArn()` with
its ARN. The ARN does not carry the ID of the alert's space, so an alert referenced by ARN has no `space`, and reading its
`alertRef` throws:

```ts
declare const space: cloudwatch.ISpace;

const alert = cloudwatch.Alert.fromAlertAttributes(this, 'Alert', {
  space,
  alertId: '0123456789abcdef0123456789abcdef',
});
const byArn = cloudwatch.Alert.fromAlertArn(this, 'AlertByArn',
  'arn:aws:cloudwatch:us-east-1:123456789012:alert/0123456789abcdef0123456789abcdef');
```

#### Alert notifications

A notification rule names the states that trigger it, or every state when it names none, and one target. An alert
without notification rules sends nothing, and an alert has at most 5 rules, given in `notificationRules` or added with
`addNotification()`. A common setup sends `WARNING` to a team target, `CRITICAL` to a paging target, and `OK` to both, so
the people who were notified know when the alert cleared:

```ts
declare const alert: cloudwatch.Alert;
// Integrations connected in the CloudWatch console, by ARN
declare const teamSlackArn: string;
declare const pagerDutyArn: string;

alert.addNotification({
  target: cloudwatch.AlertTarget.slack(teamSlackArn, 'checkout-alerts'),
  states: [cloudwatch.AlertState.WARNING, cloudwatch.AlertState.OK],
});
alert.addNotification({
  target: cloudwatch.AlertTarget.pagerDuty(pagerDutyArn),
  states: [cloudwatch.AlertState.CRITICAL, cloudwatch.AlertState.OK],
});

const auditTopic = new sns.Topic(this, 'AlertAudit');
alert.addNotification({ target: cloudwatch.AlertTarget.sns(auditTopic) }); // every state
```

Slack, PagerDuty and external agent integrations are connected in the CloudWatch console, because connecting one needs an
authorization step in the vendor's application; an alert takes an integration by its ARN, from the console or
`aws cloudwatch-omni list-integrations`. `AlertTarget.slack()` takes the channel to post to. For a Slack or PagerDuty
target, the alert's access profile needs `cloudwatch:InvokeIntegration` on the integration, and the service rejects the
alert without it. A grant on the profile can name the channels and services the alert may use:

```ts
declare const space: cloudwatch.Space;
declare const profile: cloudwatch.AccessProfile;

profile.addAccessGrant('NotifyIntegrations', {
  permission: cloudwatch.AccessGrantPermission.custom([
    { actions: ['cloudwatch:InvokeIntegration'], contextConditions: { channelNames: ['checkout-alerts'] } },
    { actions: ['cloudwatch:InvokeIntegration'], contextConditions: { serviceIds: ['PABC123'] } },
  ]),
});
```

`AlertTarget.of()` takes any target type and ARN, for example `AlertTargetType.INVESTIGATION` with the ARN of an
external agent integration; a rule with that target must list one or more of `WARNING`, `CRITICAL` and `NODATA`.

`AlertTarget.sns()` lets `cloudwatch.amazonaws.com` publish to the topic for alerts in the alert's account and Region,
through the topic policy and, for a topic encrypted with a customer managed key, the key policy. A topic referenced with
`Topic.fromTopicArn()` has no policy in the app, so its policy must allow this already. The service does not check the
topic policy when it creates the alert, and drops notifications it cannot publish.

### Organization domains

An organization in AWS Organizations that uses CloudWatch Omni in many accounts can configure sign-in once, with an
organization domain, instead of a domain in each account. The organization domain is defined in the management account,
the spaces of the member accounts belong to it, and organization access grants give principals administrative access to
it. Before you create an organization domain, enable trusted access for CloudWatch in AWS Organizations. See
[Set up CloudWatch Omni for your organization](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-set-up-omni-for-your-organization.html).

Deploy this stack to the management account:

```ts
const orgDomain = new cloudwatch.DomainForOrganization(this, 'OrgDomain', {
  domainName: 'org-observability',
  identityProviders: [cloudwatch.IdentityProvider.IDC],
  identityCenterInstance: cloudwatch.IdentityCenterInstance.fromInstanceArn(
    'arn:aws:sso:::instance/ssoins-1a2b3c4d5e6f7a8b'),
});

orgDomain.addAccessGrant('PlatformAdmins', {
  accessGrantName: 'platform-admins',
  principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.identityCenterGroup('a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6'),
});
```

When the organization domain uses IAM Identity Center, deploy it in the primary Region of the Identity Center instance.
The Region of an organization domain cannot change after it is created. As with an account domain, `IdentityProvider.IDC`
requires `identityCenterInstance`, and an `identityCenterInstance` without `IdentityProvider.IDC` produces a warning.

A member account creates its spaces in its own stacks and names the organization domain by ID (see [Spaces](#spaces)).
`DomainForOrganization.fromDomainForOrganizationId()` and `DomainForOrganization.fromDomainForOrganizationArn()` reference
an existing organization domain:

```ts
const orgDomain = cloudwatch.DomainForOrganization.fromDomainForOrganizationId(this, 'OrgDomain', 'd-abc456');

new cloudwatch.Space(this, 'Space', {
  domain: cloudwatch.DomainIdentifier.fromDomainForOrganization(orgDomain),
  spaceName: 'payments',
});
```

An organization domain referenced by ID has no known ARN, and reading its `domainForOrganizationArn` throws.

Creating an organization access grant requires a domain admin: a principal with an `ADMIN` organization access grant on
the domain. When the stack creates the organization domain, the service gives the deployment role that grant. For a
referenced organization domain that was created elsewhere, such as on the CloudWatch Omni setup page, a domain admin in
the management account must first add an `ADMIN` organization access grant for the stack's CloudFormation execution role
before `addAccessGrant()` or `DomainAccessGrantForOrganization` can deploy.

#### Organization domain rules

- An organization has at most one organization domain. It is created, updated and deleted from the management account.
- The management account cannot create an organization domain while it has an account `Domain`, and an account cannot
  create its own `Domain` while an organization domain governs it. The management account cannot create a space in the
  organization domain.
- The service gives an `ADMIN` grant to the identity that creates the organization domain. Under CloudFormation that is
  the deployment role, not a person, so add organization access grants for the people who administer the domain.
- By default the organization domain, and the domain access role the construct creates for it, are retained when they are
  removed from the stack. Set `removalPolicy: RemovalPolicy.DESTROY` to delete both with the stack.
- `domainAccessRole` is create-only. CloudFormation replaces a resource by creating the new one before it deletes the old
  one, and an organization has at most one organization domain, so a change to the role, including between the default
  role and a supplied one, fails the deployment. To change the role, delete the organization domain and create it again:
  deploy `removalPolicy: RemovalPolicy.DESTROY` first, then remove the domain in one deployment and add it back with the
  new role in the next.

#### Domain access role

CloudWatch Omni assumes the domain access role to manage the organization domain. When `domainAccessRole` is omitted, the
construct creates a role that trusts `cloudwatch.amazonaws.com` for `sts:AssumeRole`, `sts:TagSession` and
`sts:SetContext`, on the conditions that `aws:SourceAccount` is the stack's account and `aws:SourceArn` matches
`arn:<partition>:cloudwatch:*:<account>:organization-domain/*`, and attaches the AWS managed policy
`CloudWatchOmniDomainAccessPolicy`. The source ARN is a pattern because the ID of the organization domain is not known
when the role is created. A role you supply needs the same trust and permissions: the service checks that it can assume
the role when it creates the organization domain, and the deployment fails if it cannot. The role is available as
`orgDomain.domainAccessRole`.

```ts
new cloudwatch.DomainForOrganization(this, 'OrgDomain', {
  domainName: 'org-observability',
  identityProviders: [cloudwatch.IdentityProvider.IAM],
  domainAccessRole: iam.Role.fromRoleArn(this, 'DomainAccessRole', 'arn:aws:iam::123456789012:role/MyOmniDomainAccessRole'),
});
```

The identity that deploys the stack passes the domain access role to the service, so it needs `iam:PassRole` on the
role, with `iam:PassedToService` equal to `cloudwatch.amazonaws.com`. The default CDK bootstrap execution role already
allows this.

#### Organization access grants

An organization access grant gives a principal administrative access to the organization domain. It always confers the
`ADMIN` permission, so it has no `permission` property. `DomainAccessGrantForOrganizationPrincipal` sends the identifier
that the service expects:

| Factory | Principal type | Principal ID |
| --- | --- | --- |
| `iamRole(role)` | `IAM_ROLE` | The role ARN |
| `iamUser(user)` | `IAM_USER` | The user ARN |
| `accountRoot()` | `IAM_ROOT` | `arn:<partition>:iam::<account>:root` of the account the grant is deployed in |
| `identityCenterUser(options)` | `IDC_USER` | The Identity Store user ID, and optionally user attributes |
| `identityCenterGroup(groupId)` | `IDC_GROUP` | The Identity Store group ID |
| `of(principalType, principalId)` | as given | as given |

An IAM principal must be in the management account or a delegated administrator account. An Identity Center user is
selected as for an access grant (see [Access grants](#access-grants)).

```ts
declare const orgDomain: cloudwatch.DomainForOrganization;
declare const platformAdmins: iam.IRole;

new cloudwatch.DomainAccessGrantForOrganization(this, 'PlatformAdmins', {
  domain: orgDomain,
  principal: cloudwatch.DomainAccessGrantForOrganizationPrincipal.iamRole(platformAdmins),
});
```

Every property of an organization access grant is create-only, and the resource type declares the replacement strategy
`delete_then_create`, so any change replaces the grant and the principal has no access in between. This includes tags,
and tags added with `Tags.of()` to a scope that contains the grant. When `accessGrantName` is omitted, the construct
generates a name from the construct path.

To reference an existing organization access grant, use `DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn()`:

```ts
const grant = cloudwatch.DomainAccessGrantForOrganization.fromDomainAccessGrantForOrganizationArn(this, 'Grant',
  'arn:aws:cloudwatch:us-east-1:123456789012:organization-access-grant/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d');
```
