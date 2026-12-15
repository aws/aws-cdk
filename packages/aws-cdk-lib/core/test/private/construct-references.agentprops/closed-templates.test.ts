/**
 * Property (closed-templates), see ../construct-references.agentprops.md
 *
 * Every scenario is synthesized, and then every template is scanned for
 * references that do not resolve. Only the blocks where CloudFormation evaluates
 * expressions are scanned: the `Properties` and `Metadata` of resources, the
 * `Outputs` and the `Conditions`. (The template-level `Metadata` is not one.)
 *
 * - `Ref`, `Fn::GetAtt`, `DependsOn`: must name something in the same template
 *   (or a pseudo parameter);
 * - `Fn::ImportValue`: must name an export declared by exactly one Output in the app;
 * - `Fn::GetStackOutput`: must name an Output that exists in the stack it points at;
 * - parameters of a nested stack: must be supplied by its `AWS::CloudFormation::Stack` resource;
 * - `Outputs.X` attributes read from a nested stack resource: must be Outputs of that nested stack.
 *
 * Scenarios do not pre-render values with `stack.resolve()` and do not hand-write
 * invalid intrinsics. (The self-tests of the checker do the latter, on purpose.)
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Construct } from 'constructs';
import * as s3 from '../../../../aws-s3';
import { ProductStack } from '../../../../aws-servicecatalog';
import { CfnInclude } from '../../../../cloudformation-include';
import * as cxapi from '../../../../cx-api';
import {
  App, CfnCondition, CfnOutput, CfnParameter, CfnResource, Fn, Lazy, NestedStack, ReferenceStrength, ResolutionTypeHint,
  ScopedAws, Stack, Stage, Tags, Token, Validations,
} from '../../../lib';

const { STRONG, WEAK, BOTH } = ReferenceStrength;

const ENV_A = { account: '111111111111', region: 'us-east-1' };
const ENV_OTHER_REGION = { account: '111111111111', region: 'eu-west-1' };
const ENV_OTHER_ACCOUNT = { account: '222222222222', region: 'us-east-1' };

const PSEUDO_PARAMETERS = [
  'AWS::AccountId', 'AWS::NotificationARNs', 'AWS::NoValue', 'AWS::Partition', 'AWS::Region', 'AWS::StackId', 'AWS::StackName', 'AWS::URLSuffix',
];

function resource(scope: Construct, id: string, properties?: Record<string, any>) {
  return new CfnResource(scope, id, { type: 'Test::Resource', properties });
}

function listAttr(r: CfnResource) {
  return Token.asList(r.getAtt('List', ResolutionTypeHint.STRING_LIST));
}

/**
 * Synthesize the app and return a description of every reference that does not resolve
 */
function unresolvedReferences(app: App): string[] {
  app.synth();

  const stacks = app.node.findAll().filter(Stack.isStack);
  const templates = new Map(stacks.map((stack) => [
    stack,
    JSON.parse(fs.readFileSync(path.join(Stage.of(stack)!.outdir, stack.templateFile), 'utf-8')),
  ]));
  const allOutputs = [...templates.values()].flatMap((t) => Object.values<any>(t.Outputs ?? {}));

  const problems: string[] = [];

  for (const [stack, template] of templates) {
    const resources = Object.keys(template.Resources ?? {});
    const nestedStacks = new Map(stacks
      .filter((s) => s.nestedStackParent === stack && s.nestedStackResource)
      .map((s) => [stack.resolve(s.nestedStackResource!.logicalId) as string, s]));
    const referenceable = [...resources, ...Object.keys(template.Parameters ?? {}), ...PSEUDO_PARAMETERS];
    const complain = (where: string[], what: string) => problems.push(`${stack.node.path}: ${where.join('/')}: ${what}`);

    const visit = (x: any, where: string[]) => {
      if (Array.isArray(x)) {
        x.forEach((el, i) => visit(el, [...where, `${i}`]));
        return;
      }
      if (x === null || typeof x !== 'object') {
        return;
      }

      if ('Ref' in x && !referenceable.includes(x.Ref)) {
        complain(where, `Ref to '${x.Ref}', which is not in this template`);
      }
      if ('Fn::GetAtt' in x) {
        const [target, ...attribute] = Array.isArray(x['Fn::GetAtt']) ? x['Fn::GetAtt'] : `${x['Fn::GetAtt']}`.split('.');
        if (!resources.includes(target)) {
          complain(where, `Fn::GetAtt on '${target}', which is not a resource in this template`);
        }

        const [kind, outputName] = attribute.join('.').split('.');
        const nestedStack = nestedStacks.get(target);
        if (nestedStack && kind === 'Outputs' && !(outputName in (templates.get(nestedStack).Outputs ?? {}))) {
          complain(where, `Fn::GetAtt of output '${outputName}', which nested stack '${target}' does not declare`);
        }
      }
      if ('Fn::ImportValue' in x) {
        const name = x['Fn::ImportValue'];
        const declarations = allOutputs.filter((o) => JSON.stringify(o.Export?.Name) === JSON.stringify(name));
        if (declarations.length !== 1) {
          complain(where, `Fn::ImportValue of ${JSON.stringify(name)}, which is exported ${declarations.length} times`);
        }
      }
      if ('Fn::GetStackOutput' in x) {
        const { StackName, OutputName } = x['Fn::GetStackOutput'];
        const producer = stacks.find((s) => !s.nested && s.stackName === StackName);
        if (!producer || !(OutputName in (templates.get(producer).Outputs ?? {}))) {
          complain(where, `Fn::GetStackOutput of '${OutputName}' from '${StackName}', which does not exist`);
        }
      }

      for (const [key, value] of Object.entries(x)) {
        visit(value, [...where, key]);
      }
    };

    visit(template.Outputs, ['Outputs']);
    visit(template.Conditions, ['Conditions']);

    for (const [id, res] of Object.entries<any>(template.Resources ?? {})) {
      visit(res.Properties, ['Resources', id, 'Properties']);
      visit(res.Metadata, ['Resources', id, 'Metadata']);

      for (const dependency of [res.DependsOn ?? []].flat()) {
        if (!resources.includes(dependency)) {
          complain(['Resources', id], `DependsOn '${dependency}', which is not a resource in this template`);
        }
      }
    }

    if (stack.nestedStackParent && stack.nestedStackResource) {
      const parent = stack.nestedStackParent;
      const stackResource = templates.get(parent).Resources[parent.resolve(stack.nestedStackResource.logicalId)];
      for (const [name, parameter] of Object.entries<any>(template.Parameters ?? {})) {
        if (parameter.Default === undefined && !(name in (stackResource.Properties.Parameters ?? {}))) {
          complain(['Parameters', name], 'not supplied by the nested stack resource in the parent');
        }
      }
    }
  }

  return problems;
}

// The checker must be able to see a problem, otherwise all the tests below are vacuous
describe('the checker reports', () => {
  test.each<[string, (stack: Stack) => any, RegExp]>([
    ['a dangling Ref', () => ({ Ref: 'Nope' }), /Ref to 'Nope'/],
    ['a dangling Fn::GetAtt', () => ({ 'Fn::GetAtt': ['Nope', 'Arn'] }), /Fn::GetAtt on 'Nope'/],
    ['an import of something that is not exported', () => ({ 'Fn::ImportValue': 'Nope' }), /exported 0 times/],
    ['a stack output that does not exist', () => ({ 'Fn::GetStackOutput': { StackName: 'Stack', OutputName: 'Nope' } }), /does not exist/],
  ])('%s', (_name, value, expected) => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    resource(stack, 'Resource').addPropertyOverride('Value', value(stack));

    expect(unresolvedReferences(app)).toEqual([expect.stringMatching(expected)]);
  });

  test('a dangling DependsOn', () => {
    const app = new App();
    // Template validation would otherwise reject this before the checker gets to see it
    Validations.of(app).acknowledge({ id: 'CloudFormation-Validate::E3005', reason: 'This test needs a dangling DependsOn' });
    resource(new Stack(app, 'Stack'), 'Resource').addOverride('DependsOn', ['Nope']);

    expect(unresolvedReferences(app)).toEqual([expect.stringMatching(/DependsOn 'Nope'/)]);
  });

  test('an attribute read from a nested stack that it does not declare as an output', () => {
    const app = new App();
    const stack = new Stack(app, 'Stack');
    const nested = new NestedStack(stack, 'Nested');
    resource(stack, 'Resource', { Value: nested.nestedStackResource!.getAtt('Outputs.Nope') });

    expect(unresolvedReferences(app)).toEqual([expect.stringMatching(/output 'Nope'/)]);
  });

  test('a nested stack parameter that is not supplied', () => {
    const app = new App();
    new CfnParameter(new NestedStack(new Stack(app, 'Stack'), 'Nested'), 'Unsupplied');

    expect(unresolvedReferences(app)).toEqual([expect.stringMatching(/Parameters\/Unsupplied: not supplied/)]);
  });
});

/**
 * Scenarios that are synthesized once for every default reference strength
 */
const SCENARIOS: Record<string, (app: App) => void> = {
  'top-level stacks, same environment': (app) => {
    const p = resource(new Stack(app, 'P', { env: ENV_A }), 'Producer');
    resource(new Stack(app, 'C', { env: ENV_A }), 'Consumer', { Value: p.ref });
  },

  'top-level stacks, cross-region': (app) => {
    const p = resource(new Stack(app, 'P', { env: ENV_A }), 'Producer');
    resource(new Stack(app, 'C', { env: ENV_OTHER_REGION }), 'Consumer', { Value: p.getAtt('Arn') });
  },

  'top-level stacks, cross-account': (app) => {
    const p = resource(new Stack(app, 'P', { env: ENV_A }), 'Producer');
    resource(new Stack(app, 'C', { env: ENV_OTHER_ACCOUNT }), 'Consumer', { Value: p.ref });
  },

  'one producer, consumers in three other environments': (app) => {
    const p = resource(new Stack(app, 'P', { env: ENV_A }), 'Producer');
    resource(new Stack(app, 'C1', { env: ENV_A }), 'Consumer', { Value: p.ref });
    resource(new Stack(app, 'C2', { env: ENV_OTHER_REGION }), 'Consumer', { Value: p.ref });
    resource(new Stack(app, 'C3', { env: ENV_OTHER_ACCOUNT }), 'Consumer', { Value: p.ref });
  },

  'stacks inside a Stage': (app) => {
    const stage = new Stage(app, 'Stage', { env: ENV_A });
    const p = resource(new Stack(stage, 'P'), 'Producer');
    resource(new Stack(stage, 'C'), 'Consumer', { Value: p.ref });
  },

  'producer in a doubly nested stack, consumer in a different top-level stack': (app) => {
    const p = resource(new NestedStack(new NestedStack(new Stack(app, 'P'), 'Nested1'), 'Nested2'), 'Producer');
    resource(new Stack(app, 'C'), 'Consumer', { Value: p.ref });
  },

  'consumer in a doubly nested stack under a different top-level stack': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    resource(new NestedStack(new NestedStack(new Stack(app, 'C'), 'Nested1'), 'Nested2'), 'Consumer', { Value: p.ref });
  },

  'consumer in a doubly nested stack of the producing stack': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(parent, 'Producer');
    resource(new NestedStack(new NestedStack(parent, 'Nested1'), 'Nested2'), 'Consumer', { Value: p.ref });
  },

  'producer in a nested stack, consumer in its parent': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(new NestedStack(parent, 'Nested'), 'Producer');
    resource(parent, 'Consumer', { Value: p.ref });
    new CfnOutput(parent, 'Output', { value: p.getAtt('Arn').toString() });
  },

  'producer and consumer in sibling doubly nested stacks': (app) => {
    const parent = new Stack(app, 'Parent');
    const p = resource(new NestedStack(new NestedStack(parent, 'P1'), 'P2'), 'Producer');
    resource(new NestedStack(new NestedStack(parent, 'C1'), 'C2'), 'Consumer', { Value: p.ref });
  },

  'producer and consumer in nested stacks under different top-level stacks, cross-region': (app) => {
    const p = resource(new NestedStack(new Stack(app, 'P', { env: ENV_A }), 'Nested'), 'Producer');
    resource(new NestedStack(new Stack(app, 'C', { env: ENV_OTHER_REGION }), 'Nested'), 'Consumer', { Value: p.ref });
  },

  'producer and consumer in nested stacks under different top-level stacks, cross-account': (app) => {
    const p = resource(new NestedStack(new Stack(app, 'P', { env: ENV_A }), 'Nested'), 'Producer');
    resource(new NestedStack(new Stack(app, 'C', { env: ENV_OTHER_ACCOUNT }), 'Nested'), 'Consumer', { Value: p.ref });
  },

  'string list reference, same environment': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    resource(new Stack(app, 'C'), 'Consumer', { Value: listAttr(p) });
  },

  'string list reference, nested producer and nested consumer, cross-region': (app) => {
    const p = resource(new NestedStack(new Stack(app, 'P', { env: ENV_A }), 'Nested'), 'Producer');
    resource(new NestedStack(new Stack(app, 'C', { env: ENV_OTHER_REGION }), 'Nested'), 'Consumer', { Value: listAttr(p) });
  },

  'string list reference from a parent stack into a doubly nested stack': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(parent, 'Producer');
    resource(new NestedStack(new NestedStack(parent, 'Nested1'), 'Nested2'), 'Consumer', { Value: listAttr(p) });
  },

  'pseudo parameter of another stack': (app) => {
    const accountId = new ScopedAws(new Stack(app, 'P')).accountId;
    resource(new NestedStack(new Stack(app, 'C'), 'Nested'), 'Consumer', { Value: accountId });
  },

  'reference inside a larger string, consumed by a CfnOutput in a nested stack': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    new CfnOutput(new NestedStack(new Stack(app, 'C'), 'Nested'), 'Output', { value: `prefix-${p.ref}-suffix` });
  },

  // The tag is copied onto the nested stack resource only after the first round of reference resolution
  'nested stack tagged with a value from another stack': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    Tags.of(new NestedStack(new Stack(app, 'C'), 'Nested')).add('Key', p.ref);
  },

  'nested stack given a value from another stack as an explicit parameter': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    const nested = new NestedStack(new Stack(app, 'C'), 'Nested', { parameters: { Explicit: p.ref } });
    resource(nested, 'Consumer', { Value: new CfnParameter(nested, 'Explicit').valueAsString });
  },

  'same value consumed by its own stack, a nested stack of it, and two other stacks': (app) => {
    const producerStack = new Stack(app, 'P');
    const p = resource(producerStack, 'Producer');
    resource(producerStack, 'Local', { Value: p.ref });
    resource(new NestedStack(producerStack, 'Nested'), 'Consumer', { Value: p.ref });
    resource(new Stack(app, 'C1'), 'Consumer', { Value: p.ref });
    resource(new NestedStack(new Stack(app, 'C2'), 'Nested'), 'Consumer', { Value: p.ref });
  },

  'every strength requested locally in one consuming stack': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    const c = new Stack(app, 'C');
    resource(c, 'Untagged', { Value: p.ref });
    for (const strength of [STRONG, WEAK, BOTH]) {
      resource(c, `Tagged${strength}`, { Value: Stack.consumeReference(p.ref, strength) });
    }
  },

  'reference re-tagged on every resolve': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    resource(new Stack(app, 'C'), 'Consumer', { Value: Token.asString({ resolve: () => Stack.consumeReference(p.ref, WEAK) }) });
  },

  'value exported manually from a nested stack and imported elsewhere': (app) => {
    const producerStack = new Stack(app, 'P');
    const p = resource(new NestedStack(producerStack, 'Nested'), 'Producer');
    const c = new Stack(app, 'C');
    resource(c, 'Consumer', {
      Value: producerStack.exportValue(p.ref),
      List: producerStack.exportStringListValue(p.getAtt('List', ResolutionTypeHint.STRING_LIST)),
    });
    c.addDependency(producerStack);
  },

  'construct dependencies across nested stacks and top-level stacks': (app) => {
    const parent = new Stack(app, 'Parent');
    const inParent = resource(parent, 'InParent');
    const inNested1 = resource(new NestedStack(parent, 'Nested1'), 'InNested1');
    const inNested2 = resource(new NestedStack(parent, 'Nested2'), 'InNested2');
    const inOther = resource(new Stack(app, 'Other'), 'InOther');

    inNested1.node.addDependency(inNested2);
    inNested2.node.addDependency(inParent);
    inOther.node.addDependency(inNested1);
  },

  // The legacy synthesizer hands out asset parameters on the top-level stack, which need to travel down
  'legacy synthesizer, reference from the top-level stack into a triply nested stack': (app) => {
    app.node.setContext(cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT, false);
    const top = new Stack(app, 'Top');
    const p = resource(top, 'Producer');
    const deepest = new NestedStack(new NestedStack(new NestedStack(top, 'Nested1'), 'Nested2'), 'Nested3');
    resource(deepest, 'Consumer', { Value: p.ref });
  },

  'reference produced by a Lazy': (app) => {
    const p = resource(new NestedStack(new Stack(app, 'P'), 'Nested'), 'Producer');
    resource(new NestedStack(new Stack(app, 'C'), 'Nested'), 'Consumer', { Value: Lazy.string({ produce: () => p.ref }) });
  },

  'reference in the metadata of a resource': (app) => {
    const p = resource(new NestedStack(new Stack(app, 'P'), 'Nested'), 'Producer');
    resource(new NestedStack(new Stack(app, 'C'), 'Nested'), 'Consumer').addMetadata('Key', p.ref);
  },

  'reference in a condition': (app) => {
    // CloudFormation validation rejects an import inside Fn::Equals; that is not what this property is about
    Validations.of(app).acknowledge({ id: 'CloudFormation-Validate::E8003', reason: 'Only the references are checked here' });
    const p = resource(new NestedStack(new Stack(app, 'P'), 'Nested'), 'Producer');
    new CfnCondition(new NestedStack(new Stack(app, 'C'), 'Nested'), 'Condition', { expression: Fn.conditionEquals(p.ref, 'value') });
  },

  'reference added to a resource of an included template': (app) => {
    const p = resource(new Stack(app, 'P'), 'Producer');
    const templateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'closed-templates-')), 'template.json');
    fs.writeFileSync(templateFile, JSON.stringify({ Resources: { Included: { Type: 'Test::Resource' } } }));
    new CfnInclude(new Stack(app, 'C'), 'Include', { templateFile }).getResource('Included').addPropertyOverride('Value', p.ref);
  },

  'ProductStack consuming from its parent stack': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(parent, 'Producer');
    resource(new ProductStack(parent, 'Product'), 'Consumer', { Value: p.ref, List: listAttr(p) });
  },

  'ProductStack consuming from a nested stack of its parent': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(new NestedStack(parent, 'Nested'), 'Producer');
    resource(new ProductStack(parent, 'Product'), 'Consumer', { Value: p.ref });
  },

  'ProductStack consuming from a stack in another region than its parent': (app) => {
    const p = resource(new Stack(app, 'P', { env: ENV_OTHER_REGION }), 'Producer');
    resource(new ProductStack(new Stack(app, 'Parent', { env: ENV_A }), 'Product'), 'Consumer', { Value: p.getAtt('Arn') });
  },

  'nested stack inside a ProductStack consuming from the parent of the ProductStack': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(parent, 'Producer');
    // The nested stack template is an asset of the ProductStack
    const assetBucket = s3.Bucket.fromBucketName(parent, 'AssetBucket', 'asset-bucket');
    resource(new NestedStack(new ProductStack(parent, 'Product', { assetBucket }), 'Nested'), 'Consumer', { Value: p.ref });
  },

  'same value consumed by two ProductStacks and a regular stack': (app) => {
    const parent = new Stack(app, 'P');
    const p = resource(parent, 'Producer');
    resource(new ProductStack(parent, 'Product1'), 'Consumer', { Value: p.ref });
    resource(new ProductStack(parent, 'Product2'), 'Consumer', { Value: Stack.consumeReference(p.ref, WEAK) });
    resource(new Stack(app, 'C'), 'Consumer', { Value: p.ref });
  },
};

describe.each([STRONG, WEAK, BOTH])('default strength %s', (strength) => {
  test.each(Object.entries(SCENARIOS))('%s', (_name, scenario) => {
    const app = new App({ context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: strength } });
    scenario(app);

    expect(unresolvedReferences(app)).toEqual([]);
  });
});
