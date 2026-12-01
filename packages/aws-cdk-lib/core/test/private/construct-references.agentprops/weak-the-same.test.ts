/**
 * Property (weak-the-same), see ../construct-references.props.md
 *
 * Interpretation: for any topology, weakening the reference with
 * `Stack.consumeReference(x, WEAK)` must synthesize exactly the same templates
 * and stack dependencies as weakening it with `CrossStackReferences.produce(WEAK)`
 * on the producer, or `CrossStackReferences.consume(WEAK)` on the consumer.
 *
 * Warnings are deliberately not compared: they depend on whether the context
 * key is set, which is inherently different between the three mechanisms.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Construct } from 'constructs';
import {
  App, CfnOutput, CfnResource, CrossStackReferences, NestedStack, ReferenceStrength, ResolutionTypeHint, Stack, Stage, Token,
} from '../../../lib';

type Mode = 'consumeReference' | 'produce' | 'consume';

/**
 * Scenarios are written once against this harness; the harness applies the
 * weakening mechanism that corresponds to the mode under test.
 */
class Harness {
  public readonly app = new App();

  constructor(private readonly mode: Mode) {}

  /** Mark a scope as consuming. Must be called before the scope gets children. */
  public consumer<A extends Construct>(scope: A): A {
    if (this.mode === 'consume') {
      CrossStackReferences.of(scope).consume(ReferenceStrength.WEAK);
    }
    return scope;
  }

  public producer(scope: Construct, id = 'Producer'): CfnResource {
    const resource = new CfnResource(scope, id, { type: 'Test::Producer' });
    if (this.mode === 'produce') {
      CrossStackReferences.of(resource).produce(ReferenceStrength.WEAK);
    }
    return resource;
  }

  /** The reference without any per-usage tagging, in every mode */
  public untaggedRef(producer: CfnResource): string {
    return Token.asString(producer.getAtt('Attr'));
  }

  public ref(producer: CfnResource): string {
    const value = this.untaggedRef(producer);
    return this.mode === 'consumeReference' ? Stack.consumeReference(value, ReferenceStrength.WEAK) : value;
  }

  public listRef(producer: CfnResource): string[] {
    const value = Token.asList(producer.getAtt('List', ResolutionTypeHint.STRING_LIST));
    return this.mode === 'consumeReference' ? Stack.consumeListReference(value, ReferenceStrength.WEAK) : value;
  }

  public use(scope: Construct, value: any, id = 'Consumer') {
    new CfnResource(scope, id, { type: 'Test::Consumer', properties: { Value: value } });
  }
}

const ENV_A = { account: '111111111111', region: 'us-east-1' };
const ENV_OTHER_REGION = { account: '111111111111', region: 'eu-west-1' };
const ENV_OTHER_ACCOUNT = { account: '222222222222', region: 'us-east-1' };

const SCENARIOS: Record<string, (h: Harness) => void> = {
  'top-level stacks, same environment': (h) => {
    const p = h.producer(new Stack(h.app, 'P', { env: ENV_A }));
    h.use(h.consumer(new Stack(h.app, 'C', { env: ENV_A })), h.ref(p));
  },

  'top-level stacks, environment-agnostic': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    h.use(h.consumer(new Stack(h.app, 'C')), h.ref(p));
  },

  'top-level stacks, cross-region': (h) => {
    const p = h.producer(new Stack(h.app, 'P', { env: ENV_A }));
    h.use(h.consumer(new Stack(h.app, 'C', { env: ENV_OTHER_REGION })), h.ref(p));
  },

  'top-level stacks, cross-account': (h) => {
    const p = h.producer(new Stack(h.app, 'P', { env: ENV_A }));
    h.use(h.consumer(new Stack(h.app, 'C', { env: ENV_OTHER_ACCOUNT })), h.ref(p));
  },

  'stacks inside a Stage': (h) => {
    const stage = new Stage(h.app, 'Stage', { env: ENV_A });
    const p = h.producer(new Stack(stage, 'P'));
    h.use(h.consumer(new Stack(stage, 'C')), h.ref(p));
  },

  'consumer is a CfnOutput': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    new CfnOutput(h.consumer(new Stack(h.app, 'C')), 'Out', { value: h.ref(p) });
  },

  'reference embedded in a larger string': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    h.use(h.consumer(new Stack(h.app, 'C')), `prefix-${h.ref(p)}-suffix`);
  },

  // A value that some library already tagged as strong, weakened again by the user
  'reference that was tagged strong before being weakened': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    const value = h.ref(p);
    h.use(h.consumer(new Stack(h.app, 'C')), Stack.consumeReference(Stack.consumeReference(value, ReferenceStrength.STRONG), ReferenceStrength.WEAK));
  },

  'string list reference': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    h.use(h.consumer(new Stack(h.app, 'C')), h.listRef(p));
  },

  'string list reference, cross-region': (h) => {
    const p = h.producer(new Stack(h.app, 'P', { env: ENV_A }));
    h.use(h.consumer(new Stack(h.app, 'C', { env: ENV_OTHER_REGION })), h.listRef(p));
  },

  'consumer in a nested stack of the producing stack': (h) => {
    const parent = new Stack(h.app, 'P');
    const p = h.producer(parent);
    h.use(h.consumer(new NestedStack(parent, 'Nested')), h.ref(p));
  },

  'consumer in a nested stack under a different top-level stack': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    const c = h.consumer(new Stack(h.app, 'C'));
    h.use(new NestedStack(c, 'Nested'), h.ref(p));
  },

  'producer in a nested stack, consumer in a different top-level stack': (h) => {
    const p = h.producer(new NestedStack(new Stack(h.app, 'P'), 'Nested'));
    h.use(h.consumer(new Stack(h.app, 'C')), h.ref(p));
  },

  'producer in a doubly nested stack, consumer in a different top-level stack': (h) => {
    const p = h.producer(new NestedStack(new NestedStack(new Stack(h.app, 'P'), 'Nested1'), 'Nested2'));
    h.use(h.consumer(new Stack(h.app, 'C')), h.ref(p));
  },

  'producer in a nested stack, consumer in a different top-level stack, cross-region': (h) => {
    const p = h.producer(new NestedStack(new Stack(h.app, 'P', { env: ENV_A }), 'Nested'));
    h.use(h.consumer(new Stack(h.app, 'C', { env: ENV_OTHER_REGION })), h.ref(p));
  },

  'producer and consumer in nested stacks under different top-level stacks': (h) => {
    const p = h.producer(new NestedStack(new Stack(h.app, 'P'), 'Nested'));
    const c = h.consumer(new Stack(h.app, 'C'));
    h.use(new NestedStack(c, 'Nested'), h.ref(p));
  },

  'producer and consumer in sibling nested stacks': (h) => {
    const parent = h.consumer(new Stack(h.app, 'Parent'));
    const p = h.producer(new NestedStack(parent, 'NestedP'));
    h.use(new NestedStack(parent, 'NestedC'), h.ref(p));
  },

  'string list reference, producer in a nested stack': (h) => {
    const p = h.producer(new NestedStack(new Stack(h.app, 'P'), 'Nested'));
    h.use(h.consumer(new Stack(h.app, 'C')), h.listRef(p));
  },

  // One value handed to several consumers: a single `consumeReference()` result is reused.
  'same value consumed from the producing stack and from another stack': (h) => {
    const producerStack = new Stack(h.app, 'P');
    const p = h.producer(producerStack);
    const value = h.ref(p);
    h.use(producerStack, value, 'LocalConsumer');
    h.use(h.consumer(new Stack(h.app, 'C')), value);
  },

  'same value consumed from another stack and from a nested stack of the producing stack': (h) => {
    const producerStack = new Stack(h.app, 'P');
    const p = h.producer(producerStack);
    const value = h.ref(p);
    h.use(h.consumer(new Stack(h.app, 'C')), value);
    h.use(h.consumer(new NestedStack(producerStack, 'Nested')), value);
  },

  'same value consumed from a same-account stack and a cross-account stack': (h) => {
    const p = h.producer(new Stack(h.app, 'P', { env: ENV_A }));
    const value = h.ref(p);
    h.use(h.consumer(new Stack(h.app, 'C1', { env: ENV_OTHER_ACCOUNT })), value);
    h.use(h.consumer(new Stack(h.app, 'C2', { env: ENV_A })), value);
  },

  // The README says `consume()` can be applied to "a specific scope (stack, construct)"
  'consume() applied to a construct scope inside the consuming stack': (h) => {
    const p = h.producer(new Stack(h.app, 'P'));
    h.use(h.consumer(new Construct(new Stack(h.app, 'C'), 'Scope')), h.ref(p));
  },
};

/**
 * Everything observable about the synthesized app: every template (including
 * nested stack templates) and the dependencies between stacks.
 */
function synthesize(mode: Mode, scenario: (h: Harness) => void) {
  const h = new Harness(mode);
  scenario(h);
  const assembly = h.app.synth();

  const stacks = h.app.node.findAll().filter(Stack.isStack);
  return Object.fromEntries(stacks.map((stack) => [stack.node.path, {
    template: JSON.parse(fs.readFileSync(path.join(Stage.of(stack)!.outdir, stack.templateFile), 'utf-8')),
    dependencies: stack.dependencies.map((d) => d.node.path).sort(),
  }]).concat([['<stack order>', assembly.stacksRecursively.map((s) => s.hierarchicalId)]]));
}

// The weakened consumption must come out weak no matter what else in the same
// stack consumes the same reference. Other consumptions legitimately differ
// between the mechanisms, so only the weakened resource itself is compared.
describe.each([
  ['before', 'untagged'],
  ['after', 'untagged'],
  ['before', 'tagged strong'],
  ['after', 'tagged strong'],
] as const)('weakened consumption defined %s a(n) %s consumption of the same reference in the same stack', (order, other) => {
  const scenario = (h: Harness) => {
    const p = h.producer(new Stack(h.app, 'P'));
    const c = h.consumer(new Stack(h.app, 'C'));
    const untagged = h.untaggedRef(p);
    const useOther = () => h.use(c, other === 'untagged' ? untagged : Stack.consumeReference(untagged, ReferenceStrength.STRONG), 'Other');

    if (order === 'after') { useOther(); }
    h.use(c, h.ref(p));
    if (order === 'before') { useOther(); }
  };
  const weakened = (mode: Mode, s: (h: Harness) => void) => synthesize(mode, s).C.template.Resources.Consumer;

  test('consumeReference(WEAK) renders the weakened resource the same as a lone produce(WEAK) consumption', () => {
    expect(weakened('consumeReference', scenario)).toEqual(weakened('produce', SCENARIOS['top-level stacks, environment-agnostic']));
  });
});

describe.each(Object.entries(SCENARIOS))('%s', (_name, scenario) => {
  test('consumeReference(WEAK) synthesizes the same as produce(WEAK)', () => {
    expect(synthesize('consumeReference', scenario)).toEqual(synthesize('produce', scenario));
  });

  test('consumeReference(WEAK) synthesizes the same as consume(WEAK)', () => {
    expect(synthesize('consumeReference', scenario)).toEqual(synthesize('consume', scenario));
  });
});
