import { Match, Template } from '../../assertions';
import { CfnParameter, Duration, Stack, TimeZone } from '../../core';
import { Alarm, AnomalyDetectionAlarm, EvaluationWindow, MathExpression, Metric } from '../lib';

const testMetric = new Metric({
  namespace: 'CDK/Test',
  metricName: 'Metric',
});

describe('evaluation window', () => {
  test('alarm without evaluationWindow renders no EvaluationWindow', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: testMetric,
      threshold: 1000,
      evaluationPeriods: 3,
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: Match.absent(),
    });
  });

  test('single metric alarm with wall clock window and timezone', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.hours(1) }),
      threshold: 1000,
      evaluationPeriods: 3,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.AMERICA_NEW_YORK }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      Period: 3600,
      EvaluationWindow: {
        WallClockWindow: {
          Timezone: 'America/New_York',
        },
      },
    });
  });

  test('single metric alarm with wall clock window and no timezone', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.minutes(5) }),
      threshold: 1000,
      evaluationPeriods: 3,
      evaluationWindow: EvaluationWindow.wallClockWindow(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: {
        WallClockWindow: {},
      },
    });
  });

  test.each([
    '+05:30', 'Z', 'UTC+05:30', 'GMT-08:00', 'UT+01', '+0530', '+05', '+5', '-03:30:00', '+053000', '+18:00', '-18:00',
    'UTC', 'GMT', 'UT', 'GMT0', 'Etc/GMT+5', 'EST5EDT', 'America/Argentina/Buenos_Aires',
  ])('wall clock window passes the %s time zone through', (timezone) => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.hours(1) }),
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone) }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: {
        WallClockWindow: {
          Timezone: timezone,
        },
      },
    });
  });

  test.each([
    '+05:3000', '+0530:00', '+5:30', '+19:00', '+18:01', '-18:00:01', '+05:60', '+', 'A', 'z',
    'UTC+', 'UTC+5:30', 'GMT+19', 'America/New York', '5foo', '/Foo', ' UTC',
  ])('throws when the wall clock time zone %p has a form the service rejects', (timezone) => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.hours(1) }),
        threshold: 1000,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone) }),
      });
    }).toThrow(`or such an offset prefixed with 'UTC', 'GMT' or 'UT', got '${timezone}'`);
  });

  test.each([
    '+05:07', '+05:31', '-08:01', 'UTC+05:07', 'GMT-08:03', 'UT+01:04', '+0507', '+05:30:30', '+053030', '-00:00:01',
  ])('throws when the wall clock time zone offset %s is not a multiple of 5 minutes', (timezone) => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.hours(1) }),
        threshold: 1000,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone) }),
      });
    }).toThrow(`The UTC offset of a wall clock window time zone must be a multiple of 5 minutes, got '${timezone}'`);
  });

  test.each([
    ['', 0],
    ['A'.repeat(51), 51],
  ])('throws when the wall clock time zone %p is not 1 to 50 characters long', (timezone, length) => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.hours(1) }),
        threshold: 1000,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone) }),
      });
    }).toThrow(`The time zone of a wall clock window must be between 1 and 50 characters long, got ${length} characters`);
  });

  test('wall clock window accepts a 50 character time zone', () => {
    const stack = new Stack();
    const timezone = 'A'.repeat(50);

    new Alarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.hours(1) }),
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone) }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: { WallClockWindow: { Timezone: timezone } },
    });
  });

  test('wall clock window does not validate a time zone that is a token', () => {
    const stack = new Stack();
    const timezone = new CfnParameter(stack, 'TimeZone', { type: 'String' });

    new Alarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.hours(1) }),
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of(timezone.valueAsString) }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: { WallClockWindow: { Timezone: { Ref: 'TimeZone' } } },
    });
  });

  test('metric.createAlarm validates the wall clock time zone', () => {
    const stack = new Stack();

    expect(() => {
      testMetric.with({ period: Duration.hours(1) }).createAlarm(stack, 'Alarm', {
        threshold: 1000,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.of('+05:07') }),
      });
    }).toThrow(/must be a multiple of 5 minutes/);
  });

  test('explicit sliding window renders SlidingWindow member', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: testMetric,
      threshold: 1000,
      evaluationPeriods: 3,
      evaluationWindow: EvaluationWindow.slidingWindow(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: {
        SlidingWindow: {},
      },
    });
  });

  test.each([60, 300, 3600, 86400, 604800])('wall clock window accepts supported period %d', (period) => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.seconds(period) }),
        threshold: 1000,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).not.toThrow();
  });

  test('math expression alarm with wall clock window and supported periods', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: new MathExpression({
        expression: 'a + b',
        usingMetrics: {
          a: testMetric.with({ period: Duration.minutes(5) }),
          b: testMetric.with({ period: Duration.minutes(5) }),
        },
      }),
      threshold: 1000,
      evaluationPeriods: 3,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.ETC_UTC }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: {
        WallClockWindow: {
          Timezone: 'Etc/UTC',
        },
      },
    });
  });

  test('metric insights alarm (SELECT expression) with wall clock window', () => {
    const stack = new Stack();

    new Alarm(stack, 'Alarm', {
      metric: new MathExpression({
        expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
        period: Duration.minutes(5),
      }),
      threshold: 80,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: {
        WallClockWindow: {},
      },
      Metrics: [
        {
          Expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
          Period: 300,
        },
      ],
    });
  });

  test('anomaly detection alarm with wall clock window', () => {
    const stack = new Stack();

    new AnomalyDetectionAlarm(stack, 'Alarm', {
      metric: testMetric.with({ period: Duration.hours(1) }),
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.AMERICA_NEW_YORK }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      ThresholdMetricId: 'expr_1',
      EvaluationWindow: {
        WallClockWindow: {
          Timezone: 'America/New_York',
        },
      },
    });
  });

  test('metric.createAlarm forwards the evaluation window', () => {
    const stack = new Stack();

    testMetric.with({ period: Duration.hours(1) }).createAlarm(stack, 'Alarm', {
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.AMERICA_NEW_YORK }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: { WallClockWindow: { Timezone: 'America/New_York' } },
    });
  });

  test('MathExpression.createAlarm forwards the evaluation window', () => {
    const stack = new Stack();

    new MathExpression({ expression: 'm1', usingMetrics: { m1: testMetric } }).createAlarm(stack, 'Alarm', {
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.slidingWindow(),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationWindow: { SlidingWindow: {} },
    });
  });

  test('metric.createAlarm validates wall clock periods', () => {
    const stack = new Stack();

    expect(() => testMetric.with({ period: Duration.minutes(2) }).createAlarm(stack, 'Alarm', {
      threshold: 1000,
      evaluationPeriods: 1,
      evaluationWindow: EvaluationWindow.wallClockWindow(),
    })).toThrow(/all metric periods must be one of 60, 300, 3600, 86400, 604800 seconds, got 120/);
  });

  test('throws when wall clock window is used with an unsupported period', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.minutes(2) }),
        threshold: 1000,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).toThrow(/all metric periods must be one of 60, 300, 3600, 86400, 604800 seconds, got 120/);
  });

  test('throws when a math expression has an unsupported period', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: new MathExpression({
          expression: 'a + b',
          period: Duration.minutes(15),
          usingMetrics: {
            a: testMetric,
            b: testMetric,
          },
        }),
        threshold: 1000,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).toThrow(/all metric periods must be one of 60, 300, 3600, 86400, 604800 seconds, got 900/);
  });

  test('throws when a Metrics Insights query has an unsupported period with a wall clock window', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: new MathExpression({
          expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
          period: Duration.minutes(2),
        }),
        threshold: 80,
        evaluationPeriods: 1,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).toThrow(/all metric periods must be one of 60, 300, 3600, 86400, 604800 seconds, got 120/);
  });

  test('throws when a Metrics Insights alarm with a wall clock window exceeds the 3 hour time range', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: new MathExpression({
          expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
          period: Duration.hours(1),
        }),
        threshold: 80,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).toThrow(/period \* \(evaluationPeriods \+ 1\) of at most 10800 seconds \(3 hours\), got 3600 \* \(3 \+ 1\) = 14400/);
  });

  test('accepts a Metrics Insights alarm with a wall clock window within the 3 hour time range', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: new MathExpression({
          expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
          period: Duration.hours(1),
        }),
        threshold: 80,
        evaluationPeriods: 2,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
    }).not.toThrow();
  });

  test('the 3 hour wall clock limit does not apply to ordinary metric math or sliding windows', () => {
    const stack = new Stack();

    expect(() => {
      // 1 h x (3 + 1) would exceed the 3 hour limit if it were applied to ordinary metric math
      new Alarm(stack, 'MathAlarm', {
        metric: new MathExpression({
          expression: 'a + b',
          period: Duration.hours(1),
          usingMetrics: {
            a: testMetric.with({ period: Duration.hours(1) }),
            b: testMetric.with({ period: Duration.hours(1) }),
          },
        }),
        threshold: 1000,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
      // A non-SELECT expression without sub-metrics renders its own Period: 3600, so only the
      // SELECT check keeps it out of the 3 hour limit
      new Alarm(stack, 'NonInsightsExpressionAlarm', {
        metric: new MathExpression({
          expression: "INSIGHT_RULE_METRIC('MyRule', 'UniqueContributors')",
          period: Duration.hours(1),
        }),
        threshold: 1000,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.wallClockWindow(),
      });
      new Alarm(stack, 'SlidingInsightsAlarm', {
        metric: new MathExpression({
          expression: 'SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId)',
          period: Duration.hours(1),
        }),
        threshold: 80,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.slidingWindow(),
      });
    }).not.toThrow();
  });

  test('sliding window does not restrict periods', () => {
    const stack = new Stack();

    expect(() => {
      new Alarm(stack, 'Alarm', {
        metric: testMetric.with({ period: Duration.minutes(2) }),
        threshold: 1000,
        evaluationPeriods: 3,
        evaluationWindow: EvaluationWindow.slidingWindow(),
      });
    }).not.toThrow();
  });
});
