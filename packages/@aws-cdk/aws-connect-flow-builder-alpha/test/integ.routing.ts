import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { App, Duration, Stack } from 'aws-cdk-lib';
import { CfnContactFlow, CfnHoursOfOperation, CfnQueue } from 'aws-cdk-lib/aws-connect';
import { actionIndex, ConnectAssertions, flowIdOf, idOf, testInstance } from './integ-helpers';
import * as connectflows from '../lib';

/*
 * Routing: setting the target queue and its priority, branching on hours of
 * operation and on queue metrics, offering a callback, and transferring to the
 * queue; plus a customer queue flow that plays messages while the contact waits.
 * Creates an hours of operation and a queue for the flows to route to.
 */

const app = new App();
const stack = new Stack(app, 'integ-connect-flow-routing');
const instance = testInstance(stack, 'flow-routing');
const P = connectflows.ParameterValue;
const say = (id: string, text: string) => new connectflows.MessageParticipant(stack, id, {
  message: connectflows.Message.text(P.fromString(text)),
});

const hoursOfOperation = new CfnHoursOfOperation(stack, 'Hours', {
  instanceArn: instance.attrArn,
  name: 'always-open',
  timeZone: 'UTC',
  config: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map((day) => ({
    day,
    startTime: { hours: 0, minutes: 0 },
    endTime: { hours: 23, minutes: 59 },
  })),
});
const queue = new CfnQueue(stack, 'Queue', {
  instanceArn: instance.attrArn,
  name: 'integ-queue',
  hoursOfOperationArn: hoursOfOperation.attrHoursOfOperationArn,
});

// ---- an inbound flow that routes to the queue ------------------------------
const end = new connectflows.DisconnectParticipant(stack, 'End');
const closed = say('Closed', 'We are closed.');
const confirm = say('Confirm', 'We will call you back shortly.');

const setQueue = new connectflows.UpdateContactTargetQueue(stack, 'SetQueue', {
  targetQueue: connectflows.ContactTargetQueue.fromQueue(connectflows.QueueValue.fromQueue(queue)),
});
const priority = new connectflows.UpdateContactRoutingBehavior(stack, 'Priority', {
  routingBehavior: connectflows.ContactRoutingBehavior.queuePriority(1),
});
const checkHours = new connectflows.CheckHoursOfOperation(stack, 'CheckHours');
const metrics = new connectflows.GetMetricData(stack, 'Metrics');
const busy = new connectflows.CheckMetricData(stack, 'Busy', {
  metricType: connectflows.MetricType.NUMBER_OF_CONTACTS_IN_QUEUE,
});
const callback = new connectflows.CreateCallbackContact(stack, 'Callback', {
  initialCallDelay: connectflows.DurationValue.of(Duration.seconds(30)),
  maximumConnectionAttempts: 3,
  retryDelay: connectflows.DurationValue.of(Duration.minutes(5)),
});
const toQueue = new connectflows.TransferContactToQueue(stack, 'ToQueue');

setQueue.next(priority);
priority.next(checkHours);
checkHours.whenWithinHours(metrics);
checkHours.whenOutsideHours(closed);
checkHours.next(metrics);
closed.next(end);
metrics.next(busy);
busy.whenGreaterThan(10, callback);
busy.next(toQueue);
callback.next(confirm);
confirm.next(end);
toQueue.next(end);

const inboundContent = connectflows.FlowContent.forFlow(setQueue).render();
const inbound = new CfnContactFlow(stack, 'Inbound', {
  instanceArn: instance.attrArn,
  name: 'routing',
  type: 'CONTACT_FLOW',
  content: inboundContent,
});

// ---- a customer queue flow -------------------------------------------------
const stop = new connectflows.EndFlowExecution(stack, 'StopFlow');
const holdMusic = new connectflows.MessageParticipantIteratively(stack, 'HoldMusic', {
  messages: [connectflows.IterativeMessage.text(P.fromString('Thanks for waiting. Your call is important to us.'))],
});
holdMusic.next(stop);

const queueContent = connectflows.FlowContent.forFlow(holdMusic).render();
const queueFlow = new CfnContactFlow(stack, 'QueueFlow', {
  instanceArn: instance.attrArn,
  name: 'customer-queue',
  type: 'CUSTOMER_QUEUE',
  content: queueContent,
});

const integ = new IntegTest(app, 'connect-flow-routing', { testCases: [stack] });
const instanceId = idOf(instance.attrArn);
const inboundAt = (identifier: string) => `ContactFlow.Content.Actions.${actionIndex(stack, inboundContent, identifier)}`;

const assertions = new ConnectAssertions(integ);
assertions.paths('describeContactFlow', { InstanceId: instanceId, ContactFlowId: flowIdOf(inbound.attrContactFlowArn) }, {
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^SetQueue$',
  [`${inboundAt('SetQueue')}.Type`]: '^UpdateContactTargetQueue$',
  [`${inboundAt('Priority')}.Type`]: '^UpdateContactRoutingBehavior$',
  [`${inboundAt('CheckHours')}.Transitions.Conditions.0.NextAction`]: '^Metrics$',
  [`${inboundAt('CheckHours')}.Transitions.Conditions.1.NextAction`]: '^Closed$',
  [`${inboundAt('Busy')}.Transitions.Conditions.0.NextAction`]: '^Callback$',
  [`${inboundAt('Busy')}.Transitions.NextAction`]: '^ToQueue$',
  [`${inboundAt('Callback')}.Type`]: '^CreateCallbackContact$',
  [`${inboundAt('ToQueue')}.Type`]: '^TransferContactToQueue$',
});
assertions.paths('describeContactFlow', { InstanceId: instanceId, ContactFlowId: flowIdOf(queueFlow.attrContactFlowArn) }, {
  'ContactFlow.Type': '^CUSTOMER_QUEUE$',
  'ContactFlow.Content.StartAction': '^HoldMusic$',
  'ContactFlow.Content.Actions.0.Type': '^MessageParticipantIteratively$',
});

app.synth();
