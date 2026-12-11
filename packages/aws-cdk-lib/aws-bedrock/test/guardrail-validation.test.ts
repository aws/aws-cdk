import { AssemblyValidationReport } from '../../assertions/lib/helpers-internal';
import * as cdk from '../../core';
import * as bedrock from '../lib';

let restoreSuppressions: () => void;
beforeAll(() => { restoreSuppressions = AssemblyValidationReport.disableTestSuppressions(); });
afterAll(() => { restoreSuppressions?.(); });

function validateGuardrail(topicsConfig: bedrock.CfnGuardrail.TopicConfigProperty[], tierName?: string) {
  const app = new cdk.App({ postCliContext: AssemblyValidationReport.APP_CONTEXT });
  const stack = new cdk.Stack(app, 'Stack');
  new bedrock.CfnGuardrail(stack, 'Guardrail', {
    name: 'test-guardrail',
    blockedInputMessaging: 'Blocked input',
    blockedOutputsMessaging: 'Blocked output',
    topicPolicyConfig: { topicsConfig, ...(tierName ? { topicsTierConfig: { tierName } } : {}) },
  });
  return AssemblyValidationReport.fromApp(app);
}

test('CfnGuardrail validates topic definition length per tier', () => {
  validateGuardrail([{ name: 'long-topic', definition: 'a'.repeat(201), type: 'DENY' }])
    .hasViolation({ ruleName: 'CDK-Bedrock-001' });
  validateGuardrail([{ name: 'long-classic', definition: 'a'.repeat(201), type: 'DENY' }], 'CLASSIC')
    .hasViolation({ ruleName: 'CDK-Bedrock-001' });
  validateGuardrail([{ name: 'ok-classic', definition: 'a'.repeat(200), type: 'DENY' }])
    .hasNoViolation();
  validateGuardrail([
    { name: 'std-201', definition: 'a'.repeat(201), type: 'DENY' },
    { name: 'std-1000', definition: 'b'.repeat(1000), type: 'DENY' },
  ], 'STANDARD').hasNoViolation();
  validateGuardrail([{ name: 'n'.repeat(101), definition: 'ok', type: 'DENY' }])
    .hasViolation({ ruleName: 'F3033' });
  validateGuardrail([{ name: 'over-max', definition: 'a'.repeat(1001), type: 'DENY' }], 'STANDARD')
    .hasViolation({ ruleName: 'F3033' });
});
