import { App, Stack } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as connect from 'aws-cdk-lib/aws-connect';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lex from 'aws-cdk-lib/aws-lex';
import {
  AgentValue,
  BotAliasValue,
  ContactFlowValue,
  DataTableReferenceValue,
  FlowModuleValue,
  LambdaFunctionValue,
  HoursOfOperationValue,
  PromptValue,
  QueueValue,
  TaskTemplateValue,
  UserPoolValue,
  ViewValue,
} from '../../lib';

const INSTANCE = 'arn:aws:connect:us-east-1:111122223333:instance/11111111-1111-1111-1111-111111111111';

let stack: Stack;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
});

/** The CloudFormation form of a value, after resolving any tokens in it. */
function resolved(value: { jsonValue: string }): unknown {
  return stack.resolve(value.jsonValue);
}

/** The trailing id of an ARN, as rendered for parameters that take a bare id. */
function idOf(arn: string): unknown {
  return { 'Fn::Select': [3, { 'Fn::Split': ['/', stack.resolve(arn)] }] };
}

describe('values that render an ARN', () => {
  test('LambdaFunctionValue.fromFunction', () => {
    const fn = lambda.Function.fromFunctionArn(stack, 'Fn', 'arn:aws:lambda:us-east-1:111122223333:function:LookUp');
    expect(resolved(LambdaFunctionValue.fromFunction(fn))).toEqual('arn:aws:lambda:us-east-1:111122223333:function:LookUp');
  });

  test('UserPoolValue.fromUserPool', () => {
    const pool = cognito.UserPool.fromUserPoolArn(stack, 'Pool', 'arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE');
    expect(resolved(UserPoolValue.fromUserPool(pool))).toEqual('arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE');
  });

  test('ContactFlowValue.fromContactFlow', () => {
    const flow = new connect.CfnContactFlow(stack, 'Flow', { instanceArn: INSTANCE, name: 'f', type: 'CONTACT_FLOW', content: '{}' });
    expect(resolved(ContactFlowValue.fromContactFlow(flow))).toEqual(stack.resolve(flow.contactFlowRef.contactFlowArn));
  });

  test('FlowModuleValue.fromFlowModule', () => {
    const module = new connect.CfnContactFlowModule(stack, 'Module', { instanceArn: INSTANCE, name: 'm', content: '{}' });
    expect(resolved(FlowModuleValue.fromFlowModule(module))).toEqual(stack.resolve(module.contactFlowModuleRef.contactFlowModuleArn));
  });

  test('HoursOfOperationValue.fromHoursOfOperation', () => {
    const hours = new connect.CfnHoursOfOperation(stack, 'Hours', { instanceArn: INSTANCE, name: 'h', timeZone: 'UTC', config: [] });
    expect(resolved(HoursOfOperationValue.fromHoursOfOperation(hours))).toEqual(stack.resolve(hours.hoursOfOperationRef.hoursOfOperationArn));
  });

  test('QueueValue.fromQueue', () => {
    const queue = new connect.CfnQueue(stack, 'Queue', { instanceArn: INSTANCE, name: 'q', hoursOfOperationArn: 'arn' });
    expect(resolved(QueueValue.fromQueue(queue))).toEqual(stack.resolve(queue.queueRef.queueArn));
  });

  test('DataTableReferenceValue.fromDataTable', () => {
    const table = new connect.CfnDataTable(stack, 'Table', { instanceArn: INSTANCE, name: 't', status: 'PUBLISHED', timeZone: 'UTC', valueLockLevel: 'NONE' });
    expect(resolved(DataTableReferenceValue.fromDataTable(table))).toEqual(stack.resolve(table.dataTableRef.dataTableArn));
  });

  test('BotAliasValue.fromBotAlias', () => {
    const alias = new lex.CfnBotAlias(stack, 'Alias', { botId: 'BOTID', botAliasName: 'live' });
    expect(resolved(BotAliasValue.fromBotAlias(alias))).toEqual(stack.resolve(alias.botAliasRef.botAliasArn));
  });
});

describe('values that render a bare id taken from the ARN', () => {
  test('PromptValue.fromPrompt', () => {
    const prompt = new connect.CfnPrompt(stack, 'Prompt', { instanceArn: INSTANCE, name: 'p' });
    expect(resolved(PromptValue.fromPrompt(prompt))).toEqual(idOf(prompt.promptRef.promptArn));
  });

  test('ViewValue.fromView', () => {
    const view = new connect.CfnView(stack, 'View', { instanceArn: INSTANCE, name: 'v', template: {}, actions: [] });
    expect(resolved(ViewValue.fromView(view))).toEqual(idOf(view.viewRef.viewArn));
  });

  test('TaskTemplateValue.fromTaskTemplate', () => {
    const template = new connect.CfnTaskTemplate(stack, 'Template', { instanceArn: INSTANCE, name: 't' });
    expect(resolved(TaskTemplateValue.fromTaskTemplate(template))).toEqual(idOf(template.taskTemplateRef.taskTemplateArn));
  });

  test('AgentValue.fromUser', () => {
    const user = new connect.CfnUser(stack, 'User', {
      instanceArn: INSTANCE,
      username: 'agent',
      routingProfileArn: 'arn',
      securityProfileArns: ['arn'],
      phoneConfig: { phoneType: 'SOFT_PHONE' },
    });
    expect(resolved(AgentValue.fromUser(user))).toEqual(idOf(user.userRef.userArn));
  });
});

test.each([
  ['LambdaFunctionValue', LambdaFunctionValue], ['ContactFlowValue', ContactFlowValue], ['FlowModuleValue', FlowModuleValue],
  ['HoursOfOperationValue', HoursOfOperationValue], ['QueueValue', QueueValue], ['AgentValue', AgentValue],
  ['PromptValue', PromptValue], ['ViewValue', ViewValue], ['TaskTemplateValue', TaskTemplateValue],
  ['DataTableReferenceValue', DataTableReferenceValue], ['UserPoolValue', UserPoolValue], ['BotAliasValue', BotAliasValue],
] as Array<[string, any]>)('%s passes a string through and checks a reference', (_name, cls) => {
  expect(cls.fromString('DetailView').jsonValue).toEqual('DetailView');
  expect(cls.fromJsonPath('$.Attributes.target').jsonValue).toEqual('$.Attributes.target');
  expect(() => cls.fromJsonPath('Attributes.target')).toThrow(/must begin with '\$\.'/);
});
