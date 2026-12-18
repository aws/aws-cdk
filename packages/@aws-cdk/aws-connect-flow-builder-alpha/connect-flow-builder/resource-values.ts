import { Fn } from 'aws-cdk-lib';
import type { IUserPoolRef } from 'aws-cdk-lib/aws-cognito';
import type { IContactFlowModuleRef, IContactFlowRef, IDataTableRef, IHoursOfOperationRef, IPromptRef, IQueueRef, ITaskTemplateRef, IUserRef, IViewRef } from 'aws-cdk-lib/aws-connect';
import type { IFunctionRef } from 'aws-cdk-lib/aws-lambda';
import type { IBotAliasRef } from 'aws-cdk-lib/aws-lex';
import { ParameterValue } from './parameter-value';

/**
 * The trailing id of an ARN of the form `arn:...:instance/<instance id>/<type>/<id>`,
 * for parameters that take a bare id.
 */
function idFromArn(arn: string): string {
  return Fn.select(3, Fn.split('/', arn));
}

/**
 * A Lambda function, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class LambdaFunctionValue {
  /**
   * A Lambda function defined in your app.
   *
   * @param fn the resource
   */
  public static fromFunction(fn: IFunctionRef): LambdaFunctionValue {
    return new LambdaFunctionValue(fn.functionRef.functionArn);
  }

  /**
   * A Lambda function written as a string: `'arn:aws:lambda:us-east-1:111122223333:function:LookUpCaller'`.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): LambdaFunctionValue {
    return new LambdaFunctionValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a Lambda function resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): LambdaFunctionValue {
    return new LambdaFunctionValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A contact flow, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class ContactFlowValue {
  /**
   * A contact flow defined in your app.
   *
   * @param flow the resource
   */
  public static fromContactFlow(flow: IContactFlowRef): ContactFlowValue {
    return new ContactFlowValue(flow.contactFlowRef.contactFlowArn);
  }

  /**
   * A contact flow written as a string: a `.../contact-flow/<id>` ARN or a bare flow id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): ContactFlowValue {
    return new ContactFlowValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a contact flow resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): ContactFlowValue {
    return new ContactFlowValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A flow module, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class FlowModuleValue {
  /**
   * A flow module defined in your app.
   *
   * @param flowModule the resource
   */
  public static fromFlowModule(flowModule: IContactFlowModuleRef): FlowModuleValue {
    return new FlowModuleValue(flowModule.contactFlowModuleRef.contactFlowModuleArn);
  }

  /**
   * A flow module written as a string: a `.../flow-module/<id>` ARN or a bare module id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): FlowModuleValue {
    return new FlowModuleValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a flow module resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): FlowModuleValue {
    return new FlowModuleValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * An hours of operation, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class HoursOfOperationValue {
  /**
   * An hours of operation defined in your app.
   *
   * @param hoursOfOperation the resource
   */
  public static fromHoursOfOperation(hoursOfOperation: IHoursOfOperationRef): HoursOfOperationValue {
    return new HoursOfOperationValue(hoursOfOperation.hoursOfOperationRef.hoursOfOperationArn);
  }

  /**
   * An hours of operation written as a string: an `.../operating-hours/<id>` ARN or a bare id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): HoursOfOperationValue {
    return new HoursOfOperationValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to an hours of operation resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): HoursOfOperationValue {
    return new HoursOfOperationValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A queue, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class QueueValue {
  /**
   * A queue defined in your app.
   *
   * @param queue the resource
   */
  public static fromQueue(queue: IQueueRef): QueueValue {
    return new QueueValue(queue.queueRef.queueArn);
  }

  /**
   * A queue written as a string: a `.../queue/<id>` ARN or a bare queue id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): QueueValue {
    return new QueueValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a queue resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): QueueValue {
    return new QueueValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * An agent, a Connect Customer user, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class AgentValue {
  /**
   * An agent, a Connect Customer user defined in your app.
   * The parameter takes the resource's id, which is taken from its ARN.
   *
   * @param user the resource
   */
  public static fromUser(user: IUserRef): AgentValue {
    return new AgentValue(idFromArn(user.userRef.userArn));
  }

  /**
   * An agent, a Connect Customer user written as a string: a bare agent id, or an `.../agent/<id>` ARN where the parameter accepts one.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): AgentValue {
    return new AgentValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to an agent, a Connect Customer user resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): AgentValue {
    return new AgentValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A prompt from the instance's prompt library, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class PromptValue {
  /**
   * A prompt from the instance's prompt library defined in your app.
   * The parameter takes the resource's id, which is taken from its ARN.
   *
   * @param prompt the resource
   */
  public static fromPrompt(prompt: IPromptRef): PromptValue {
    return new PromptValue(idFromArn(prompt.promptRef.promptArn));
  }

  /**
   * A prompt from the instance's prompt library written as a string: a bare prompt id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): PromptValue {
    return new PromptValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a prompt from the instance's prompt library resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): PromptValue {
    return new PromptValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A view, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class ViewValue {
  /**
   * A view defined in your app.
   * The parameter takes the resource's id, which is taken from its ARN.
   *
   * @param view the resource
   */
  public static fromView(view: IViewRef): ViewValue {
    return new ViewValue(idFromArn(view.viewRef.viewArn));
  }

  /**
   * A view written as a string: a view id, or the name of a view Connect Customer provides, such as `DetailView`.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): ViewValue {
    return new ViewValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a view resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): ViewValue {
    return new ViewValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A task template, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class TaskTemplateValue {
  /**
   * A task template defined in your app.
   * The parameter takes the resource's id, which is taken from its ARN.
   *
   * @param taskTemplate the resource
   */
  public static fromTaskTemplate(taskTemplate: ITaskTemplateRef): TaskTemplateValue {
    return new TaskTemplateValue(idFromArn(taskTemplate.taskTemplateRef.taskTemplateArn));
  }

  /**
   * A task template written as a string: a bare task template id.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): TaskTemplateValue {
    return new TaskTemplateValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a task template resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): TaskTemplateValue {
    return new TaskTemplateValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * A data table, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class DataTableReferenceValue {
  /**
   * A data table defined in your app.
   *
   * @param dataTable the resource
   */
  public static fromDataTable(dataTable: IDataTableRef): DataTableReferenceValue {
    return new DataTableReferenceValue(dataTable.dataTableRef.dataTableArn);
  }

  /**
   * A data table written as a string: a data table id or ARN.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): DataTableReferenceValue {
    return new DataTableReferenceValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to a data table resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): DataTableReferenceValue {
    return new DataTableReferenceValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * An Amazon Cognito user pool, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class UserPoolValue {
  /**
   * An Amazon Cognito user pool defined in your app.
   *
   * @param userPool the resource
   */
  public static fromUserPool(userPool: IUserPoolRef): UserPoolValue {
    return new UserPoolValue(userPool.userPoolRef.userPoolArn);
  }

  /**
   * An Amazon Cognito user pool written as a string: a user pool ARN.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): UserPoolValue {
    return new UserPoolValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to an Amazon Cognito user pool resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): UserPoolValue {
    return new UserPoolValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}

/**
 * An Amazon Lex V2 bot alias, as the value of a flow action parameter.
 *
 * Either a resource defined in your app, a value written as a string, or a
 * reference resolved while the contact is in the flow.
 */
export class BotAliasValue {
  /**
   * An Amazon Lex V2 bot alias defined in your app.
   *
   * @param botAlias the resource
   */
  public static fromBotAlias(botAlias: IBotAliasRef): BotAliasValue {
    return new BotAliasValue(botAlias.botAliasRef.botAliasArn);
  }

  /**
   * An Amazon Lex V2 bot alias written as a string: a bot alias ARN.
   *
   * @param value the value, passed to Connect Customer unchanged
   */
  public static fromString(value: string): BotAliasValue {
    return new BotAliasValue(ParameterValue.fromString(value).jsonValue);
  }

  /**
   * A reference to an Amazon Lex V2 bot alias resolved while the contact is in
   * the flow, for example `'$.Attributes.target'`.
   *
   * @param jsonPath the JSONPath reference, starting with `$.`
   */
  public static fromJsonPath(jsonPath: string): BotAliasValue {
    return new BotAliasValue(ParameterValue.fromJsonPath(jsonPath).jsonValue);
  }

  // Private, so that TypeScript treats each value class as its own type and
  // rejects, for example, a ParameterValue where this class is expected.
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  /**
   * The value as it appears in the flow language.
   */
  public get jsonValue(): string {
    return this.value;
  }
}
