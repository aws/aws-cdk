import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Which of the customer's audio Amazon Connect Customer sends to a Kinesis video stream.
 *
 * Connect Customer streams the customer's audio and nothing else — there is no way
 * to stream the agent — so the only choice is which direction, or whether to stop
 * streaming. Live media streaming has to be turned on for the instance and given
 * a Kinesis video stream to write to before any of this takes effect.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactmediastreamingbehavior.html
 */
export class CustomerAudioStreaming {
  /**
   * Stream the audio Amazon Connect Customer sends to the customer.
   */
  public static toCustomer(): CustomerAudioStreaming {
    return new CustomerAudioStreaming('Enabled', ['To']);
  }

  /**
   * Stream the audio the customer sends, which is what a transcription or a
   * fraud check usually wants.
   */
  public static fromCustomer(): CustomerAudioStreaming {
    return new CustomerAudioStreaming('Enabled', ['From']);
  }

  /**
   * Stream the customer's audio in both directions.
   */
  public static bothDirections(): CustomerAudioStreaming {
    return new CustomerAudioStreaming('Enabled', ['To', 'From']);
  }

  /**
   * Stop streaming.
   *
   * Streaming stays off for the rest of the contact unless a later action turns
   * it back on, so a flow that must not stream a payment can stop before
   * collecting the card number and start again afterwards.
   */
  public static stopped(): CustomerAudioStreaming {
    // Amazon Connect requires a participant even when streaming is being turned
    // off, so both directions of the customer's audio are named and the
    // 'Disabled' state is what actually stops the stream.
    return new CustomerAudioStreaming('Disabled', ['To', 'From']);
  }

  private readonly state: string;
  private readonly directions: string[];

  private constructor(state: string, directions: string[]) {
    this.state = state;
    this.directions = directions;
  }

  /**
   * Render this streaming behaviour to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderCustomerAudioStreaming(): object {
    return {
      MediaStreamingState: this.state,
      Participants: [{ ParticipantType: 'Customer', MediaDirections: this.directions }],
    };
  }
}

/**
 * Properties for an `UpdateContactMediaStreamingBehavior` action.
 */
export interface UpdateContactMediaStreamingBehaviorProps extends ActionProps {
  /**
   * Which of the customer's audio to stream, or `CustomerAudioStreaming.stopped()`
   * to stop.
   */
  readonly streaming: CustomerAudioStreaming;
}

/**
 * Starts or stops sending the customer's audio to a Kinesis video stream.
 *
 * Use this to keep part of a contact out of the stream — stop streaming before
 * collecting a card number and start again afterwards — or to start streaming
 * only for the contacts that need it.
 *
 * Amazon Connect Customer supports this action on voice contacts only, and rejects a
 * customer hold flow that contains it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const stream = new connectflows.UpdateContactMediaStreamingBehavior(this, 'Stream', {
 *   streaming: connectflows.CustomerAudioStreaming.fromCustomer(),
 * });
 * stream.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactmediastreamingbehavior.html
 */
export class UpdateContactMediaStreamingBehavior extends NonTerminalAction {
  private readonly streaming: CustomerAudioStreaming;

  constructor(scope: Construct, id: string, props: UpdateContactMediaStreamingBehaviorProps) {
    super(scope, id, props);
    this.streaming = props.streaming;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_MEDIA_STREAMING_BEHAVIOR;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      ...this.streaming.renderCustomerAudioStreaming(),
      // The only stream type Amazon Connect supports.
      MediaStreamType: 'Audio',
    };
  }
}
