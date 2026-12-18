import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderBoolean } from '../private/contact-lens';
import { omitUndefined } from '../private/render';
import type { LambdaFunctionValue } from '../resource-values';

/**
 * Options for a Lambda function that processes each chat message.
 */
export interface ChatMessageProcessorOptions {
  /**
   * The Lambda function every chat message is passed through, as a function ARN.
   *
   * The function receives the message and returns the version that should be
   * delivered, so it can rewrite, translate or filter what the other participant
   * sees. It must be associated with the Amazon Connect Customer instance the flow belongs
   * to, which is what grants Connect permission to invoke it.
   */
  readonly lambdaFunction: LambdaFunctionValue;

  /**
   * Whether to deliver a message the function could not process.
   *
   * Leaving this off drops a message the function failed on, which keeps
   * unprocessed content away from the other participant at the cost of silently
   * losing part of the conversation. Turning it on delivers the message as the
   * participant wrote it.
   *
   * @default false
   */
  readonly deliverUnprocessedMessages?: boolean;
}

/**
 * What processes each chat message before it is delivered.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactmediaprocessing.html
 */
export class ChatMessageProcessor {
  /**
   * Pass every chat message through a Lambda function.
   *
   * @param options the function to call and what to do when it fails
   */
  public static lambda(options: ChatMessageProcessorOptions): ChatMessageProcessor {
    return new ChatMessageProcessor(omitUndefined({
      ProcessingEnabled: renderBoolean(true),
      LambdaProcessorARN: options.lambdaFunction.jsonValue,
      ChatProcessorSettings: options.deliverUnprocessedMessages === undefined
        ? undefined
        : { DeliverUnprocessedMessages: renderBoolean(options.deliverUnprocessedMessages) },
    }));
  }

  /**
   * Deliver chat messages as they were written, stopping any processing an
   * earlier action in the flow had turned on.
   */
  public static none(): ChatMessageProcessor {
    return new ChatMessageProcessor({ ProcessingEnabled: renderBoolean(false) });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this processor to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderChatMessageProcessor(): object {
    return this.json;
  }
}

/**
 * Properties for an `UpdateContactMediaProcessing` action.
 */
export interface UpdateContactMediaProcessingProps extends ActionProps {
  /**
   * What processes each chat message before it is delivered.
   */
  readonly chatProcessor: ChatMessageProcessor;
}

/**
 * Sends each chat message through a Lambda function before it is delivered.
 *
 * The function sees every message either participant sends and returns what the
 * other one receives, which is how a flow translates a conversation, masks
 * something the agent should not see, or blocks content outright.
 *
 * Amazon Connect Customer supports this action on chat contacts only, and requires
 * `ActionErrorType.CHANNEL_MISMATCH` to be routed so a voice contact that reaches
 * it has somewhere to go. It falls through to the `next` action when you do not
 * handle it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const translate = new connectflows.UpdateContactMediaProcessing(this, 'Translate', {
 *   chatProcessor: connectflows.ChatMessageProcessor.lambda({
 *     lambdaFunction: connectflows.LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:123456789012:function:Translate'),
 *     deliverUnprocessedMessages: true,
 *   }),
 * });
 * translate.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactmediaprocessing.html
 */
export class UpdateContactMediaProcessing extends NonTerminalAction {
  private readonly chatProcessor: ChatMessageProcessor;

  constructor(scope: Construct, id: string, props: UpdateContactMediaProcessingProps) {
    super(scope, id, props);
    this.chatProcessor = props.chatProcessor;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_MEDIA_PROCESSING;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.CHANNEL_MISMATCH];
  }

  public renderParameters(): object {
    return {
      ChatProcessor: this.chatProcessor.renderChatMessageProcessor(),
    };
  }
}
