import type { IConstruct } from 'constructs';
import { Construct } from 'constructs';
import * as cxschema from '../../cloud-assembly-schema';
import * as cxapi from '../../cx-api';
import type { IAspect } from '../lib';
import { App, CfnResource, Stack, Stage, Aspects, NestedStack } from '../lib';

describe('stage', () => {
  test('Stack inherits unspecified part of the env from Stage', () => {
    // GIVEN
    const app = new App();
    const stage = new Stage(app, 'Stage', {
      env: { account: 'account', region: 'region' },
    });

    // WHEN
    const stack1 = new Stack(stage, 'Stack1', { env: { region: 'elsewhere' } });
    const stack2 = new Stack(stage, 'Stack2', { env: { account: 'tnuocca' } });

    // THEN
    expect(acctRegion(stack1)).toEqual(['account', 'elsewhere']);
    expect(acctRegion(stack2)).toEqual(['tnuocca', 'region']);
  });

  test('envs are inherited deeply', () => {
    // GIVEN
    const app = new App();
    const outer = new Stage(app, 'Stage', {
      env: { account: 'account', region: 'region' },
    });

    // WHEN
    const innerAcct = new Stage(outer, 'Acct', { env: { account: 'tnuocca' } });
    const innerRegion = new Stage(outer, 'Rgn', { env: { region: 'elsewhere' } });
    const innerNeither = new Stage(outer, 'Neither');

    // THEN
    expect(acctRegion(new Stack(innerAcct, 'Stack'))).toEqual(['tnuocca', 'region']);
    expect(acctRegion(new Stack(innerRegion, 'Stack'))).toEqual(['account', 'elsewhere']);
    expect(acctRegion(new Stack(innerNeither, 'Stack'))).toEqual(['account', 'region']);
  });

  test('The Stage Assembly is in the app Assembly\'s manifest', () => {
    // WHEN
    const app = new App();
    const stage = new Stage(app, 'Stage');
    new BogusStack(stage, 'Stack2');

    // THEN -- app manifest contains a nested cloud assembly
    const appAsm = app.synth();

    const artifact = appAsm.artifacts.find(x => x instanceof cxapi.NestedCloudAssemblyArtifact);
    expect(artifact).toBeDefined();
  });

  test('Stacks in Stage are in a different cxasm than Stacks in App', () => {
    // WHEN
    const app = new App();
    const stack1 = new BogusStack(app, 'Stack1');
    const stage = new Stage(app, 'Stage');
    const stack2 = new BogusStack(stage, 'Stack2');

    // THEN
    const stageAsm = stage.synth();
    expect(stageAsm.stacks.map(s => s.stackName)).toEqual([stack2.stackName]);

    const appAsm = app.synth();
    expect(appAsm.stacks.map(s => s.stackName)).toEqual([stack1.stackName]);
  });

  test('Can nest Stages inside other Stages', () => {
    // WHEN
    const app = new App();
    const outer = new Stage(app, 'Outer');
    const inner = new Stage(outer, 'Inner');
    const stack = new BogusStack(inner, 'Stack');

    // WHEN
    const appAsm = app.synth();
    const outerAsm = appAsm.getNestedAssembly(outer.artifactId);
    const innerAsm = outerAsm.getNestedAssembly(inner.artifactId);

    expect(innerAsm.tryGetArtifact(stack.artifactId)).toBeDefined();
  });

  test('Default stack name in Stage objects incorporates the Stage name and no hash', () => {
    // WHEN
    const app = new App();
    const stage = new Stage(app, 'MyStage');
    const stack = new BogusStack(stage, 'MyStack');

    // THEN
    expect(stage.stageName).toEqual('MyStage');
    expect(stack.stackName).toEqual('MyStage-MyStack');
  });

  test('can override the stage name', () => {
    // WHEN
    const app = new App();
    const stage = new Stage(app, 'NotMyStageName', { stageName: 'MyStage' });
    const stack = new BogusStack(stage, 'MyStack');

    // THEN
    expect(stage.stageName).toEqual('MyStage');
    expect(stack.stackName).toEqual('MyStage-MyStack');
  });

  test('FF include prefix: Prefix and stack names not exceeding 128 characters are not shortened', () => {
    // WHEN
    const app = new App({
      context: {
        '@aws-cdk/core:includePrefixInUniqueNameGeneration': true,
      },
    });
    const stage = new Stage(app, 'ShortPrefix');
    const stack = new BogusStack(stage, 'Short-Stack-Name');

    // THEN
    expect(stack.stackName.length).toEqual(28);
    expect(stack.stackName).toEqual('ShortPrefix-Short-Stack-Name');
  });

  test('FF include prefix: Stacks with more than one component and a prefix hashed even if short enough', () => {
    // WHEN
    const app = new App({
      context: {
        '@aws-cdk/core:includePrefixInUniqueNameGeneration': true,
      },
    });
    const stage = new Stage(app, 'ThePrefix');
    const rootStack = new Stack(stage, 'Prod');
    const stack = new Stack(rootStack, 'MyStack');

    // THEN
    expect(stack.stackName.length).toEqual(29);
    expect(stack.stackName).toEqual('ThePrefix-ProdMyStackFEA60919');
  });

  test('FF include prefix: Stacks with more than one component and a prefix shortened if too big', () => {
    // WHEN
    const app = new App({
      context: {
        '@aws-cdk/core:includePrefixInUniqueNameGeneration': true,
      },
    });
    const stage = new Stage(app, 'ThePrefixIsLongEnoughToExceedTheMaxLenght');
    const construct = new Construct(stage, 'ReallyReallyLoooooooongConstructName');
    const stack = new BogusStack(construct, 'ThisStageNameIsVeryLongButWillOnlyBeTooLongWhenCombinedWithTheStackName');

    // THEN
    expect(stack.stackName.length).toEqual(128);
    expect(stack.stackName).toEqual('ThePrefixIsLongEnoughToExceedTheMaxLenght-ReallyReallyLooooomeIsVeryLongButWillOnlyBeTooLongWhenCombinedWithTheStackName1E474FCA');
  });

  test('generated stack names will not exceed 128 characters when using prefixes', () => {
    // WHEN
    const app = new App({
      context: {
        '@aws-cdk/core:includePrefixInUniqueNameGeneration': true,
      },
    });
    const stage = new Stage(app, 'ThisStageNameIsVeryLongButWillOnlyBeTooLongWhenCombinedWithTheStackName');
    const stack = new BogusStack(stage, 'ThisStackNameIsVeryLongButItWillOnlyBeTooLongWhenCombinedWithTheLongPrefix');

    // THEN
    expect(stack.stackName.length).toEqual(128);
    expect(stack.stackName).toEqual('ThisStageNameIsVeryLongButWillOnlyBeTooLongWhenCombinedWithTsVeryLongButItWillOnlyBeTooLongWhenCombinedWithTheLongPrefix4CA9F65B');
  });

  test('Can not have dependencies to stacks outside the nested asm', () => {
    // GIVEN
    const app = new App();
    const stack1 = new BogusStack(app, 'Stack1');
    const stage = new Stage(app, 'MyStage');
    const stack2 = new BogusStack(stage, 'Stack2');

    // WHEN
    expect(() => {
      stack2.addStackDependency(stack1);
    }).toThrow(/cannot cross stage boundaries/);
  });

  test('When we synth() a stage, aspects inside it must have been applied', () => {
    // GIVEN
    const app = new App();
    const stage = new Stage(app, 'MyStage');
    const stack = new BogusStack(stage, 'Stack');

    // WHEN
    const aspect = new TouchingAspect();
    Aspects.of(stack).add(aspect);

    // THEN
    app.synth();
    expect(aspect.visits.map(c => c.node.path)).toEqual([
      'MyStage/Stack',
      'MyStage/Stack/Resource',
    ]);
  });

  test('Aspects do not apply inside a Stage', () => {
    // GIVEN
    const app = new App();
    const stage = new Stage(app, 'MyStage');
    new BogusStack(stage, 'Stack');

    // WHEN
    const aspect = new TouchingAspect();
    Aspects.of(app).add(aspect);

    // THEN
    app.synth();
    expect(aspect.visits.map(c => c.node.path)).toEqual([
      '',
      'Tree',
    ]);
  });

  test('Automatic dependencies inside a stage are available immediately after synth', () => {
    // GIVEN
    const app = new App({ context: { [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false } });
    const stage = new Stage(app, 'MyStage');
    const stack1 = new Stack(stage, 'Stack1');
    const stack2 = new Stack(stage, 'Stack2');

    // WHEN
    const resource1 = new CfnResource(stack1, 'Resource', {
      type: 'CDK::Test::Resource',
    });
    new CfnResource(stack2, 'Resource', {
      type: 'CDK::Test::Resource',
      properties: {
        OtherThing: resource1.ref,
      },
    });

    const asm = stage.synth();

    // THEN
    expect(
      asm.getStackArtifact(stack2.artifactId).dependencies.map(d => d.id)).toEqual(
      [stack1.artifactId]);
  });

  test('Assemblies can be deeply nested', () => {
    // GIVEN
    const app = new App({ treeMetadata: false });

    const level1 = new Stage(app, 'StageLevel1');
    const level2 = new Stage(level1, 'StageLevel2');
    new Stage(level2, 'StageLevel3');

    // WHEN
    const rootAssembly = app.synth();

    // THEN
    expect(rootAssembly.manifest.artifacts).toMatchObject({
      'assembly-StageLevel1': {
        type: 'cdk:cloud-assembly',
        properties: {
          directoryName: 'assembly-StageLevel1',
          displayName: 'StageLevel1',
        },
      },
    });

    const assemblyLevel1 = rootAssembly.getNestedAssembly('assembly-StageLevel1');
    expect(assemblyLevel1.manifest.artifacts).toMatchObject({
      'assembly-StageLevel1-StageLevel2': {
        type: 'cdk:cloud-assembly',
        properties: {
          directoryName: 'assembly-StageLevel1-StageLevel2',
          displayName: 'StageLevel1/StageLevel2',
        },
      },
    });

    const assemblyLevel2 = assemblyLevel1.getNestedAssembly('assembly-StageLevel1-StageLevel2');
    expect(assemblyLevel2.manifest.artifacts).toMatchObject({
      'assembly-StageLevel1-StageLevel2-StageLevel3': {
        type: 'cdk:cloud-assembly',
        properties: {
          directoryName: 'assembly-StageLevel1-StageLevel2-StageLevel3',
          displayName: 'StageLevel1/StageLevel2/StageLevel3',
        },
      },
    });
  });

  test('stage name validation', () => {
    const app = new App();

    new Stage(app, 'a');
    new Stage(app, 'abcd');
    new Stage(app, 'abcd123');
    new Stage(app, 'abcd123-588dfjjk');
    new Stage(app, 'abcd123-588dfjjk.sss');
    new Stage(app, 'abcd123-588dfjjk.sss_ajsid');

    expect(() => new Stage(app, 'abcd123-588dfjjk.sss_ajsid ')).toThrow(/invalid stage name "abcd123-588dfjjk.sss_ajsid "/);
    expect(() => new Stage(app, 'abcd123-588dfjjk.sss_ajsid/dfo')).toThrow(/invalid stage name "abcd123-588dfjjk.sss_ajsid\/dfo"/);
    expect(() => new Stage(app, '&')).toThrow(/invalid stage name "&"/);
    expect(() => new Stage(app, '45hello')).toThrow(/invalid stage name "45hello"/);
  });

  test('outdir cannot be specified for nested stages', () => {
    // WHEN
    const app = new App();

    // THEN
    expect(() => new Stage(app, 'mystage', { outdir: '/tmp/foo/bar' })).toThrow(/"outdir" cannot be specified for nested stages/);
  });

  test('Stage.isStage indicates that a construct is a stage', () => {
    // WHEN
    const app = new App();
    const stack = new Stack();
    const stage = new Stage(app, 'Stage');

    // THEN
    expect(Stage.isStage(stage)).toEqual(true);
    expect(Stage.isStage(app)).toEqual(true);
    expect(Stage.isStage(stack)).toEqual(false);
  });

  test('Stage.isStage indicates that a construct is a stage based on symbol', () => {
    // WHEN
    const app = new App();
    const stage = new Stage(app, 'Stage');

    const externalStage = {};
    const STAGE_SYMBOL = Symbol.for('@aws-cdk/core.Stage');
    Object.defineProperty(externalStage, STAGE_SYMBOL, { value: true });

    // THEN
    expect(Stage.isStage(stage)).toEqual(true);
    expect(Stage.isStage(app)).toEqual(true);
    expect(Stage.isStage(externalStage)).toEqual(true);
  });
});

test('missing context in Stages is propagated up to root assembly', () => {
  // GIVEN
  const app = new App();
  const stage = new Stage(app, 'Stage', {
    env: { account: 'account', region: 'region' },
  });
  const stack = new Stack(stage, 'Stack');
  new CfnResource(stack, 'Resource', { type: 'Something' });

  // WHEN
  stack.reportMissingContextKey({
    key: 'missing-context-key',
    provider: cxschema.ContextProvider.AVAILABILITY_ZONE_PROVIDER,
    props: {
      account: 'account',
      region: 'region',
    },
  });

  // THEN
  const assembly = app.synth();

  expect(assembly.manifest.missing).toEqual([
    {
      key: 'missing-context-key',
      provider: cxschema.ContextProvider.AVAILABILITY_ZONE_PROVIDER,
      props: {
        account: 'account',
        lookupRoleArn: 'arn:${AWS::Partition}:iam::account:role/cdk-hnb659fds-lookup-role-account-region',
        region: 'region',
      },
    },
  ]);
});

class TouchingAspect implements IAspect {
  public readonly visits = new Array<IConstruct>();
  public visit(node: IConstruct): void {
    this.visits.push(node);
  }
}

class BogusStack extends Stack {
  constructor(scope: Construct, id: string) {
    super(scope, id);

    new CfnResource(this, 'Resource', {
      type: 'CDK::Test::Resource',
    });
  }
}

function acctRegion(s: Stack) {
  return [s.account, s.region];
}

describe('stage synthesis does not redo work across assembly boundaries', () => {
  const env = { account: '123456789012', region: 'us-east-1' };

  /**
   * Count how often each CfnElement is rendered to CloudFormation during synthesis.
   *
   * Reference resolution renders every element to find the Tokens in it. Rendering
   * the elements of a Stage more than once per synthesis pass means the enclosing
   * App is redoing work the Stage already did (and already wrote to disk).
   */
  function countRenders(app: App) {
    const proto = CfnResource.prototype as any;
    const original = proto._toCloudFormation;
    let renders = 0;
    proto._toCloudFormation = function (...args: any[]) {
      renders++;
      return original.apply(this, args);
    };
    try {
      app.synth();
    } finally {
      proto._toCloudFormation = original;
    }
    return renders;
  }

  function appWithResources(scopeOf: (app: App) => Stack[]) {
    const app = new App({ context: { '@aws-cdk/core:validateAgainstDefaultRules': false } });
    for (const stack of scopeOf(app)) {
      new CfnResource(stack, 'Resource', { type: 'AWS::SQS::Queue' });
    }
    return app;
  }

  test('elements inside a Stage are rendered as often as elements outside one', () => {
    // GIVEN -- the same two stacks, once directly in the App and once inside a Stage
    const flat = appWithResources((app) => [
      new Stack(app, 'Stack1', { env }),
      new Stack(app, 'Stack2', { env }),
    ]);
    const staged = appWithResources((app) => {
      const stage = new Stage(app, 'Stage');
      return [new Stack(stage, 'Stack1', { env }), new Stack(stage, 'Stack2', { env })];
    });

    // THEN -- putting the stacks in a Stage must not cost extra renders
    expect(countRenders(staged)).toEqual(countRenders(flat));
  });

  test('a NestedStack inside a Stage still gets its template asset, prepared once', () => {
    // GIVEN
    const app = new App();
    const stage = new Stage(app, 'Stage');
    const parent = new Stack(stage, 'Parent', { env });
    const nested = new NestedStack(parent, 'Nested');
    new CfnResource(nested, 'Resource', { type: 'AWS::SQS::Queue' });

    // WHEN
    const assembly = app.synth();

    // THEN
    const stageAssembly = assembly.getNestedAssembly('assembly-Stage');
    const parentTemplate = stageAssembly.getStackByName('Stage-Parent').template;
    const nestedResource = Object.values(parentTemplate.Resources as any)
      .find((r: any) => r.Type === 'AWS::CloudFormation::Stack');
    expect(nestedResource).toBeDefined();
    expect((nestedResource as any).Properties.TemplateURL).toBeDefined();
  });
});

describe('references and dependencies may not cross a Stage boundary', () => {
  const env = { account: '123456789012', region: 'us-east-1' };
  const expected = /cannot cross stage boundaries/;

  test('fails for a reference from inside a Stage to a Stack in the App', () => {
    const app = new App();
    const producer = new Stack(app, 'Producer', { env });
    const resource = new CfnResource(producer, 'Resource', { type: 'AWS::SQS::Queue' });
    const consumer = new Stack(new Stage(app, 'Stage'), 'Consumer', { env });
    new CfnResource(consumer, 'Resource', {
      type: 'AWS::SQS::Queue',
      properties: { QueueName: resource.getAtt('QueueName').toString() },
    });

    expect(() => app.synth()).toThrow(expected);
  });

  test('fails for a reference from a Stack in the App to inside a Stage', () => {
    const app = new App();
    const producer = new Stack(new Stage(app, 'Stage'), 'Producer', { env });
    const resource = new CfnResource(producer, 'Resource', { type: 'AWS::SQS::Queue' });
    const consumer = new Stack(app, 'Consumer', { env });
    new CfnResource(consumer, 'Resource', {
      type: 'AWS::SQS::Queue',
      properties: { QueueName: resource.getAtt('QueueName').toString() },
    });

    expect(() => app.synth()).toThrow(expected);
  });

  test('fails for a reference between two different Stages', () => {
    const app = new App();
    const producer = new Stack(new Stage(app, 'Stage1'), 'Producer', { env });
    const resource = new CfnResource(producer, 'Resource', { type: 'AWS::SQS::Queue' });
    const consumer = new Stack(new Stage(app, 'Stage2'), 'Consumer', { env });
    new CfnResource(consumer, 'Resource', {
      type: 'AWS::SQS::Queue',
      properties: { QueueName: resource.getAtt('QueueName').toString() },
    });

    expect(() => app.synth()).toThrow(expected);
  });

  test('fails for an explicit dependency out of a Stage', () => {
    const app = new App();
    const producer = new Stack(app, 'Producer', { env });
    const consumer = new Stack(new Stage(app, 'Stage'), 'Consumer', { env });

    // This one is caught eagerly, rather than during synthesis
    expect(() => consumer.addDependency(producer)).toThrow(expected);
  });

  test('a cross-account reference between two different Stages resolves without a dependency', () => {
    const app = new App();
    const producer = new Stack(new Stage(app, 'Stage1', { env: { account: '111111111111', region: 'us-east-1' } }), 'Producer');
    const resource = new CfnResource(producer, 'Resource', { type: 'AWS::SQS::Queue' });
    const consumer = new Stack(new Stage(app, 'Stage2', { env: { account: '222222222222', region: 'us-east-1' } }), 'Consumer');
    new CfnResource(consumer, 'Resource', {
      type: 'AWS::SQS::Queue',
      properties: { QueueName: resource.getAtt('QueueName').toString() },
    });

    const assembly = app.synth();

    const consumerTemplate = assembly.getNestedAssembly('assembly-Stage2').getStackByName('Stage2-Consumer').template;
    expect(consumerTemplate.Resources.Resource.Properties.QueueName).toHaveProperty('Fn::GetStackOutput');
    expect(consumer.dependencies).toEqual([]);
  });

  test('a cross-stack reference within one Stage still resolves', () => {
    const app = new App();
    const stage = new Stage(app, 'Stage');
    const producer = new Stack(stage, 'Producer', { env });
    const resource = new CfnResource(producer, 'Resource', { type: 'AWS::SQS::Queue' });
    const consumer = new Stack(stage, 'Consumer', { env });
    new CfnResource(consumer, 'Resource', {
      type: 'AWS::SQS::Queue',
      properties: { QueueName: resource.getAtt('QueueName').toString() },
    });

    const assembly = app.synth();

    // The producer exports and the consumer imports it
    const stageAssembly = assembly.getNestedAssembly('assembly-Stage');
    const producerTemplate = stageAssembly.getStackByName('Stage-Producer').template;
    const consumerTemplate = stageAssembly.getStackByName('Stage-Consumer').template;
    expect(Object.keys(producerTemplate.Outputs ?? {})).toHaveLength(1);
    expect(JSON.stringify(consumerTemplate.Resources.Resource.Properties)).toContain('Fn::ImportValue');
  });
});
