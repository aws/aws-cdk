import type { IApiCall } from '@aws-cdk/integ-tests-alpha';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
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
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling.')),
});
greeting.next(end);

const flow = new CfnContactFlow(stack, 'Flow', {
  instanceArn: instance.attrArn,
  name: 'straight-line',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(greeting).render(),
});

// ---- a flow whose menu loops back to itself ---------------------------------
// The back edge targets the start action, which is the case that exercises an
// identifier appearing both as `StartAction` and as a transition target.
const cycleEnd = new connectflows.DisconnectParticipant(stack, 'CycleEnd');
const sales = new connectflows.MessageParticipant(stack, 'Sales', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Connecting you to sales.')),
});
sales.next(cycleEnd);

const menu = new connectflows.GetParticipantInput(stack, 'Menu', {
  identifier: 'Menu',
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Press 1 for sales.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
});
const retry = new connectflows.MessageParticipant(stack, 'Retry', {
  identifier: 'Retry',
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Sorry, I did not get that.')),
});
menu.whenDtmf('1', sales);
menu.next(retry);
retry.next(menu);

const cyclicFlow = new CfnContactFlow(stack, 'CyclicFlow', {
  instanceArn: instance.attrArn,
  name: 'menu-loop',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(menu).render(),
});

// ---- a flow module ----------------------------------------------------------
// A module document carries the `Settings` a contact flow document must not, so
// deploying both from one stack covers each side of that split.
const moduleEnd = new connectflows.DisconnectParticipant(stack, 'ModuleEnd');
const moduleMessage = new connectflows.MessageParticipant(stack, 'ModuleMessage', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('In the module.')),
});
moduleMessage.next(moduleEnd);

const flowModule = new CfnContactFlowModule(stack, 'Module', {
  instanceArn: instance.attrArn,
  name: 'module',
  content: connectflows.FlowContent.forModule(moduleMessage).render(),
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

/** The last assertion added, so that the next one runs after it. */
let previous: IApiCall | undefined;

/**
 * Assert that the value at each of `checks`' paths in the response of `api`
 * matches its pattern.
 *
 * One API call per path keeps each assertion's response small: the whole
 * response carries the flow content, which exceeds what a custom resource can
 * return. The calls run one after another, because Amazon Connect Customer
 * throttles describe calls made all at once.
 */
function assertPaths(api: string, parameters: { [key: string]: unknown }, checks: { [path: string]: string }): void {
  for (const [path, expected] of Object.entries(checks)) {
    const call = integ.assertions.awsApiCall('Connect', api, parameters)
      .assertAtPath(path, ExpectedResult.stringLikeRegexp(expected));
    previous?.next(call);
    previous = call;
  }
}

assertPaths('describeContactFlow', {
  InstanceId: instanceId,
  ContactFlowId: Fn.select(3, Fn.split('/', flow.attrContactFlowArn)),
}, {
  'ContactFlow.Name': '^straight-line$',
  'ContactFlow.Type': '^CONTACT_FLOW$',
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^Greeting$',
  'ContactFlow.Content.Actions.0.Type': '^MessageParticipant$',
  'ContactFlow.Content.Actions.0.Parameters.Text': '^Thanks for calling\\.$',
  'ContactFlow.Content.Actions.0.Transitions.NextAction': '^End$',
  'ContactFlow.Content.Actions.1.Type': '^DisconnectParticipant$',
});

// The cyclic flow deploying at all is the substantive result: the service
// accepts a transition pointing back at the start action.
assertPaths('describeContactFlow', {
  InstanceId: instanceId,
  ContactFlowId: Fn.select(3, Fn.split('/', cyclicFlow.attrContactFlowArn)),
}, {
  'ContactFlow.Name': '^menu-loop$',
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^Menu$',
  'ContactFlow.Content.Actions.0.Transitions.Conditions.0.Condition.Operator': '^Equals$',
  'ContactFlow.Content.Actions.0.Transitions.Conditions.0.NextAction': '^Sales$',
  'ContactFlow.Content.Actions.0.Transitions.NextAction': '^Retry$',
  'ContactFlow.Content.Actions.1.Transitions.NextAction': '^Menu$',
});

assertPaths('describeContactFlowModule', {
  InstanceId: instanceId,
  ContactFlowModuleId: Fn.select(3, Fn.split('/', flowModule.attrContactFlowModuleArn)),
}, {
  'ContactFlowModule.Name': '^module$',
  // Modules report their state in lower case.
  'ContactFlowModule.State': '^(ACTIVE|active)$',
  'ContactFlowModule.Content.StartAction': '^ModuleMessage$',
  'ContactFlowModule.Content.Settings.Transitions.0.ReferenceName': '^Success$',
  'ContactFlowModule.Content.Settings.Transitions.1.ReferenceName': '^Error$',
});

app.synth();
