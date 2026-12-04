import * as iam from 'aws-cdk-lib/aws-iam';
import * as cdk from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { FakeTask, FakeTaskJsonata } from './fake-task';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';

/*
 * Stack verification steps:
 *
 * -- aws stepfunctions describe-state-machine --state-machine-arn <stack-output> has a status of `ACTIVE`
 */
const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-stepfunctions-state-machine-credentials-integ');

const role = new iam.Role(stack, 'Role', {
  assumedBy: new iam.ServicePrincipal('states.amazonaws.com'),
});

new sfn.StateMachine(stack, 'StateMachineWithLiteralCredentials', {
  definitionBody: sfn.DefinitionBody.fromChainable(new FakeTask(stack, 'FakeTaskWithLiteralCredentials', { credentials: { role: sfn.TaskRole.fromRole(role) } })),
  timeout: cdk.Duration.seconds(30),
});

const crossAccountRole = iam.Role.fromRoleArn(stack, 'CrossAccountRole', 'arn:aws:iam::123456789012:role/CrossAccountRole');

new sfn.StateMachine(stack, 'StateMachineWithCrossAccountLiteralCredentials', {
  definitionBody: sfn.DefinitionBody.fromChainable(new FakeTask(stack, 'FakeTaskWithCrossAccountLiteralCredentials', { credentials: { role: sfn.TaskRole.fromRole(crossAccountRole) } })),
  timeout: cdk.Duration.seconds(30),
});

new sfn.StateMachine(stack, 'StateMachineWithJsonPathCredentials', {
  definitionBody: sfn.DefinitionBody.fromChainable(new FakeTask(stack, 'FakeTaskWithJsonPathCredentials', { credentials: { role: sfn.TaskRole.fromRoleArnJsonPath('$.RoleArn') } })),
  timeout: cdk.Duration.seconds(30),
});

new sfn.StateMachine(stack, 'StateMachineWithJSONataCredentials', {
  definitionBody: sfn.DefinitionBody.fromChainable(new FakeTaskJsonata(stack, 'FakeTaskWithJSONataCredentials', { credentials: { role: sfn.TaskRole.fromRoleArnJsonata('{% $states.input.RoleArn %}') } })),
  queryLanguage: sfn.QueryLanguage.JSONATA,
  timeout: cdk.Duration.seconds(30),
});

new IntegTest(app, 'StateMachineCredentials', { testCases: [stack] });

app.synth();
