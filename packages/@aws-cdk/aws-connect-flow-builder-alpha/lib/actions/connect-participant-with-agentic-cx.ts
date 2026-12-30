import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationNumber } from '../private/duration';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * The Agentic CX application a `ConnectParticipantWithAgenticCx` action hands
 * the conversation to.
 *
 * All three parts are required together: the workspace, the application in it,
 * and the alias of the application version to run.
 */
export interface AgenticCxApplication {
  /**
   * The workspace the application belongs to.
   */
  readonly workspaceId: ParameterValue;

  /**
   * The application to connect the participant with.
   */
  readonly applicationId: ParameterValue;

  /**
   * The alias of the application to run.
   */
  readonly alias: ParameterValue;
}

/**
 * How the participant's speech is turned into something the application can act
 * on.
 *
 * The flow language accepts only these values here, so a dynamic value is not
 * supported.
 */
export enum AgenticCxSpeechRecognitionEngine {
  /**
   * Amazon's agentic voice engine.
   */
  AMAZON_AGENTIC_VOICE = 'AMAZON_AGENTIC_VOICE',

  /**
   * Amazon Transcribe.
   */
  AMAZON_TRANSCRIBE = 'AMAZON_TRANSCRIBE',

  /**
   * Amazon's speech-to-speech engine.
   */
  AMAZON_SPEECH_TO_SPEECH = 'AMAZON_SPEECH_TO_SPEECH',
}

/**
 * The sound an `AudioFiller` plays while the participant waits for the
 * application to respond.
 */
export enum AudioFillerType {
  /**
   * The "chipper chime" melody.
   */
  MELODY_CHIPPER_CHIME = 'MELODY_CHIPPER_CHIME',

  /**
   * The "curious crawl" melody.
   */
  MELODY_CURIOUS_CRAWL = 'MELODY_CURIOUS_CRAWL',

  /**
   * The "rising ripple" melody.
   */
  MELODY_RISING_RIPPLE = 'MELODY_RISING_RIPPLE',

  /**
   * The "patient ping" melody.
   */
  MELODY_PATIENT_PING = 'MELODY_PATIENT_PING',

  /**
   * The "pondering pong" melody.
   */
  MELODY_PONDERING_PONG = 'MELODY_PONDERING_PONG',

  /**
   * The sound of brisk typing.
   */
  TYPING_KINETIC_KEYS = 'TYPING_KINETIC_KEYS',

  /**
   * The sound of quiet typing.
   */
  TYPING_QUIET_QWERTY = 'TYPING_QUIET_QWERTY',
}

/**
 * Properties for an audio filler that is switched on.
 *
 * Amazon Connect Customer requires every one of these once the filler is enabled, which
 * is why none of them is optional.
 */
export interface AudioFillerOptions {
  /**
   * The sound to play.
   */
  readonly audioType: AudioFillerType;

  /**
   * How long the participant must wait for a response before the filler starts.
   *
   * Documented as between 500 milliseconds and 5 seconds.
   *
   * A reference must resolve to a number of milliseconds.
   */
  readonly startDelay: DurationValue;

  /**
   * The shortest time the filler plays once it has started, so it is not cut
   * off a moment after it begins.
   *
   * Documented as between 1 and 5 seconds.
   *
   * A reference must resolve to a number of milliseconds.
   *
   * [disable-awslint:duration-prop-type] is needed because the value may be a
   * JSONPath reference resolved at contact time, as in `stepfunctions.Timeout`.
   */
  readonly minimumPlayDuration: DurationValue;

  /**
   * How long to hold a response that arrived while the filler was playing
   * before delivering it.
   *
   * Documented as between 200 milliseconds and 1 second.
   *
   * A reference must resolve to a number of milliseconds.
   */
  readonly responseDeliveryDelay: DurationValue;
}

/**
 * Whether a sound plays while the participant waits for the Agentic CX
 * application to respond.
 *
 * Switching the filler on makes all of its timings required, so the two states
 * are factory methods rather than an `enabled` flag beside four optional
 * properties.
 */
export class AudioFiller {
  /**
   * Play `options.audioType` while the participant waits.
   *
   * @param options the sound to play and its timings
   */
  public static enabled(options: AudioFillerOptions): AudioFiller {
    return new AudioFiller({
      Enabled: true,
      AudioType: options.audioType,
      StartDelayInMilliseconds: renderDurationNumber(options.startDelay, 'milliseconds', 'startDelay'),
      MinimumPlayDurationInMilliseconds: renderDurationNumber(options.minimumPlayDuration, 'milliseconds', 'minimumPlayDuration'),
      ResponseDeliveryDelayInMilliseconds: renderDurationNumber(options.responseDeliveryDelay, 'milliseconds', 'responseDeliveryDelay'),
    });
  }

  /**
   * Play nothing while the participant waits.
   */
  public static disabled(): AudioFiller {
    return new AudioFiller({ Enabled: false });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this filler as its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderAudioFiller(): object {
    return this.json;
  }
}

/**
 * Properties for a `ConnectParticipantWithAgenticCx` action.
 */
export interface ConnectParticipantWithAgenticCxProps extends ActionProps {
  /**
   * The Agentic CX application to hand the conversation to.
   */
  readonly application: AgenticCxApplication;

  /**
   * Values to pass to the application, keyed by the name the application reads
   * them under.
   *
   * This is how a flow tells the application what it already knows about the
   * contact. Up to 50 entries. Rendered as `AgentConfiguration.ContextVariables`.
   *
   * @default - no context variables are passed
   */
  readonly contextVariables?: { [name: string]: ParameterValue };

  /**
   * How the participant's speech is recognised.
   */
  readonly speechRecognitionEngine: AgenticCxSpeechRecognitionEngine;

  /**
   * Whether a sound plays while the participant waits for a response.
   *
   * @default - no `AudioFillerConfiguration` is sent, and the service default applies
   */
  readonly audioFiller?: AudioFiller;

  /**
   * How long a chat participant may go quiet before the conversation ends.
   *
   * Documented as between one minute and one day.
   *
   * A reference must resolve to a number of seconds.
   *
   * [disable-awslint:duration-prop-type] is needed because the value may be a
   * JSONPath reference resolved at contact time, as in `stepfunctions.Timeout`.
   *
   * @default - the service default applies
   */
  readonly idleChatTimeout?: DurationValue;
}

/**
 * Hands the conversation to an Agentic CX application, and branches when the
 * application asks to escalate.
 *
 * The application conducts the conversation from here and hands control back
 * when it is done. Use `whenEscalated` to route the contact somewhere when the
 * application asks for a human; otherwise the flow continues with `next`. What
 * the application returned is readable afterwards under `$.AgenticCX`, with
 * `ParameterValue.fromJsonPath`.
 *
 * The voice the application speaks with is the one set earlier in the flow by
 * `UpdateContactTextToSpeechVoice`. Not supported on task or email contacts.
 *
 * Amazon Connect Customer requires `ActionErrorType.NO_MATCHING_CONDITION` to be routed,
 * and this library falls it through to `next` when it is not handled
 * explicitly. A chat participant who goes quiet raises
 * `ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED`, which is worth routing when
 * `idleChatTimeout` is set.
 *
 * This action is feature-gated: Connect Customer rejects it with
 * `Invalid Action type` on an instance that has not been enabled for it.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const transferToAgent: connectflows.TransferContactToQueue;
 *
 * const agent = new connectflows.ConnectParticipantWithAgenticCx(this, 'TalkToAgent', {
 *   application: {
 *     workspaceId: connectflows.ParameterValue.fromString('workspace-1234'),
 *     applicationId: connectflows.ParameterValue.fromString('application-5678'),
 *     alias: connectflows.ParameterValue.fromString('live'),
 *   },
 *   contextVariables: {
 *     customerName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
 *   },
 *   speechRecognitionEngine: connectflows.AgenticCxSpeechRecognitionEngine.AMAZON_AGENTIC_VOICE,
 *   audioFiller: connectflows.AudioFiller.enabled({
 *     audioType: connectflows.AudioFillerType.TYPING_QUIET_QWERTY,
 *     startDelay: connectflows.DurationValue.of(Duration.seconds(1)),
 *     minimumPlayDuration: connectflows.DurationValue.of(Duration.seconds(2)),
 *     responseDeliveryDelay: connectflows.DurationValue.of(Duration.millis(500)),
 *   }),
 * });
 * agent.whenEscalated(transferToAgent);
 * agent.next(end);
 */
export class ConnectParticipantWithAgenticCx extends NonTerminalAction {
  private readonly props: ConnectParticipantWithAgenticCxProps;

  constructor(scope: Construct, id: string, props: ConnectParticipantWithAgenticCxProps) {
    super(scope, id, ActionType.of('ConnectParticipantWithAgenticCX'), props);

    this.props = props;
  }

  /**
   * Continue the flow with `action` when the application asks to escalate the
   * contact, usually to a human agent.
   *
   * @param action the action to run on escalation
   */
  public whenEscalated(action: Action): void {
    this.routeBranchOnce('Escalation', 'an escalation branch', 'whenEscalated()');
    this.addConditionTransition(Condition.isEqualTo('Escalation'), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_CONDITION];
  }

  public renderParameters(): object {
    const application = this.props.application;
    return omitUndefined({
      AgentConfiguration: omitUndefined({
        WorkspaceId: application.workspaceId.jsonValue,
        ApplicationId: application.applicationId.jsonValue,
        Alias: application.alias.jsonValue,
        ContextVariables: this.props.contextVariables !== undefined
          ? renderParameterValueMap(this.props.contextVariables)
          : undefined,
      }),
      SpeechRecognitionConfiguration: {
        SpeechRecognitionEngine: this.props.speechRecognitionEngine,
      },
      AudioFillerConfiguration: this.props.audioFiller?.renderAudioFiller(),
      // Unlike the native actions, this federated action's schema types its
      // numbers as JSON numbers, so they are not stringified.
      IdleChatTimeoutSeconds: (this.props.idleChatTimeout !== undefined ? renderDurationNumber(this.props.idleChatTimeout, 'seconds', 'idleChatTimeout') : undefined),
    });
  }
}
