/**
 * Property (no-interference), see ../construct-references.agentprops.md
 *
 * Two locations in the same consuming stack consume the same `.ref`/`.getAtt()`.
 * One of them has its strength changed locally. Each location must then render
 * exactly like a lone consumption with that location's strength would.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Construct } from 'constructs';
import { ProductStack } from '../../../../aws-servicecatalog';
import * as cxapi from '../../../../cx-api';
import { App, CfnResource, CrossStackReferences, NestedStack, ReferenceStrength, Stack, Stage } from '../../../lib';

const { STRONG, WEAK, BOTH } = ReferenceStrength;

const ENV_A = { account: '111111111111', region: 'us-east-1' };
const ENV_OTHER_REGION = { account: '111111111111', region: 'eu-west-1' };

/** Builds the stacks; returns where the producer and the consuming locations go. */
type Topology = (app: App) => { producerScope: Construct; consumerScope: Construct };

const TOPOLOGIES = {
  'same environment': (app) => ({
    producerScope: new Stack(app, 'P'),
    consumerScope: new Stack(app, 'C'),
  }),
  'cross-region': (app) => ({
    producerScope: new Stack(app, 'P', { env: ENV_A }),
    consumerScope: new Stack(app, 'C', { env: ENV_OTHER_REGION }),
  }),
  'consuming stack is a nested stack': (app) => ({
    producerScope: new Stack(app, 'P'),
    consumerScope: new NestedStack(new Stack(app, 'C'), 'Nested'),
  }),
  'consuming stack is a ProductStack': (app) => {
    const parent = new Stack(app, 'P');
    return { producerScope: parent, consumerScope: new ProductStack(parent, 'Product') };
  },
} satisfies Record<string, Topology>;

type Kind = 'ref' | 'getAtt';

/** A way to locally set the strength of one consumption location; returns the consuming resource. */
type Mechanism = (scope: Construct, id: string, value: string, strength: ReferenceStrength) => CfnResource;

const MECHANISMS: Record<string, Mechanism> = {
  'Stack.consumeReference()': (scope, id, value, strength) =>
    consume(scope, id, Stack.consumeReference(value, strength)),

  'consume() on the consuming resource': (scope, id, value, strength) => {
    const resource = consume(scope, id, value);
    CrossStackReferences.of(resource).consume(strength);
    return resource;
  },

  'consume() on a construct around the consuming resource': (scope, id, value, strength) => {
    const wrapper = new Construct(scope, id);
    CrossStackReferences.of(wrapper).consume(strength);
    return consume(wrapper, 'Resource', value);
  },
};

function consume(scope: Construct, id: string, value: string, extraProps: Record<string, string> = {}): CfnResource {
  return new CfnResource(scope, id, { type: 'Test::Consumer', properties: { Value: value, ...extraProps } });
}

function setup(topology: Topology, kind: Kind, defaultStrength: ReferenceStrength) {
  const app = new App({ context: { [cxapi.DEFAULT_CROSS_STACK_REFERENCES]: defaultStrength } });
  const { producerScope, consumerScope } = topology(app);
  const producer = new CfnResource(producerScope, 'Producer', { type: 'Test::Producer' });
  const value = kind === 'ref' ? producer.ref : producer.getAtt('Attr').toString();
  return { app, consumerScope, value };
}

/**
 * The synthesized properties of a consuming resource, as they appear in the template file
 *
 * Not `stack.resolve()`: that resolves in the scope of the stack, which cannot tell two consumers apart.
 */
function rendered(app: App, resource: CfnResource): any {
  app.synth();
  const stack = Stack.of(resource);
  const template = JSON.parse(fs.readFileSync(path.join(Stage.of(stack)!.outdir, stack.templateFile), 'utf-8'));
  return template.Resources[stack.resolve(resource.logicalId)].Properties;
}

/** Oracle: how a lone consumption renders when the entire app uses the given strength. */
function loneConsumption(topology: Topology, kind: Kind, strength: ReferenceStrength) {
  const { app, consumerScope, value } = setup(topology, kind, strength);
  return rendered(app, consume(consumerScope, 'Lone', value)).Value;
}

describe.each([
  ['same environment', 'getAtt', STRONG, WEAK],
  ['same environment', 'getAtt', STRONG, BOTH],
  ['same environment', 'getAtt', WEAK, STRONG],
  ['same environment', 'ref', STRONG, WEAK],
  ['cross-region', 'getAtt', STRONG, WEAK],
  ['cross-region', 'getAtt', WEAK, STRONG],
  ['consuming stack is a nested stack', 'getAtt', STRONG, WEAK],
  ['consuming stack is a nested stack', 'ref', WEAK, STRONG],
  ['consuming stack is a ProductStack', 'getAtt', STRONG, WEAK],
  ['consuming stack is a ProductStack', 'ref', WEAK, STRONG],
] as const)('%s, %s, stack default %s, one location changed to %s', (topologyName, kind, defaultStrength, localStrength) => {
  const topology = TOPOLOGIES[topologyName];

  describe.each(Object.entries(MECHANISMS))('using %s', (_name, mechanism) => {
    test.each(['before', 'after'] as const)('changed location defined %s the unchanged one', (order) => {
      const { app, consumerScope, value } = setup(topology, kind, defaultStrength);

      const unchangedBefore = order === 'after' ? consume(consumerScope, 'Unchanged', value) : undefined;
      const changed = mechanism(consumerScope, 'Changed', value, localStrength);
      const unchanged = unchangedBefore ?? consume(consumerScope, 'Unchanged', value);

      expect({
        changed: rendered(app, changed).Value,
        unchanged: rendered(app, unchanged).Value,
      }).toEqual({
        changed: loneConsumption(topology, kind, localStrength),
        unchanged: loneConsumption(topology, kind, defaultStrength),
      });
    });
  });
});

test.each(['before', 'after'] as const)('two properties of one resource: the tagged property comes %s the untagged one', (order) => {
  const topology = TOPOLOGIES['same environment'];
  const { app, consumerScope, value } = setup(topology, 'getAtt', STRONG);
  const tagged = Stack.consumeReference(value, WEAK);

  // 'Value' is rendered before 'ZOther'
  const resource = order === 'before'
    ? consume(consumerScope, 'Consumer', tagged, { ZOther: value })
    : consume(consumerScope, 'Consumer', value, { ZOther: tagged });
  const props = rendered(app, resource);

  expect({
    tagged: order === 'before' ? props.Value : props.ZOther,
    untagged: order === 'before' ? props.ZOther : props.Value,
  }).toEqual({
    tagged: loneConsumption(topology, 'getAtt', WEAK),
    untagged: loneConsumption(topology, 'getAtt', STRONG),
  });
});

test.each([
  [STRONG, WEAK],
  [WEAK, STRONG],
] as const)('two locations both changed locally, first to %s and second to %s', (first, second) => {
  const topology = TOPOLOGIES['same environment'];
  // The stack default is the opposite of the first location, so neither location can inherit its way to the right answer
  const { app, consumerScope, value } = setup(topology, 'getAtt', second);

  const a = consume(consumerScope, 'First', Stack.consumeReference(value, first));
  const b = consume(consumerScope, 'Second', Stack.consumeReference(value, second));

  expect({
    first: rendered(app, a).Value,
    second: rendered(app, b).Value,
  }).toEqual({
    first: loneConsumption(topology, 'getAtt', first),
    second: loneConsumption(topology, 'getAtt', second),
  });
});
