import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';

/**
 * Properties for a `StartExistingMessageProcessing` action.
 */
export interface StartExistingMessageProcessingProps extends ActionProps {
  /**
   * How long the processing may run. Documented as between 1 minute and 1 hour.
   *
   * A reference must resolve to a number of seconds.
   *
   * [disable-awslint:duration-prop-type] is needed because the value may be a
   * JSONPath reference resolved at contact time, as in `stepfunctions.Timeout`.
   */
  readonly processingTimeout: DurationValue;
}

/**
 * Starts processing the messages already exchanged on the contact, such as a
 * chat transcript, through the instance's message processor.
 *
 * Feature-gated: Amazon Connect Customer rejects it with `Invalid Action type` unless the
 * account and instance have message processing enabled.
 *
 * Connect Customer requires exactly two error transitions,
 * `ActionErrorType.NO_MATCHING_ERROR` and `ActionErrorType.TIME_LIMIT_EXCEEDED`,
 * and this library falls them through to `next` when they are not handled
 * explicitly.
 *
 * @example
 * declare const next: connectflows.TransferContactToQueue;
 *
 * const process = new connectflows.StartExistingMessageProcessing(this, 'ProcessTranscript', {
 *   processingTimeout: connectflows.DurationValue.of(Duration.minutes(5)),
 * });
 * process.next(next);
 */
export class StartExistingMessageProcessing extends NonTerminalAction {
  private readonly props: StartExistingMessageProcessingProps;

  constructor(scope: Construct, id: string, props: StartExistingMessageProcessingProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.START_EXISTING_MESSAGE_PROCESSING;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.TIME_LIMIT_EXCEEDED];
  }

  public renderParameters(): object {
    return {
      ProcessingTimeoutSeconds: renderDurationString(this.props.processingTimeout, 'seconds', 'processingTimeout'),
    };
  }
}
