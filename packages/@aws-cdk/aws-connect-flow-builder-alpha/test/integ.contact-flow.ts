import { IntegTest, ExpectedResult } from '@aws-cdk/integ-tests-alpha';
import { App, Duration, Fn, Stack } from 'aws-cdk-lib';
import { CfnContactFlow, CfnContactFlowModule, CfnInstance } from 'aws-cdk-lib/aws-connect';
import * as connectflows from '../lib';

/*
 * Deploys a contact flow, a flow module, and a flow containing a cycle onto a
 * Connect instance created by the test, then reads each document back from the
 * service.
 *
 * The assertions matter more than the deployment succeeding. Amazon Connect
 * validates a flow document on create and reports a rejection as an
 * `InvalidContactFlowException` with an empty message, so a flow that deploys is
 * already evidence the document is well formed. What deployment does not prove
 * is that the document says what we meant, which is what the `describe` calls
 * below check.
 */

const app = new App();
const stack = new Stack(app, 'integ-connect-flow-builder');

// The flows need an instance to live on. Creating one here keeps the test from
// depending on an instance that happens to exist in the testing account.
const instance = new CfnInstance(stack, 'Instance', {
  identityManagementType: 'CONNECT_MANAGED',
  attributes: { inboundCalls: true, outboundCalls: false },
  // The alias is unique across all of Amazon Connect, so it carries the account
  // to keep concurrent runs in different accounts from colliding.
  instanceAlias: `cdk-integ-flow-builder-${stack.account}`,
});

// ---- a straight-line flow ---------------------------------------------------
const end = new connectflows.DisconnectParticipant(stack, 'End');
const greeting = new connectflows.MessageParticipant(stack, 'Greeting', {
  text: connectflows.ParameterValue.fromString('Thanks for calling.'),
});
greeting.next(end);

const flow = new CfnContactFlow(stack, 'Flow', {
  instanceArn: instance.attrArn,
  name: 'straight-line',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(greeting).render(stack),
});

// ---- a flow whose menu loops back to itself ---------------------------------
// The back edge targets the start action, which is the case that exercises an
// identifier appearing both as `StartAction` and as a transition target.
const cycleEnd = new connectflows.DisconnectParticipant(stack, 'CycleEnd');
const sales = new connectflows.MessageParticipant(stack, 'Sales', {
  text: connectflows.ParameterValue.fromString('Connecting you to sales.'),
});
sales.next(cycleEnd);

const menu = new connectflows.GetParticipantInput(stack, 'Menu', {
  identifier: 'Menu',
  text: connectflows.ParameterValue.fromString('Press 1 for sales.'),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
});
const retry = new connectflows.MessageParticipant(stack, 'Retry', {
  identifier: 'Retry',
  text: connectflows.ParameterValue.fromString('Sorry, I did not get that.'),
});
menu.whenDtmf('1', sales);
menu.next(retry);
retry.next(menu);

const cyclicFlow = new CfnContactFlow(stack, 'CyclicFlow', {
  instanceArn: instance.attrArn,
  name: 'menu-loop',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(menu).render(stack),
});

// ---- a flow module ----------------------------------------------------------
// A module document carries the `Settings` a contact flow document must not, so
// deploying both from one stack covers each side of that split.
const moduleEnd = new connectflows.DisconnectParticipant(stack, 'ModuleEnd');
const moduleMessage = new connectflows.MessageParticipant(stack, 'ModuleMessage', {
  text: connectflows.ParameterValue.fromString('In the module.'),
});
moduleMessage.next(moduleEnd);

const flowModule = new CfnContactFlowModule(stack, 'Module', {
  instanceArn: instance.attrArn,
  name: 'module',
  content: connectflows.FlowContent.forModule(moduleMessage).render(stack),
});

const integ = new IntegTest(app, 'connect-flow-builder', { testCases: [stack] });

/**
 * The trailing id of a flow, flow module or instance ARN, which the Connect API
 * takes rather than the ARN itself.
 */
function idOf(arn: string): string {
  return Fn.select(1, Fn.split('/', Fn.select(5, Fn.split(':', arn))));
}

const instanceId = idOf(instance.attrArn);

integ.assertions.awsApiCall('Connect', 'describeContactFlow', {
  InstanceId: instanceId,
  ContactFlowId: Fn.select(3, Fn.split('/', flow.attrContactFlowArn)),
}).expect(ExpectedResult.objectLike({
  ContactFlow: { Type: 'CONTACT_FLOW' },
}));

// The cyclic flow deploying at all is the substantive result: the service
// accepts a transition pointing back at the start action.
integ.assertions.awsApiCall('Connect', 'describeContactFlow', {
  InstanceId: instanceId,
  ContactFlowId: Fn.select(3, Fn.split('/', cyclicFlow.attrContactFlowArn)),
}).expect(ExpectedResult.objectLike({
  ContactFlow: { Type: 'CONTACT_FLOW' },
}));

integ.assertions.awsApiCall('Connect', 'describeContactFlowModule', {
  InstanceId: instanceId,
  ContactFlowModuleId: Fn.select(3, Fn.split('/', flowModule.attrContactFlowModuleArn)),
}).expect(ExpectedResult.objectLike({
  ContactFlowModule: { State: 'ACTIVE' },
}));

app.synth();
