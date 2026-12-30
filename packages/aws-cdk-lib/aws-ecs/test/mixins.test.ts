import { Construct } from 'constructs';
import { Match, Template } from '../../assertions';
import { RetentionDays } from '../../aws-logs';
import { ArnFormat, Stack, App, Mixins } from '../../core';
import * as ecs from '../lib';
import { ClusterEventCapture, ClusterSettings } from '../lib/mixins';

class TestConstruct extends Construct {
  constructor(scope: Construct, id: string) {
    super(scope, id);
  }
}

describe('ECS Mixins', () => {
  let app: App;
  let stack: Stack;

  beforeEach(() => {
    app = new App();
    stack = new Stack(app, 'TestStack');
  });

  describe('ClusterSettings', () => {
    test('applies setting to ECS cluster', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster');
      const mixin = new ClusterSettings([{ name: 'containerInsights', value: 'enabled' }]);

      expect(mixin.supports(cluster)).toBe(true);
      mixin.applyTo(cluster);

      expect(cluster.clusterSettings).toEqual([
        { name: 'containerInsights', value: 'enabled' },
      ]);
    });

    test('updates existing setting with same name', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster', {
        clusterSettings: [
          { name: 'containerInsights', value: 'disabled' },
        ],
      });
      const mixin = new ClusterSettings([{ name: 'containerInsights', value: 'enhanced' }]);

      mixin.applyTo(cluster);

      expect(cluster.clusterSettings).toEqual([
        { name: 'containerInsights', value: 'enhanced' },
      ]);
    });

    test('adds setting when different name exists', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster', {
        clusterSettings: [
          { name: 'otherSetting', value: 'someValue' },
        ],
      });
      const mixin = new ClusterSettings([{ name: 'containerInsights', value: 'enhanced' }]);

      mixin.applyTo(cluster);

      expect(cluster.clusterSettings).toEqual([
        { name: 'otherSetting', value: 'someValue' },
        { name: 'containerInsights', value: 'enhanced' },
      ]);
    });

    test('wraps non-array clusterSettings and preserves existing value', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster');
      (cluster as any).clusterSettings = { Ref: 'ExistingSettings' };
      const mixin = new ClusterSettings([{ name: 'containerInsights', value: 'enhanced' }]);

      mixin.applyTo(cluster);

      expect(cluster.clusterSettings).toEqual([
        { Ref: 'ExistingSettings' },
        { name: 'containerInsights', value: 'enhanced' },
      ]);
    });

    test('does not support non-ECS cluster constructs', () => {
      const construct = new TestConstruct(stack, 'test');
      const mixin = new ClusterSettings([{ name: 'containerInsights', value: 'enabled' }]);

      expect(mixin.supports(construct)).toBe(false);
    });
  });

  describe('ClusterEventCapture', () => {
    test('supports CfnCluster only', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster');
      const construct = new TestConstruct(stack, 'test');
      const mixin = new ClusterEventCapture();

      expect(mixin.supports(cluster)).toBe(true);
      expect(mixin.supports(construct)).toBe(false);
    });

    test('creates a log group and a rule for a CfnCluster', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster', { clusterName: 'my-cluster' });
      cluster.with(new ClusterEventCapture());

      const logGroupName = '/aws/events/ecs/containerinsights/my-cluster/performance';
      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::Logs::LogGroup', 1);
      template.resourceCountIs('AWS::Events::Rule', 1);
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: logGroupName,
      });
      template.hasResourceProperties('AWS::Events::Rule', {
        EventPattern: Match.objectLike({
          source: ['aws.ecs'],
          region: [stack.resolve(stack.region)],
          $or: [
            { detail: { clusterArn: [stack.resolve(cluster.attrArn)] } },
            {
              resources: [{
                prefix: stack.resolve(stack.formatArn({
                  service: 'ecs',
                  resource: 'service',
                  resourceName: 'my-cluster/',
                  arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
                })),
              }],
            },
          ],
        }),
        Targets: [{
          Id: 'EventCaptureLogGroup',
          Arn: stack.resolve(stack.formatArn({
            service: 'logs',
            resource: 'log-group',
            resourceName: logGroupName,
            arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          })),
        }],
      });

      const rules = template.findResources('AWS::Events::Rule');
      const targets = Object.values(rules)[0].Properties.Targets;
      expect(JSON.stringify(targets)).not.toContain(':*');
    });

    test('creates the resources when applied to an L2 cluster afterwards', () => {
      const cluster = new ecs.Cluster(stack, 'L2', { clusterName: 'l2' });
      cluster.with(new ClusterEventCapture());

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::Logs::LogGroup', 1);
      template.resourceCountIs('AWS::Events::Rule', 1);
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/aws/events/ecs/containerinsights/l2/performance',
      });
    });

    test('creates separate resources for every cluster when applied to a stack', () => {
      new ecs.CfnCluster(stack, 'Cluster1', { clusterName: 'cluster-1' });
      new ecs.CfnCluster(stack, 'Cluster2', { clusterName: 'cluster-2' });

      stack.with(new ClusterEventCapture());

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::Logs::LogGroup', 2);
      template.resourceCountIs('AWS::Events::Rule', 2);
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/aws/events/ecs/containerinsights/cluster-1/performance',
      });
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/aws/events/ecs/containerinsights/cluster-2/performance',
      });
    });

    test('shares one provider between clusters when the rule name is computed during deployment', () => {
      new ecs.CfnCluster(stack, 'Cluster1');
      new ecs.CfnCluster(stack, 'Cluster2');

      stack.with(new ClusterEventCapture({ ensureConsoleEventHistory: true }));

      const template = Template.fromStack(stack);
      template.resourceCountIs('Custom::EcsEventCaptureRuleName', 2);
      template.resourceCountIs('AWS::Lambda::Function', 1);
      template.resourceCountIs('AWS::Events::Rule', 2);
    });

    test('shares one provider between the eventCapture prop and the mixin', () => {
      new ecs.Cluster(stack, 'L2', { eventCapture: { ensureConsoleEventHistory: true } });
      new ecs.CfnCluster(stack, 'L1').with(new ClusterEventCapture({ ensureConsoleEventHistory: true }));

      const template = Template.fromStack(stack);
      template.resourceCountIs('Custom::EcsEventCaptureRuleName', 2);

      const providerHandlers = Object.keys(template.findResources('AWS::Lambda::Function'))
        .filter((id) => id.startsWith('CustomEcsEventCaptureRuleNameCustomResourceProviderHandler'));
      expect(providerHandlers).toHaveLength(1);

      const serviceTokens = Object.values(template.findResources('Custom::EcsEventCaptureRuleName'))
        .map((resource) => resource.Properties.ServiceToken);
      expect(serviceTokens).toHaveLength(2);
      expect(serviceTokens[0]).toEqual(serviceTokens[1]);
      expect(serviceTokens[0]).toEqual({ 'Fn::GetAtt': [providerHandlers[0], 'Arn'] });
    });

    test('uses the cluster Ref when the cluster name is set after the mixin is applied', () => {
      const envStack = new Stack(app, 'EnvStack', { env: { account: '123456789012', region: 'eu-west-1' } });
      const cluster = new ecs.CfnCluster(envStack, 'Cluster');
      cluster.with(new ClusterEventCapture({ ensureConsoleEventHistory: true }));
      cluster.clusterName = 'late-name';

      const template = Template.fromStack(envStack);
      const clusterId = envStack.getLogicalId(cluster);
      template.hasResourceProperties('AWS::ECS::Cluster', {
        ClusterName: 'late-name',
      });
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: {
          'Fn::Join': ['', ['/aws/events/ecs/containerinsights/', { Ref: clusterId }, '/performance']],
        },
      });
      // The rule name is computed during deployment from the real cluster ARN
      template.resourceCountIs('Custom::EcsEventCaptureRuleName', 1);
      template.hasResourceProperties('Custom::EcsEventCaptureRuleName', {
        ClusterArn: { 'Fn::GetAtt': [clusterId, 'Arn'] },
      });
    });

    test('has no effect when applied twice with the same options', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster', { clusterName: 'my-cluster' });

      cluster.with(new ClusterEventCapture({ retention: RetentionDays.ONE_DAY }));
      cluster.with(new ClusterEventCapture({ retention: RetentionDays.ONE_DAY }));

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::Logs::LogGroup', 1);
      template.resourceCountIs('AWS::Events::Rule', 1);
    });

    test('fails when applied twice with different options', () => {
      const cluster = new ecs.CfnCluster(stack, 'Cluster', { clusterName: 'my-cluster' });
      cluster.with(new ClusterEventCapture());

      expect(() => cluster.with(new ClusterEventCapture({ retention: RetentionDays.ONE_MONTH })))
        .toThrow(/event capture is already enabled for this cluster with different options: retention/);
    });

    test('fails on an imported cluster when an application is required', () => {
      const imported = ecs.Cluster.fromClusterArn(stack, 'Imported', 'arn:aws:ecs:us-east-1:123456789012:cluster/imported');

      expect(() => Mixins.of(imported).requireAny().apply(new ClusterEventCapture()))
        .toThrow(/At least one mixin application was required/);
    });

    test('has no effect on an imported cluster when no application is required', () => {
      const imported = ecs.Cluster.fromClusterArn(stack, 'Imported', 'arn:aws:ecs:us-east-1:123456789012:cluster/imported');

      imported.with(new ClusterEventCapture());
      Mixins.of(imported).apply(new ClusterEventCapture());

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::Logs::LogGroup', 0);
      template.resourceCountIs('AWS::Events::Rule', 0);
    });
  });
});
