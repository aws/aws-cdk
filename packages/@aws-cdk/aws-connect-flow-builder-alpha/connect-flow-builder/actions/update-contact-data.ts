import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import type { ContactReference } from './parameters/contact-reference';
import type { VoiceIdConfiguration } from './parameters/voice-id-configuration';
import { renderDurationString } from '../private/duration';
import { omitUndefined } from '../private/render';

/**
 * Which contact an `UpdateContactData` action writes to.
 *
 * The same two values as `ContactAttributesTarget`, which does the same job for
 * `UpdateContactAttributes`; the two are separate types because they belong to
 * different actions.
 *
 * @see ContactAttributesTarget
 */
export enum ContactDataTarget {
  /**
   * The contact running the flow.
   */
  CURRENT = 'Current',

  /**
   * The contact related to the one running the flow, such as the original
   * contact of a callback.
   */
  RELATED = 'Related',
}

/**
 * Properties for an `UpdateContactData` action.
 *
 * Every property is optional individually, but Amazon Connect Customer rejects an action
 * that sets nothing: at least one of `name`, `description`, `languageCode`,
 * `customerId`, `references`, `voiceId` or `wisdomSession` has to be given.
 * `targetContact` on its own does not count, because it says which contact to
 * write to rather than what to write.
 */
export interface UpdateContactDataProps extends ActionProps {
  /**
   * The contact's name, shown to the agent who takes it and in the contact
   * search.
   *
   * @default - the contact's name is left as it is
   */
  readonly name?: ParameterValue;

  /**
   * A description of the contact, shown to the agent alongside the name.
   *
   * @default - the contact's description is left as it is
   */
  readonly description?: ParameterValue;

  /**
   * The language of the conversation, as an IETF language tag such as `en-US`.
   *
   * Amazon Connect Customer records it on the contact for reporting and for the features
   * that act on it; it does not change what a `MessageParticipant` says, which
   * follows `UpdateContactTextToSpeechVoice`. The service does not check the tag
   * when the flow is created, so a misspelt one is only found at contact time.
   *
   * @default - the contact's language is left as it is
   */
  readonly languageCode?: ParameterValue;

  /**
   * Your own identifier for the customer on the other end of the contact.
   *
   * This is the customer id in your systems, not an Amazon Connect Customer one, so it is
   * how a contact record is tied back to a CRM.
   *
   * @default - the contact's customer id is left as it is
   */
  readonly customerId?: ParameterValue;

  /**
   * Data to attach to the contact, keyed by the label the agent sees.
   *
   * Setting this replaces the contact's references rather than adding to them.
   * An empty collection is accepted and clears them.
   *
   * @default - the contact's references are left as they are
   */
  readonly references?: { [label: string]: ContactReference };

  /**
   * What Amazon Connect Voice ID does with this contact's audio.
   *
   * @default - the contact's Voice ID configuration is left as it is
   */
  readonly voiceId?: VoiceIdConfiguration;

  /**
   * The Amazon Q in Connect session that assists the agent on this contact.
   *
   * A session ARN, which `CreateWisdomSession` produces earlier in the flow.
   * Amazon Connect Customer checks the shape of the ARN when the flow is created.
   *
   * @default - the contact's session is left as it is
   */
  readonly wisdomSession?: ParameterValue;

  /**
   * Which contact to write to.
   *
   * The flow language reference documents this as required; the service accepts
   * an action without it and defaults to the current contact.
   *
   * @default - the contact running the flow
   */
  readonly targetContact?: ContactDataTarget;
}

/**
 * Sets the contact's own fields, rather than the attributes attached to it.
 *
 * `UpdateContactAttributes` writes the key/value pairs a flow uses as its
 * memory; this writes the contact's built-in fields — the name and description
 * the agent sees, the language, your own customer id, the references shown in
 * the agent's workspace, the Amazon Q session assisting the agent, and the Voice
 * ID configuration the caller is authenticated against.
 *
 * Either every field is set or none is, so a rejected action leaves the contact
 * exactly as it was.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const label = new connectflows.UpdateContactData(this, 'LabelContact', {
 *   name: connectflows.ParameterValue.fromString('Billing question'),
 *   customerId: connectflows.ParameterValue.fromJsonPath('$.Attributes.crmCustomerId'),
 *   references: {
 *     'Order page': {
 *       type: connectflows.ContactReferenceType.URL,
 *       value: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderUrl'),
 *     },
 *   },
 * });
 * label.next(end);
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const authenticateCaller = new connectflows.UpdateContactData(this, 'TurnOnVoiceId', {
 *   voiceId: {
 *     streamAudio: true,
 *     authentication: {
 *       threshold: connectflows.ParameterValue.fromNumber(90),
 *       minimumSpeechTime: connectflows.DurationValue.of(Duration.seconds(10)),
 *     },
 *     fraudDetection: {
 *       threshold: connectflows.ParameterValue.fromNumber(80),
 *     },
 *   },
 * });
 * authenticateCaller.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-updatecontactdata.html
 */
export class UpdateContactData extends NonTerminalAction {
  private readonly props: UpdateContactDataProps;

  constructor(scope: Construct, id: string, props: UpdateContactDataProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_DATA;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      Name: this.props.name?.jsonValue,
      Description: this.props.description?.jsonValue,
      LanguageCode: this.props.languageCode?.jsonValue,
      CustomerId: this.props.customerId?.jsonValue,
      References: this.props.references !== undefined
        ? this.renderReferences(this.props.references)
        : undefined,
      ...this.renderVoiceId(),
      WisdomSessionArn: this.props.wisdomSession?.jsonValue,
      TargetContact: this.props.targetContact,
    });
  }

  private renderReferences(references: { [label: string]: ContactReference }): object {
    return Object.fromEntries(
      Object.entries(references).map(([label, reference]) => [
        label,
        { Type: reference.type, Value: reference.value.jsonValue },
      ]),
    );
  }

  /**
   * Render the Voice ID parameters, which Amazon Connect Customer accepts only as a whole.
   *
   * All three switches are rendered whenever any of them is configured, because
   * the service rejects an action that carries one without the others, and each
   * scored feature's settings are rendered only while its switch is on, because
   * the service rejects them while it is off.
   */
  private renderVoiceId(): { [key: string]: string | undefined } {
    const voiceId = this.props.voiceId;
    if (voiceId === undefined) {
      return {};
    }

    return {
      IsVoiceIdStreamingEnabled: renderVoiceIdSwitch(voiceId.streamAudio ?? false),
      IsVoiceAuthenticationEnabled: renderVoiceIdSwitch(voiceId.authentication !== undefined),
      IsFraudDetectionEnabled: renderVoiceIdSwitch(voiceId.fraudDetection !== undefined),
      VoiceAuthenticationThreshold: voiceId.authentication?.threshold.jsonValue,
      VoiceAuthenticationResponseTime: voiceId.authentication !== undefined
        ? renderDurationString(voiceId.authentication.minimumSpeechTime, 'seconds', 'minimumSpeechTime')
        : undefined,
      FraudDetectionThreshold: voiceId.fraudDetection?.threshold.jsonValue,
      WatchlistId: voiceId.fraudDetection?.watchlistId?.jsonValue,
    };
  }
}

/**
 * Render one of the three Voice ID switches.
 *
 * `UpdateContactData` spells its booleans in upper case, a third spelling
 * alongside `"true"` and `"True"` elsewhere in the flow language. Amazon Connect Customer
 * accepts all three here and only this one is documented, so this is the one
 * rendered.
 */
function renderVoiceIdSwitch(enabled: boolean): string {
  return enabled ? 'TRUE' : 'FALSE';
}
