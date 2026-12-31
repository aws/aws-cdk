import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../lib';
import {
  ActionErrorType,
  AgentValue,
  ContactEventHook,
  ContactFlowValue,
  ContactRoutingBehavior,
  DequeueContactAndTransferToQueue,
  DisconnectParticipant,
  DistributeByPercentage,
  DurationValue,
  FlowContent,
  Message,
  MessageParticipant,
  ParameterValue,
  QueueReference,
  QueueValue,
  RoutingCriteria,
  RoutingExpression,
  UpdateContactEventHooks,
  UpdateContactRoutingBehavior,
  UpdateContactRoutingCriteria,
} from '../../lib';

const QUEUE_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/queue/22222222-2222-2222-2222-222222222222';
const FLOW_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/contact-flow/33333333-3333-3333-3333-333333333333';
const AGENT_ARN = 'arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/agent/44444444-4444-4444-4444-444444444444';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
  return content.Actions[0];
}

describe('UpdateContactRoutingBehavior', () => {
  test('renders a queue priority as a string, and needs no error transition', () => {
    const jump = new UpdateContactRoutingBehavior(stack, 'Jump', {
      identifier: 'Jump',
      routingBehavior: ContactRoutingBehavior.queuePriority(1),
    });
    jump.next(end);

    expect(renderAction(jump)).toEqual({
      Identifier: 'Jump',
      Type: 'UpdateContactRoutingBehavior',
      Parameters: { QueuePriority: '1' },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [],
      },
    });
  });

  test('renders a queue time adjustment, which may push the contact back', () => {
    const back = new UpdateContactRoutingBehavior(stack, 'Back', {
      routingBehavior: ContactRoutingBehavior.adjustQueueTimeSeconds(-60),
    });
    back.next(end);

    expect(renderAction(back).Parameters).toEqual({ QueueTimeAdjustmentSeconds: '-60' });
  });

  test('renders an agent hierarchy proficiency', () => {
    const prefer = new UpdateContactRoutingBehavior(stack, 'Prefer', {
      routingBehavior: ContactRoutingBehavior.agentHierarchyProficiency({
        agentHierarchy: ParameterValue.fromString('55555555-5555-5555-5555-555555555555'),
        expiration: DurationValue.of(Duration.minutes(5)),
      }),
    });
    prefer.next(end);

    expect(renderAction(prefer).Parameters).toEqual({
      RoutingProficiencies: {
        AgentHierarchyProficiency: {
          AgentHierarchy: '55555555-5555-5555-5555-555555555555',
          ExpirationSeconds: '300',
        },
      },
    });
    // Only a proficiency can fail, and the service rejects the flow unless that
    // failure has somewhere to go.
    expect(renderAction(prefer).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('DequeueContactAndTransferToQueue', () => {
  test('renders the target queue and both required errors', () => {
    const overflow = new DequeueContactAndTransferToQueue(stack, 'Overflow', {
      identifier: 'Overflow',
      targetQueue: QueueReference.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    overflow.next(end);

    expect(renderAction(overflow)).toEqual({
      Identifier: 'Overflow',
      Type: 'DequeueContactAndTransferToQueue',
      Parameters: { QueueId: QUEUE_ARN },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [
          { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
          { NextAction: 'Disconnect', ErrorType: 'QueueAtCapacity' },
        ],
      },
    });
  });

  test('transfers into an agent queue', () => {
    const toAgent = new DequeueContactAndTransferToQueue(stack, 'ToAgent', {
      targetQueue: QueueReference.fromAgent(AgentValue.fromString(AGENT_ARN)),
    });
    toAgent.next(end);

    expect(renderAction(toAgent).Parameters).toEqual({ AgentId: AGENT_ARN });
  });

  test('an explicit error transition wins over the fall-through', () => {
    const full = new MessageParticipant(stack, 'Full', {
      identifier: 'Full',
      message: Message.text(ParameterValue.fromString('That queue is full.')),
    });
    full.next(end);

    const overflow = new DequeueContactAndTransferToQueue(stack, 'Overflow', {
      targetQueue: QueueReference.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    overflow.addErrorTransition(ActionErrorType.QUEUE_AT_CAPACITY, full);
    overflow.next(end);

    expect(renderAction(overflow).Transitions.Errors).toEqual([
      { NextAction: 'Full', ErrorType: 'QueueAtCapacity' },
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });
});

describe('UpdateContactEventHooks', () => {
  test('renders every event in one map', () => {
    const hooks = new UpdateContactEventHooks(stack, 'Hooks', {
      identifier: 'Hooks',
      hooks: [
        ContactEventHook.customerQueue(ContactFlowValue.fromString(FLOW_ARN)),
        ContactEventHook.customerWhisper(ContactFlowValue.fromJsonPath('$.Attributes.whisperFlow')),
      ],
    });
    hooks.next(end);

    expect(renderAction(hooks)).toEqual({
      Identifier: 'Hooks',
      Type: 'UpdateContactEventHooks',
      Parameters: {
        EventHooks: {
          CustomerQueue: FLOW_ARN,
          CustomerWhisper: '$.Attributes.whisperFlow',
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  const factories: Array<[string, (flow: ContactFlowValue) => ContactEventHook, string]> = [
    ['agentHold', ContactEventHook.agentHold, 'AgentHold'],
    ['agentWhisper', ContactEventHook.agentWhisper, 'AgentWhisper'],
    ['customerHold', ContactEventHook.customerHold, 'CustomerHold'],
    ['customerRemaining', ContactEventHook.customerRemaining, 'CustomerRemaining'],
    ['defaultAgentUi', ContactEventHook.defaultAgentUi, 'DefaultAgentUI'],
    ['disconnectAgentUi', ContactEventHook.disconnectAgentUi, 'DisconnectAgentUI'],
    ['pauseContact', ContactEventHook.pauseContact, 'PauseContact'],
    ['resumeContact', ContactEventHook.resumeContact, 'ResumeContact'],
  ];

  test.each(factories)('%s renders the %s event', (_name, factory, event) => {
    const hooks = new UpdateContactEventHooks(stack, 'Hooks', {
      hooks: [factory(ContactFlowValue.fromString(FLOW_ARN))],
    });
    hooks.next(end);

    expect(renderAction(hooks).Parameters.EventHooks).toEqual({ [event]: FLOW_ARN });
  });

  test('fails when one event is set twice', () => {
    expect(() => new UpdateContactEventHooks(stack, 'Hooks', {
      hooks: [
        ContactEventHook.customerQueue(ContactFlowValue.fromString(FLOW_ARN)),
        ContactEventHook.customerQueue(ContactFlowValue.fromJsonPath('$.Attributes.other')),
      ],
    })).toThrow(/hooks sets the CustomerQueue event twice/);
  });

  test('an empty hook list clears nothing and is left to the service', () => {
    const hooks = new UpdateContactEventHooks(stack, 'Hooks', { hooks: [] });
    hooks.next(end);

    expect(renderAction(hooks).Parameters).toEqual({ EventHooks: {} });
  });
});

describe('DistributeByPercentage', () => {
  test('turns each share into a bound on the number the service draws', () => {
    const first = new MessageParticipant(stack, 'First', {
      identifier: 'First',
      message: Message.text(ParameterValue.fromString('You are in the first group.')),
    });
    first.next(end);
    const second = new MessageParticipant(stack, 'Second', {
      identifier: 'Second',
      message: Message.text(ParameterValue.fromString('You are in the second group.')),
    });
    second.next(end);

    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    split.addBranch(10, first);
    split.addBranch(15, second);
    split.next(end);

    expect(renderAction(split)).toEqual({
      Identifier: 'Split',
      Type: 'DistributeByPercentage',
      Parameters: {},
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [
          { NextAction: 'First', Condition: { Operator: 'NumberLessThan', Operands: ['11'] } },
          { NextAction: 'Second', Condition: { Operator: 'NumberLessThan', Operands: ['26'] } },
        ],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingCondition' }],
      },
    });
  });

  test('99 per cent in one branch is allowed', () => {
    const split = new DistributeByPercentage(stack, 'Split');
    split.addBranch(99, end);
    split.next(end);

    expect(renderAction(split).Transitions.Conditions).toEqual([
      { NextAction: 'Disconnect', Condition: { Operator: 'NumberLessThan', Operands: ['100'] } },
    ]);
  });
});

describe('UpdateContactRoutingCriteria', () => {
  test('renders a proficiency step with its expiry', () => {
    const criteria = new UpdateContactRoutingCriteria(stack, 'Criteria', {
      identifier: 'Criteria',
      routingCriteria: RoutingCriteria.fromSteps([
        {
          expression: RoutingExpression.proficiencyAtLeast({ name: 'Language', value: 'French', level: 4 }),
          expiry: DurationValue.of(Duration.minutes(1)),
        },
      ]),
    });
    criteria.next(end);

    expect(renderAction(criteria)).toEqual({
      Identifier: 'Criteria',
      Type: 'UpdateContactRoutingCriteria',
      Parameters: {
        RoutingCriteria: {
          Steps: [
            {
              Expression: {
                AttributeCondition: {
                  Name: 'Language',
                  Value: 'French',
                  ProficiencyLevel: 4,
                  ComparisonOperator: 'NumberGreaterOrEqualTo',
                },
              },
              Expiry: { DurationInSeconds: 60 },
            },
          ],
        },
      },
      Transitions: {
        NextAction: 'Disconnect',
        Conditions: [],
        Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
      },
    });
  });

  test('a step with no expiry is emitted without one', () => {
    const criteria = new UpdateContactRoutingCriteria(stack, 'Criteria', {
      routingCriteria: RoutingCriteria.fromSteps([
        { expression: RoutingExpression.proficiencyAtLeast({ name: 'Language', value: 'French', level: 2.5 }) },
      ]),
    });
    criteria.next(end);

    expect(renderAction(criteria).Parameters.RoutingCriteria.Steps[0]).toEqual({
      Expression: {
        AttributeCondition: {
          Name: 'Language',
          Value: 'French',
          ProficiencyLevel: 2.5,
          ComparisonOperator: 'NumberGreaterOrEqualTo',
        },
      },
    });
  });

  test('renders an and-expression and an agent match', () => {
    const criteria = new UpdateContactRoutingCriteria(stack, 'Criteria', {
      routingCriteria: RoutingCriteria.fromSteps([
        {
          expression: RoutingExpression.allOf([
            RoutingExpression.proficiencyAtLeast({ name: 'Language', value: 'French', level: 3 }),
            RoutingExpression.matchingAgents([AgentValue.fromJsonPath('$.Attributes.lastAgent')]),
          ]),
          expiry: DurationValue.of(Duration.seconds(30)),
        },
      ]),
    });
    criteria.next(end);

    expect(renderAction(criteria).Parameters.RoutingCriteria.Steps[0].Expression).toEqual({
      AndExpression: [
        {
          AttributeCondition: {
            Name: 'Language',
            Value: 'French',
            ProficiencyLevel: 3,
            ComparisonOperator: 'NumberGreaterOrEqualTo',
          },
        },
        {
          AttributeCondition: {
            ComparisonOperator: 'Match',
            MatchCriteria: { AgentsCriteria: { AgentIds: ['$.Attributes.lastAgent'] } },
          },
        },
      ],
    });
  });

  test('criteria can be carried in from another flow', () => {
    const criteria = new UpdateContactRoutingCriteria(stack, 'Criteria', {
      routingCriteria: RoutingCriteria.fromValue(ParameterValue.fromJsonPath('$.Attributes.criteria')),
    });
    criteria.next(end);

    expect(renderAction(criteria).Parameters).toEqual({ RoutingCriteria: '$.Attributes.criteria' });
  });
});

describe('the routing block end to end', () => {
  test('a customer queue flow can requeue, reprioritise and re-criteria a contact', () => {
    const overflow = new DequeueContactAndTransferToQueue(stack, 'Overflow', {
      identifier: 'Overflow',
      targetQueue: QueueReference.fromQueue(QueueValue.fromString(QUEUE_ARN)),
    });
    overflow.next(end);

    const widen = new UpdateContactRoutingCriteria(stack, 'Widen', {
      identifier: 'Widen',
      routingCriteria: RoutingCriteria.fromSteps([
        { expression: RoutingExpression.proficiencyAtLeast({ name: 'Language', value: 'French', level: 1 }) },
      ]),
    });
    widen.next(overflow);

    const jump = new UpdateContactRoutingBehavior(stack, 'Jump', {
      identifier: 'Jump',
      routingBehavior: ContactRoutingBehavior.queuePriority(1),
    });
    jump.next(widen);

    const split = new DistributeByPercentage(stack, 'Split', { identifier: 'Split' });
    split.addBranch(20, jump);
    split.next(widen);

    const content = JSON.parse(stack.resolve(FlowContent.forFlow(split).render()));
    expect(content.StartAction).toEqual('Split');
    expect(content.Actions.map((a: any) => a.Type).sort()).toEqual([
      'DequeueContactAndTransferToQueue',
      'DisconnectParticipant',
      'DistributeByPercentage',
      'UpdateContactRoutingBehavior',
      'UpdateContactRoutingCriteria',
    ]);
  });
});
