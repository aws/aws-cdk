import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { App, Duration, Stack } from 'aws-cdk-lib';
import { CfnContactFlow, CfnContactFlowModule, CfnIntegrationAssociation } from 'aws-cdk-lib/aws-connect';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { actionIndex, ConnectAssertions, flowIdOf, idOf, testInstance } from './integ-helpers';
import * as connectflows from '../lib';

/*
 * Flows that refer to other resources defined in the same app: a Lambda function
 * (through LambdaFunctionValue.fromFunction), a flow module (FlowModuleValue),
 * another contact flow (ContactFlowValue) and a customer queue flow run as an
 * event hook. Creates the function and associates it with the instance, which
 * Amazon Connect Customer requires before a flow can invoke it.
 */

const app = new App();
const stack = new Stack(app, 'integ-connect-flow-lambda-and-modules');
const instance = testInstance(stack, 'flow-lambda');
const P = connectflows.ParameterValue;
const say = (id: string, text: string) => new connectflows.MessageParticipant(stack, id, {
  message: connectflows.Message.text(P.fromString(text)),
});

// ---- the Lambda function and its association with the instance -------------
const fn = new lambda.Function(stack, 'LookUp', {
  runtime: lambda.Runtime.NODEJS_24_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async () => ({ tier: "gold" });'),
});
fn.addPermission('InvokedByConnect', {
  principal: new iam.ServicePrincipal('connect.amazonaws.com'),
  sourceArn: instance.attrArn,
  sourceAccount: stack.account,
});
const association = new CfnIntegrationAssociation(stack, 'LookUpAssociation', {
  instanceId: instance.attrArn,
  integrationType: 'LAMBDA_FUNCTION',
  integrationArn: fn.functionArn,
});

// ---- a flow module ---------------------------------------------------------
const moduleMessage = say('ModuleGreeting', 'Hello from the module.');
const moduleReturn = new connectflows.EndFlowModuleExecution(stack, 'ModuleReturn');
moduleMessage.next(moduleReturn);
const flowModule = new CfnContactFlowModule(stack, 'Module', {
  instanceArn: instance.attrArn,
  name: 'greeting-module',
  content: connectflows.FlowContent.forModule(moduleMessage).render(),
});

// ---- the flows another flow transfers to or runs as a hook ----------------
const targetEnd = new connectflows.DisconnectParticipant(stack, 'TargetEnd');
const targetMessage = say('TargetMessage', 'You have been transferred.');
targetMessage.next(targetEnd);
const target = new CfnContactFlow(stack, 'Target', {
  instanceArn: instance.attrArn,
  name: 'transfer-target',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(targetMessage).render(),
});

const holdStop = new connectflows.EndFlowExecution(stack, 'HoldStop');
const hold = new connectflows.MessageParticipantIteratively(stack, 'Hold', {
  messages: [connectflows.IterativeMessage.text(P.fromString('Please hold.'))],
});
hold.next(holdStop);
const queueFlow = new CfnContactFlow(stack, 'QueueFlow', {
  instanceArn: instance.attrArn,
  name: 'hold-music',
  type: 'CUSTOMER_QUEUE',
  content: connectflows.FlowContent.forFlow(hold).render(),
});

// ---- the main flow ---------------------------------------------------------
const end = new connectflows.DisconnectParticipant(stack, 'End');
const failed = say('Failed', 'Sorry, something went wrong.');
failed.next(end);

const lookUp = new connectflows.InvokeLambdaFunction(stack, 'InvokeLookUp', {
  lambdaFunction: connectflows.LambdaFunctionValue.fromFunction(fn),
  invocationTimeLimit: connectflows.DurationValue.of(Duration.seconds(3)),
  invocationAttributes: { channel: P.fromJsonPath('$.Channel') },
});
const hooks = new connectflows.UpdateContactEventHooks(stack, 'SetHooks', {
  hooks: [connectflows.ContactEventHook.customerQueue(connectflows.ContactFlowValue.fromContactFlow(queueFlow))],
});
const invokeModule = new connectflows.InvokeFlowModule(stack, 'InvokeModule', {
  flowModule: connectflows.FlowModuleValue.fromFlowModule(flowModule),
});
const transfer = new connectflows.TransferToFlow(stack, 'Transfer', {
  contactFlow: connectflows.ContactFlowValue.fromContactFlow(target),
});

lookUp.next(hooks);
lookUp.addErrorTransition(connectflows.ActionErrorType.NO_MATCHING_ERROR, failed);
hooks.next(invokeModule);
invokeModule.whenSuccess(transfer);
invokeModule.whenError(failed);
invokeModule.next(failed);
transfer.next(failed);

const mainContent = connectflows.FlowContent.forFlow(lookUp).render();
const main = new CfnContactFlow(stack, 'Main', {
  instanceArn: instance.attrArn,
  name: 'lambda-and-modules',
  type: 'CONTACT_FLOW',
  content: mainContent,
});
// Amazon Connect Customer checks at create time that the function is associated.
main.node.addDependency(association);

const integ = new IntegTest(app, 'connect-flow-lambda-and-modules', { testCases: [stack] });
const instanceId = idOf(instance.attrArn);
const at = (identifier: string) => `ContactFlow.Content.Actions.${actionIndex(stack, mainContent, identifier)}`;

const assertions = new ConnectAssertions(integ);
assertions.paths('describeContactFlow', { InstanceId: instanceId, ContactFlowId: flowIdOf(main.attrContactFlowArn) }, {
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^InvokeLookUp$',
  [`${at('InvokeLookUp')}.Parameters.LambdaFunctionARN`]: ':function:',
  [`${at('SetHooks')}.Parameters.EventHooks.CustomerQueue`]: '/contact-flow/',
  [`${at('InvokeModule')}.Parameters.FlowModuleId`]: '/flow-module/',
  [`${at('InvokeModule')}.Transitions.Conditions.0.NextAction`]: '^Transfer$',
  [`${at('Transfer')}.Parameters.ContactFlowId`]: '/contact-flow/',
});
assertions.paths('describeContactFlowModule', {
  InstanceId: instanceId,
  ContactFlowModuleId: flowIdOf(flowModule.attrContactFlowModuleArn),
}, {
  'ContactFlowModule.Content.StartAction': '^ModuleGreeting$',
  'ContactFlowModule.Content.Actions.1.Type': '^EndFlowModuleExecution$',
});

app.synth();
