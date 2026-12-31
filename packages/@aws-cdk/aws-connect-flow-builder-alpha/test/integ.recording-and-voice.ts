import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { App, Stack } from 'aws-cdk-lib';
import { CfnContactFlow } from 'aws-cdk-lib/aws-connect';
import { actionIndex, ConnectAssertions, flowIdOf, idOf, testInstance } from './integ-helpers';
import * as connectflows from '../lib';

/*
 * Recording, voice and logging settings on the contact: call recording, the
 * text-to-speech voice and flow logging. Contact Lens analytics and media
 * streaming need instance features a fresh instance doesn't have, so they're
 * covered by unit tests only.
 */

const app = new App();
const stack = new Stack(app, 'integ-connect-flow-recording-and-voice');
const instance = testInstance(stack, 'flow-recording');
const P = connectflows.ParameterValue;

const end = new connectflows.DisconnectParticipant(stack, 'End');
const record = new connectflows.UpdateContactRecordingBehavior(stack, 'Record', {
  recordAgent: true,
  recordCustomer: true,
});
const voice = new connectflows.UpdateContactTextToSpeechVoice(stack, 'SetVoice', {
  voice: P.fromString('Matthew'),
  engine: connectflows.TextToSpeechEngine.NEURAL,
});
const stopLogging = new connectflows.UpdateFlowLoggingBehavior(stack, 'StopLogging', {
  loggingBehavior: connectflows.FlowLoggingBehavior.DISABLED,
});

record.next(voice);
voice.next(stopLogging);
stopLogging.next(end);

const content = connectflows.FlowContent.forFlow(record).render();
const flow = new CfnContactFlow(stack, 'Flow', {
  instanceArn: instance.attrArn,
  name: 'recording-and-voice',
  type: 'CONTACT_FLOW',
  content,
});

const integ = new IntegTest(app, 'connect-flow-recording-and-voice', { testCases: [stack] });
const at = (identifier: string) => `ContactFlow.Content.Actions.${actionIndex(stack, content, identifier)}`;

new ConnectAssertions(integ).paths('describeContactFlow', {
  InstanceId: idOf(instance.attrArn),
  ContactFlowId: flowIdOf(flow.attrContactFlowArn),
}, {
  'ContactFlow.State': '^ACTIVE$',
  'ContactFlow.Content.StartAction': '^Record$',
  [`${at('Record')}.Type`]: '^UpdateContactRecordingBehavior$',
  [`${at('SetVoice')}.Parameters.TextToSpeechVoice`]: '^Matthew$',
  [`${at('StopLogging')}.Parameters.FlowLoggingBehavior`]: '^Disabled$',
});

app.synth();
