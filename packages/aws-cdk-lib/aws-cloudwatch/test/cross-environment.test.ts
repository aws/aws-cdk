import { Annotations, Match, Template } from '../../assertions';
import { Duration, Stack, Token, Aws } from '../../core';
import type { IWidget } from '../lib';
import { Alarm, GraphWidget, MathExpression, Metric } from '../lib';

const a = new Metric({ namespace: 'Test', metricName: 'ACount' });

let stack1: Stack;
let stack2: Stack;
let stack3: Stack;
let stack4: Stack;
describe('cross environment', () => {
  beforeEach(() => {
    stack1 = new Stack(undefined, undefined, { env: { region: 'pluto', account: '1234' } });
    stack2 = new Stack(undefined, undefined, { env: { region: 'mars', account: '5678' } });
    stack3 = new Stack(undefined, undefined, { env: { region: 'pluto', account: '0000' } });
    stack4 = new Stack(undefined, undefined);
  });

  describe('in graphs', () => {
    test('metric attached to stack1 will not render region and account in stack1', () => {
      // GIVEN
      const graph = new GraphWidget({
        left: [
          a.attachTo(stack1),
        ],
      });

      // THEN
      graphMetricsAre(stack1, graph, [
        ['Test', 'ACount'],
      ]);
    });

    test('metric attached to stack1 will render region and account in stack2', () => {
      // GIVEN
      const graph = new GraphWidget({
        left: [
          a.attachTo(stack1),
        ],
      });

      // THEN
      graphMetricsAre(stack2, graph, [
        ['Test', 'ACount', { region: 'pluto', accountId: '1234' }],
      ]);
    });

    test('metric with explicit account and region will render in environment agnostic stack', () => {
      // GIVEN
      const graph = new GraphWidget({
        left: [
          a.with({ account: '1234', region: 'us-north-5' }),
        ],
      });

      // THEN
      graphMetricsAre(new Stack(), graph, [
        ['Test', 'ACount', { accountId: '1234', region: 'us-north-5' }],
      ]);
    });

    test('metric with explicit account and region that match stack will render as-is', () => {
      // GIVEN
      const graph = new GraphWidget({
        left: [
          a.with({ account: '1234', region: 'us-north-5' }),
        ],
      });

      // THEN
      graphMetricsAre(new Stack(undefined, undefined, { env: { region: 'us-north-5', account: '1234' } }), graph, [
        ['Test', 'ACount', { accountId: '1234', region: 'us-north-5' }],
      ]);
    });

    test('metric attached to agnostic stack will not render in agnostic stack', () => {
      // GIVEN
      const graph = new GraphWidget({
        left: [
          a.attachTo(new Stack()),
        ],
      });

      // THEN
      graphMetricsAre(new Stack(), graph, [
        ['Test', 'ACount'],
      ]);
    });

    test('math expressions with explicit account and region will render in environment agnostic stack', () => {
      // GIVEN
      const expression = 'SEARCH(\'MetricName="ACount"\', \'Sum\', 300)';

      const b = new MathExpression({
        expression,
        usingMetrics: {},
        label: 'Test label',
        searchAccount: '5678',
        searchRegion: 'mars',
      });

      const graph = new GraphWidget({
        left: [
          b,
        ],
      });

      // THEN
      graphMetricsAre(new Stack(), graph, [
        [{
          expression,
          accountId: '5678',
          region: 'mars',
          label: 'Test label',
        }],
      ]);
    });
  });

  describe('in alarms', () => {
    test('metric attached to stack1 will not render region and account in stack1', () => {
      // GIVEN
      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: a.attachTo(stack1),
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        MetricName: 'ACount',
        Namespace: 'Test',
        Period: 300,
      });
    });

    test('metric attached to stack1 will throw in stack2', () => {
      // Cross-region metrics are supported in Dashboards but not in Alarms

      // GIVEN
      expect(() => {
        new Alarm(stack2, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric: a.attachTo(stack1),
        });
      }).toThrow(/Cannot create an Alarm in region 'mars' based on metric 'ACount' in 'pluto'/);
    });

    test('metric attached to stack3 will render in stack1', () => {
      // Cross-account metrics are supported in Alarms

      // GIVEN
      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: a.attachTo(stack3),
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [
          {
            AccountId: '0000',
            Id: 'm1',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 300,
              Stat: 'Average',
            },
            ReturnData: true,
          },
        ],
      });
    });

    test('metric can render in a different account', () => {
      // GIVEN
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        account: '0000',
      });

      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: b,
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [
          {
            AccountId: '0000',
            Id: 'm1',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 300,
              Stat: 'Average',
            },
            ReturnData: true,
          },
        ],
      });
    });

    test('metric from same account as stack will not have accountId', () => {
      // GIVEN

      // including label property will force Alarm configuration to "modern" config.
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        label: 'my-label',
      });

      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: b,
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [
          {
            AccountId: Match.absent(),
            Id: 'm1',
            Label: 'my-label',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 300,
              Stat: 'Average',
            },
            ReturnData: true,
          },
        ],
      });
    });

    test('math expression can render in a different account', () => {
      // GIVEN
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        account: '5678',
      });

      const c = new MathExpression({
        expression: 'a + b',
        usingMetrics: { a: a.attachTo(stack3), b },
        period: Duration.minutes(1),
      });

      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: c,
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [
          {
            Expression: 'a + b',
            Id: 'expr_1',
          },
          {
            AccountId: '0000',
            Id: 'a',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 60,
              Stat: 'Average',
            },
            ReturnData: false,
          },
          {
            AccountId: '5678',
            Id: 'b',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 60,
              Stat: 'Average',
            },
            ReturnData: false,
          },
        ],
      });
    });

    test('math expression from same account as stack will not have accountId', () => {
      // GIVEN
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        account: '1234',
      });

      const c = new MathExpression({
        expression: 'a + b',
        usingMetrics: { a: a.attachTo(stack1), b },
        period: Duration.minutes(1),
      });

      new Alarm(stack1, 'Alarm', {
        threshold: 1,
        evaluationPeriods: 1,
        metric: c,
      });

      // THEN
      Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
        Metrics: [
          {
            Expression: 'a + b',
            Id: 'expr_1',
          },
          {
            AccountId: Match.absent(),
            Id: 'a',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 60,
              Stat: 'Average',
            },
            ReturnData: false,
          },
          {
            AccountId: Match.absent(),
            Id: 'b',
            MetricStat: {
              Metric: {
                MetricName: 'ACount',
                Namespace: 'Test',
              },
              Period: 60,
              Stat: 'Average',
            },
            ReturnData: false,
          },
        ],
      });
    });

    test('math expression with different searchAccount will throw', () => {
      // GIVEN
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        account: '1234',
      });

      const c = new MathExpression({
        expression: 'a + b',
        usingMetrics: { a: a.attachTo(stack3), b },
        period: Duration.minutes(1),
        searchAccount: '5678',
      });

      // THEN
      expect(() => {
        new Alarm(stack1, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric: c,
        });
      }).toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
    });

    test('math expression with different searchRegion will throw', () => {
      // GIVEN
      const b = new Metric({
        namespace: 'Test',
        metricName: 'ACount',
        account: '1234',
      });

      const c = new MathExpression({
        expression: 'a + b',
        usingMetrics: { a: a.attachTo(stack3), b },
        period: Duration.minutes(1),
        searchRegion: 'mars',
      });

      // THEN
      expect(() => {
        new Alarm(stack1, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric: c,
        });
      }).toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
    });

    describe('Metrics Insights query with searchAccount and searchRegion', () => {
      const query = "SELECT SUM(ThrottledRequests) FROM SCHEMA(\"AWS/DynamoDB\", Operation, TableName) WHERE TableName = 'my-table'";

      function alarmOn(stack: Stack, expr: MathExpression) {
        return new Alarm(stack, 'Alarm', { threshold: 1, evaluationPeriods: 1, metric: expr });
      }

      const NOT_CHECKED = Match.stringLikeRegexp('CDK cannot check at synth that search');

      test('synthesizes when both are the account and region of the alarm', () => {
        // WHEN
        alarmOn(stack1, new MathExpression({ expression: query, searchAccount: '1234', searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Metrics: [{ Expression: query, Id: 'expr_1', Period: 300, ReturnData: true }],
        });
        expect(Annotations.fromStack(stack1).findWarning('*', NOT_CHECKED)).toHaveLength(0);
      });

      test('synthesizes when only searchRegion is set and is the region of the alarm', () => {
        // WHEN
        alarmOn(stack1, new MathExpression({ expression: query, searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(stack1).resourceCountIs('AWS::CloudWatch::Alarm', 1);
      });

      test('synthesizes when searchRegion is the region of an alarm stack with no account', () => {
        // GIVEN
        const regionOnly = new Stack(undefined, undefined, { env: { region: 'pluto' } });

        // WHEN
        alarmOn(regionOnly, new MathExpression({ expression: query, searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(regionOnly).resourceCountIs('AWS::CloudWatch::Alarm', 1);
        expect(Annotations.fromStack(regionOnly).findWarning('*', NOT_CHECKED)).toHaveLength(0);
      });

      test('synthesizes for a lowercase select query that holds a token', () => {
        // GIVEN
        const expression = `select SUM(ThrottledRequests) FROM SCHEMA("AWS/DynamoDB", Operation, TableName) WHERE TableName = '${Aws.STACK_NAME}'`;

        // WHEN
        alarmOn(stack1, new MathExpression({ expression, searchAccount: '1234', searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(stack1).resourceCountIs('AWS::CloudWatch::Alarm', 1);
      });

      test.each([
        ['a different searchAccount', { searchAccount: '5678', searchRegion: 'pluto' }],
        ['a different searchRegion', { searchAccount: '1234', searchRegion: 'mars' }],
        ['a token searchRegion', { searchRegion: Aws.REGION }],
        ['a token searchAccount', { searchAccount: Aws.ACCOUNT_ID }],
      ])('throws for %s', (_name, searchProps) => {
        expect(() => alarmOn(stack1, new MathExpression({ expression: query, ...searchProps })))
          .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
      });

      test('the error has the search values and the account and region of the alarm', () => {
        expect(() => alarmOn(stack1, new MathExpression({ expression: query, searchRegion: 'mars' })))
          .toThrow('Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion, except a ' +
            'Metrics Insights query whose searchAccount and searchRegion are the account and region of the alarm; got ' +
            'searchAccount undefined and searchRegion "mars" for an alarm in account "1234" and region "pluto"');
      });

      test('synthesizes with a warning when the account and region of the alarm stack are tokens', () => {
        // WHEN
        alarmOn(stack4, new MathExpression({ expression: query, searchAccount: '1234', searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(stack4).resourceCountIs('AWS::CloudWatch::Alarm', 1);
        Annotations.fromStack(stack4).hasWarning('/Default/Alarm',
          'CDK cannot check at synth that searchAccount "1234" and searchRegion "pluto" are the account and region of the ' +
          'alarm. The account and region of the alarm stack are tokens. These values do not change which metrics the alarm ' +
          'reads, because the alarm template has no field for them. [ack: aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked]');
      });

      test('synthesizes with a warning for only a searchRegion when the region of the alarm stack is a token', () => {
        // WHEN
        alarmOn(stack4, new MathExpression({ expression: query, searchRegion: 'eu-west-1' }));

        // THEN
        Annotations.fromStack(stack4).hasWarning('/Default/Alarm',
          'CDK cannot check at synth that searchRegion "eu-west-1" is the region of the alarm. The region of the alarm ' +
          'stack is a token. This value does not change which metrics the alarm reads, because the alarm template has no ' +
          'field for it. [ack: aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked]');
      });

      test('synthesizes with no warning when searchRegion is the token of the region of an environment-agnostic alarm stack', () => {
        // WHEN
        alarmOn(stack4, new MathExpression({ expression: query, searchRegion: stack4.region }));

        // THEN
        Template.fromStack(stack4).resourceCountIs('AWS::CloudWatch::Alarm', 1);
        expect(Annotations.fromStack(stack4).findWarning('*', NOT_CHECKED)).toHaveLength(0);
      });

      test('synthesizes with a warning when searchAccount is set and the account of the alarm stack is a token', () => {
        // GIVEN
        const regionOnly = new Stack(undefined, undefined, { env: { region: 'pluto' } });

        // WHEN
        alarmOn(regionOnly, new MathExpression({ expression: query, searchAccount: '1234', searchRegion: 'pluto' }));

        // THEN
        Template.fromStack(regionOnly).resourceCountIs('AWS::CloudWatch::Alarm', 1);
        Annotations.fromStack(regionOnly).hasWarning('/Default/Alarm',
          'CDK cannot check at synth that searchAccount "1234" is the account of the alarm. The account of the alarm ' +
          'stack is a token. This value does not change which metrics the alarm reads, because the alarm template has no ' +
          'field for it. [ack: aws-cdk-lib/aws-cloudwatch:searchEnvironmentNotChecked]');
      });

      test('throws for a different searchRegion when only the account of the alarm stack is a token', () => {
        // GIVEN
        const regionOnly = new Stack(undefined, undefined, { env: { region: 'pluto' } });

        // THEN
        expect(() => alarmOn(regionOnly, new MathExpression({ expression: query, searchAccount: '1234', searchRegion: 'mars' })))
          .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
      });

      test.each([
        ['a SEARCH expression', "SEARCH('{AWS/DynamoDB,TableName} MetricName=\"ThrottledRequests\"', 'Sum', 300)"],
        ['a SEARCH expression with SELECT later in its text', "SEARCH('{AWS/DynamoDB,TableName} SELECT', 'Sum', 300)"],
        ['an expression that starts with a longer word', "SELECTED('ThrottledRequests')"],
      ])('throws for %s with the account and region of the alarm', (_name, expression) => {
        expect(() => alarmOn(stack1, new MathExpression({ expression, searchAccount: '1234', searchRegion: 'pluto' })))
          .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
      });

      test('throws for a metric math expression with the account and region of the alarm', () => {
        // GIVEN
        const b = new Metric({ namespace: 'Test', metricName: 'BCount' });

        // THEN
        expect(() => alarmOn(stack1, new MathExpression({
          expression: 'a + b',
          usingMetrics: { a: a.attachTo(stack1), b: b.attachTo(stack1) },
          searchAccount: '1234',
          searchRegion: 'pluto',
        }))).toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
      });

      test('throws for an expression that is a token as a whole', () => {
        expect(() => alarmOn(stack1, new MathExpression({ expression: Aws.STACK_NAME, searchAccount: '1234', searchRegion: 'pluto' })))
          .toThrow(/Cannot create an Alarm based on a MathExpression which specifies a searchAccount or searchRegion/);
      });
    });

    describe('accountId requirements', () => {
      test('metric account is not defined', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
        });

        new Alarm(stack4, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric,
        });

        // Alarm will be defined as legacy alarm.
        Template.fromStack(stack4).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Threshold: 1,
          EvaluationPeriods: 1,
          MetricName: 'ACount',
          Namespace: 'Test',
        });
      });

      test('metric account is defined and stack account is token', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
          account: '123456789',
        });

        new Alarm(stack4, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric,
        });

        // Alarm will be defined as modern alarm.
        Template.fromStack(stack4).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Metrics: Match.anyValue(),
        });
      });

      test('metric account is attached to stack account', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
        });

        new Alarm(stack4, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric: metric.attachTo(stack4),
        });

        // Alarm will be defined as legacy alarm.
        Template.fromStack(stack4).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Threshold: 1,
          EvaluationPeriods: 1,
          MetricName: 'ACount',
          Namespace: 'Test',
        });
      });

      test('metric account === stack account, both are the AccountID token', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
          account: Aws.ACCOUNT_ID,
        });

        new Alarm(stack4, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric,
        });

        // Alarm will be defined as legacy alarm
        Template.fromStack(stack4).hasResourceProperties('AWS::CloudWatch::Alarm', {
          MetricName: 'ACount',
        });
      });

      test('metric account and stack account are different tokens', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
          account: Token.asString('asdf'),
        });

        new Alarm(stack4, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric,
        });

        // Alarm will be defined as modern alarm, since there is no way of knowing that the two tokens are equal.
        Template.fromStack(stack4).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Metrics: Match.anyValue(),
        });
      });

      test('metric account !== stack account', () => {
        const metric = new Metric({
          namespace: 'Test',
          metricName: 'ACount',
          account: '123456789',
        });

        new Alarm(stack1, 'Alarm', {
          threshold: 1,
          evaluationPeriods: 1,
          metric,
        });

        // Alarm will be defined as modern alarm.
        Template.fromStack(stack1).hasResourceProperties('AWS::CloudWatch::Alarm', {
          Metrics: Match.anyValue(),
        });
      });
    });
  });
});

function graphMetricsAre(stack: Stack, w: IWidget, metrics: any[]) {
  expect(stack.resolve(w.toJson())).toEqual([{
    type: 'metric',
    width: 6,
    height: 6,
    properties:
    {
      view: 'timeSeries',
      region: { Ref: 'AWS::Region' },
      metrics,
      yAxis: {},
    },
  }]);
}
