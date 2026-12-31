import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { App, Duration, Stack } from 'aws-cdk-lib';
import { CfnContactFlow } from 'aws-cdk-lib/aws-connect';
import { actionIndex, ConnectAssertions, flowIdOf, idOf, testInstance } from './integ-helpers';
import * as connectflows from '../lib';

/*
 * Flow control and contact data: branching on input, values and percentages,
 * looping, waiting, and setting contact attributes, flow attributes, tags and
 * contact fields. Needs no resources other than the instance.
 */

const app = new App();
const stack = new Stack(app, 'integ-connect-flow-control-and-data');
const instance = testInstance(stack, 'flow-control');
const P = connectflows.ParameterValue;
const say = (id: string, text: string) => new connectflows.MessageParticipant(stack, id, {
  message: connectflows.Message.text(P.fromString(text)),
});

const end = new connectflows.DisconnectParticipant(stack, 'End');

// Contact data: attributes, flow attributes, tags and contact fields.
const setAttributes = new connectflows.UpdateContactAttributes(stack, 'SetAttributes', {
  attributes: { tier: P.fromString('gold'), source: P.fromJsonPath('$.Channel') },
});
const setFlowAttributes = new connectflows.UpdateFlowAttributes(stack, 'SetFlowAttributes', {
  attributes: { step: P.fromString('menu') },
});
const tag = new connectflows.TagContact(stack, 'Tag', { tags: { department: P.fromString('sales') } });
const untag = new connectflows.UntagContact(stack, 'Untag', { tagKeys: [P.fromString('department')] });
const label = new connectflows.UpdateContactData(stack, 'Label', { name: P.fromString('Integration test') });

// Branching: on a value, then a percentage split, then a key press with a retry loop.
const vip = say('Vip', 'Welcome back.');
const check = new connectflows.Compare(stack, 'CheckTier', { comparisonValue: P.fromJsonPath('$.Attributes.tier') });
const split = new connectflows.DistributeByPercentage(stack, 'Split');
const menu = new connectflows.GetParticipantInput(stack, 'Menu', {
  message: connectflows.Message.text(P.fromString('Press 1 to continue.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
});
const retry = say('Retry', 'Sorry, I did not get that.');
const retryLimit = new connectflows.Loop(stack, 'RetryLimit', { loopCount: 2 });
const pause = new connectflows.Wait(stack, 'Pause', { timeLimit: connectflows.DurationValue.of(Duration.seconds(60)) });
const card = new connectflows.GetParticipantInput(stack, 'Card', {
  message: connectflows.Message.text(P.fromString('Enter your account number, then press pound.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(10)),
  storeInput: true,
  validation: connectflows.ParticipantInputValidation.maximumLength(8),
  inputTerminationSequence: '#',
});

setAttributes.next(setFlowAttributes);
setFlowAttributes.next(tag);
tag.next(untag);
untag.next(label);
label.next(check);
check.when(connectflows.Condition.isEqualTo('gold'), vip);
check.next(split);
vip.next(split);
split.addBranch(50, menu);
split.next(menu);
menu.whenDtmf('1', pause);
menu.next(retry);
retry.next(retryLimit);
retryLimit.whenLooping(menu);
retryLimit.whenDoneLooping(end);
retryLimit.next(end);
pause.whenWaitCompleted(card);
pause.next(card);
card.next(end);

const content = connectflows.FlowContent.forFlow(setAttributes).render();
const flow = new CfnContactFlow(stack, 'Flow', {
  instanceArn: instance.attrArn,
  name: 'control-and-data',
  type: 'CONTACT_FLOW',
  content,
});

const integ = new IntegTest(app, 'connect-flow-control-and-data', { testCases: [stack] });
const at = (identifier: string) => `ContactFlow.Content.Actions.${actionIndex(stack, content, identifier)}`;

new ConnectAssertions(integ).paths('describeContactFlow', {
  InstanceId: idOf(instance.attrArn),
  ContactFlowId: flowIdOf(flow.attrContactFlowArn),
}, {
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^SetAttributes$',
  [`${at('SetAttributes')}.Parameters.Attributes.tier`]: '^gold$',
  [`${at('SetFlowAttributes')}.Parameters.FlowAttributes.step.Value`]: '^menu$',
  [`${at('Tag')}.Parameters.Tags.department`]: '^sales$',
  [`${at('Label')}.Parameters.Name`]: '^Integration test$',
  [`${at('CheckTier')}.Transitions.Conditions.0.NextAction`]: '^Vip$',
  [`${at('Split')}.Transitions.Conditions.0.NextAction`]: '^Menu$',
  [`${at('Menu')}.Transitions.Conditions.0.NextAction`]: '^Pause$',
  [`${at('RetryLimit')}.Type`]: '^Loop$',
  [`${at('Pause')}.Type`]: '^Wait$',
  [`${at('Card')}.Parameters.StoreInput`]: '^True$',
});

app.synth();
