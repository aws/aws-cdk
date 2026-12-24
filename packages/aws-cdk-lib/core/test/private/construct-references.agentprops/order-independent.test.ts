/**
 * Property (order-independent), see ../construct-references.agentprops.md
 *
 * Every scenario is a list of independent definition steps. The app is built
 * once for every ordering of those steps, and every ordering must have the same
 * outcome as the first one: the same templates and stack dependencies, and the
 * same kinds of errors and warnings (whichever construct they are on).
 *
 * The once-per-app hints about the default reference strength are left out of
 * the comparison, at the request of the author of the property.
 *
 * Templates are compared structurally: the order of keys in an object does not
 * matter. The order of elements in a list does, except for lists that model
 * sets: `DependsOn`, and the statements, principals, actions and resources of an
 * IAM policy document. Content hashes are masked, because the hash of a nested
 * stack template changes with the order of the keys in its file, which
 * trivially follows the order of definition.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { Construct } from 'constructs';
import { ProductStack } from '../../../../aws-servicecatalog';
import * as cxapi from '../../../../cx-api';
import {
  App, CfnResource, CrossStackReferences, NestedStack, ReferenceStrength, ResolutionTypeHint, Stack, Stage, Token,
} from '../../../lib';

const { STRONG, WEAK, BOTH } = ReferenceStrength;

const ENV_A = { account: '111111111111', region: 'us-east-1' };
const ENV_OTHER_REGION = { account: '111111111111', region: 'eu-west-1' };
const ENV_OTHER_ACCOUNT = { account: '222222222222', region: 'us-east-1' };
const ENV_THIRD_ACCOUNT = { account: '333333333333', region: 'us-east-1' };

/**
 * Constructs are created the first time a step asks for them, so the order of
 * the steps decides the order in which stacks and resources get defined.
 */
class World {
  public readonly app: App;
  private readonly made = new Map<string, any>();

  constructor(context?: Record<string, any>) {
    this.app = new App({ context });
  }

  public once<A>(key: string, make: () => A): A {
    if (!this.made.has(key)) {
      this.made.set(key, make());
    }
    return this.made.get(key);
  }
}

type Step = (w: World) => void;

interface Scenario {
  readonly context?: Record<string, any>;
  readonly steps: Step[];

  /**
   * Whether the app is expected to be rejected (with the same kind of error for every order)
   *
   * @default false
   */
  readonly rejected?: boolean;
}

function resource(scope: Construct, id: string, properties?: Record<string, any>) {
  return new CfnResource(scope, id, { type: 'Test::Resource', properties });
}

/** A top-level stack, created on first use */
function stack(id: string, env?: { account: string; region: string }, strength?: ReferenceStrength) {
  return (w: World) => w.once(id, () => {
    const ret = new Stack(w.app, id, { env });
    if (strength) {
      CrossStackReferences.of(ret).consume(strength);
    }
    return ret;
  });
}

/** A nested stack, created on first use (which creates its parent first if necessary) */
function nested(parent: (w: World) => Stack, id: string) {
  return (w: World) => w.once(`${parent(w).node.path}/${id}`, () => new NestedStack(parent(w), id));
}

/** A ProductStack, created on first use (which creates its parent first if necessary) */
function product(parent: (w: World) => Stack, id: string) {
  return (w: World) => w.once(`${parent(w).node.path}/${id}`, () => new ProductStack(parent(w), id));
}

/** A producing resource, created on first use */
function producer(scope: (w: World) => Stack, id = 'Producer') {
  return (w: World) => w.once(`${scope(w).node.path}/${id}`, () => resource(scope(w), id));
}

/** A step that consumes a value in a (possibly not yet existing) stack */
function consume(scope: (w: World) => Stack, id: string, value: (w: World) => any): Step {
  return (w) => {
    // Create the consuming stack before evaluating the value, so that it may come to exist before the producing stack
    const consumingStack = scope(w);
    resource(consumingStack, id, { Value: value(w) });
  };
}

const SCENARIOS: Record<string, Scenario> = (() => {
  const P = stack('P');
  const PA = stack('P', ENV_A);

  return {
    'two consuming stacks and the producing stack': {
      steps: [
        (w) => { producer(P)(w); },
        consume(stack('C1'), 'Consumer', (w) => producer(P)(w).ref),
        consume(stack('C2'), 'Consumer', (w) => producer(P)(w).ref),
      ],
    },

    'two consuming stacks, default strength both': {
      context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: BOTH },
      steps: [
        (w) => { producer(P)(w); },
        consume(stack('C1'), 'Consumer', (w) => producer(P)(w).ref),
        consume(stack('C2'), 'Consumer', (w) => producer(P)(w).getAtt('Arn')),
      ],
    },

    // All cross-account consumers share one role in the producing stack
    'consuming stacks in two other accounts': {
      steps: [
        (w) => { producer(PA)(w); },
        consume(stack('C1', ENV_OTHER_ACCOUNT), 'Consumer', (w) => producer(PA)(w).ref),
        consume(stack('C2', ENV_THIRD_ACCOUNT), 'Consumer', (w) => producer(PA)(w).ref),
      ],
    },

    'consuming stacks in the same environment, another region and another account': {
      steps: [
        consume(stack('C1', ENV_A), 'Consumer', (w) => producer(PA)(w).ref),
        consume(stack('C2', ENV_OTHER_REGION), 'Consumer', (w) => producer(PA)(w).ref),
        consume(stack('C3', ENV_OTHER_ACCOUNT), 'Consumer', (w) => producer(PA)(w).ref),
      ],
    },

    'two attributes of one producer, consumed from two other regions': {
      steps: [
        consume(stack('C1', ENV_OTHER_REGION), 'Consumer1', (w) => producer(PA)(w).getAtt('One')),
        consume(stack('C1', ENV_OTHER_REGION), 'Consumer2', (w) => producer(PA)(w).getAtt('Two')),
        consume(stack('C2', { account: ENV_A.account, region: 'ap-south-1' }), 'Consumer', (w) => producer(PA)(w).getAtt('One')),
      ],
    },

    'one consuming stack with a weak, a strong and an untagged consumption': {
      steps: [
        consume(stack('C'), 'Weak', (w) => Stack.consumeReference(producer(P)(w).ref, WEAK)),
        consume(stack('C'), 'Strong', (w) => Stack.consumeReference(producer(P)(w).ref, STRONG)),
        consume(stack('C'), 'Untagged', (w) => producer(P)(w).ref),
      ],
    },

    'a weak and a strong consuming stack, string list reference': {
      steps: [
        consume(stack('C1', undefined, WEAK), 'Consumer', (w) => Token.asList(producer(P)(w).getAtt('List', ResolutionTypeHint.STRING_LIST))),
        consume(stack('C2', undefined, STRONG), 'Consumer', (w) => Token.asList(producer(P)(w).getAtt('List', ResolutionTypeHint.STRING_LIST))),
        (w) => { producer(P)(w); },
      ],
    },

    'consumers in two nested stacks of the producing stack and in another stack': {
      steps: [
        consume(nested(P, 'Nested1'), 'Consumer', (w) => producer(P)(w).ref),
        consume(nested(P, 'Nested2'), 'Consumer', (w) => producer(P)(w).ref),
        consume(stack('C'), 'Consumer', (w) => producer(P)(w).ref),
      ],
    },

    'producers in two nested stacks, consumed by a nested stack of another stack': {
      steps: [
        consume(nested(stack('C'), 'Nested'), 'Consumer1', (w) => producer(nested(P, 'Nested1'))(w).ref),
        consume(nested(stack('C'), 'Nested'), 'Consumer2', (w) => producer(nested(P, 'Nested2'))(w).ref),
        consume(stack('C'), 'Consumer3', (w) => producer(nested(P, 'Nested1'))(w).ref),
      ],
    },

    'producer in a nested stack, consumed by its sibling, its parent and another stack': {
      steps: [
        consume(nested(P, 'Sibling'), 'Consumer', (w) => producer(nested(P, 'Nested'))(w).ref),
        consume(P, 'Consumer', (w) => producer(nested(P, 'Nested'))(w).ref),
        consume(stack('C'), 'Consumer', (w) => producer(nested(P, 'Nested'))(w).ref),
      ],
    },

    'consuming stacks in two other accounts, strong references requested': {
      context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: STRONG },
      steps: [
        consume(stack('C1', ENV_OTHER_ACCOUNT), 'Consumer', (w) => producer(PA)(w).ref),
        consume(stack('C2', ENV_THIRD_ACCOUNT), 'Consumer', (w) => producer(PA)(w).ref),
        consume(stack('C3', ENV_A), 'Consumer', (w) => producer(PA)(w).ref),
      ],
    },

    'two stacks that consume from each other': {
      rejected: true,
      steps: [
        consume(stack('A'), 'Consumer', (w) => producer(stack('B'))(w).ref),
        consume(stack('B'), 'Consumer', (w) => producer(stack('A'))(w).ref),
      ],
    },

    'legacy synthesizer, two doubly nested stacks consuming a top-level value': {
      context: { [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false },
      steps: [
        consume(nested(nested(P, 'A1'), 'A2'), 'Consumer', (w) => producer(P)(w).ref),
        consume(nested(nested(P, 'B1'), 'B2'), 'Consumer', (w) => producer(P)(w).ref),
        (w) => { producer(P)(w); },
      ],
    },

    'two ProductStacks and a regular stack consuming from the parent and from a nested stack of it': {
      steps: [
        consume(product(PA, 'Product1'), 'Consumer', (w) => producer(PA)(w).ref),
        consume(product(PA, 'Product2'), 'Consumer', (w) => Stack.consumeReference(producer(nested(PA, 'Nested'))(w).ref, WEAK)),
        consume(stack('C', ENV_A), 'Consumer', (w) => producer(PA)(w).ref),
        consume(product(PA, 'Product1'), 'Consumer2', (w) => producer(stack('Other', ENV_OTHER_REGION))(w).ref),
      ],
    },
  };
})();

function permutations<A>(xs: A[]): A[][] {
  if (xs.length <= 1) { return [xs]; }
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Keys whose list value models a set */
const SET_VALUED_KEYS = ['DependsOn', 'Statement', 'Action', 'NotAction', 'Resource', 'NotResource', 'AWS', 'Service', 'Federated'];

/**
 * Put the lists that model sets into a canonical order
 */
function canonicalize(x: any, key?: string): any {
  if (Array.isArray(x)) {
    const elements = x.map((el) => canonicalize(el));
    return key && SET_VALUED_KEYS.includes(key)
      ? elements.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
      : elements;
  }
  if (x !== null && typeof x === 'object') {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, canonicalize(v, k)]));
  }
  return x;
}

/** The once-per-app hints about the default reference strength */
const IGNORED_WARNINGS = ['@aws-cdk/core:crossStackReferencesDefaultStrong', '@aws-cdk/core:crossStackReferencesBothTransitional'];

/**
 * The kind of a warning or error annotation: its acknowledgement id if it has one, otherwise its text
 */
function annotationKind(message: string): string {
  return message.match(/\[ack: ([^\]]+)\]/)?.[1] ?? message;
}

/**
 * Either the kind of error, or: every template (including nested stack templates), the
 * dependencies between stacks, and the kinds of warnings and errors in the app
 */
function synthesize(scenario: Scenario, order: number[]): Record<string, any> {
  const w = new World(scenario.context);
  try {
    for (const i of order) {
      scenario.steps[i](w);
    }
    w.app.synth();
  } catch (e: any) {
    return { error: e.name };
  }

  const annotations = w.app.node.findAll()
    .flatMap((c) => c.node.metadata)
    .filter((m) => m.type === 'aws:cdk:warning' || m.type === 'aws:cdk:error')
    .map((m) => annotationKind(`${m.data}`))
    .filter((kind) => !IGNORED_WARNINGS.includes(kind));

  return {
    '<warnings and errors>': [...new Set(annotations)].sort(),
    ...Object.fromEntries(w.app.node.findAll().filter(Stack.isStack).map((s) => [s.node.path, {
      template: canonicalize(JSON.parse(
        fs.readFileSync(path.join(Stage.of(s)!.outdir, s.templateFile), 'utf-8').replace(/[0-9a-f]{64}/g, '<hash>'),
      )),
      dependencies: s.dependencies.map((d) => d.node.path).sort(),
    }])),
  };
}

describe.each(Object.entries(SCENARIOS))('%s', (_name, scenario) => {
  const [first, ...others] = permutations(scenario.steps.map((_, i) => i));

  // Guards the scenario itself: an app that fails for an unexpected reason would make the comparisons vacuous
  test(scenario.rejected ? 'is rejected' : 'synthesizes', () => {
    expect('error' in synthesize(scenario, first)).toEqual(scenario.rejected ?? false);
  });

  test.each(others.map((order) => [order.join(', '), order] as const))(`steps in order %s have the same outcome as in order ${first.join(', ')}`, (_label, order) => {
    expect(synthesize(scenario, order)).toEqual(synthesize(scenario, first));
  });
});
