import { Tokenization } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Properties for a `PutDialRequest` action.
 */
export interface PutDialRequestProps extends ActionProps {
  /**
   * Which of the customer profile's phone numbers to dial, by its index in the
   * profile's engagement preferences.
   *
   * Documented as between 0 and 11. Rendered as
   * `ProfileEngagementPreferenceConfig.EngagementPreferenceIndex`.
   *
   * @default - the service default
   */
  readonly engagementPreferenceIndex?: number;

  /**
   * The phone number to call from, in E.164 format or as a reference to one.
   *
   * Must be a phone number claimed by the instance.
   *
   * @default - the campaign's own source phone number
   */
  readonly sourcePhoneNumber?: ParameterValue;

  /**
   * Only place the call if the participant's customer profile belongs to this
   * Customer Profiles segment, given as the segment definition's ARN.
   *
   * Rendered as the one `DialCriteria` rule Amazon Connect Customer accepts.
   *
   * @default - the call is placed regardless of segment membership
   */
  readonly onlyIfInSegment?: ParameterValue;

  /**
   * Contact attributes to set on the call that is placed.
   *
   * @default - no attributes are set
   */
  readonly attributes?: { [name: string]: ParameterValue };
}

/**
 * Queues an outbound call to the campaign participant.
 *
 * Only valid in a `CAMPAIGN` flow; Amazon Connect Customer rejects it in
 * any other flow type.
 *
 * Connect Customer requires no error transition here, and refuses every error
 * type except `ActionErrorType.NO_MATCHING_ERROR`.
 *
 * @example
 * declare const done: connectflows.EndFlowExecution;
 *
 * const dial = new connectflows.PutDialRequest(this, 'CallParticipant', {
 *   sourcePhoneNumber: connectflows.ParameterValue.fromString('+15555550100'),
 *   attributes: { reason: connectflows.ParameterValue.fromString('renewal') },
 * });
 * dial.next(done);
 */
export class PutDialRequest extends NonTerminalAction {
  private readonly props: PutDialRequestProps;

  constructor(scope: Construct, id: string, props: PutDialRequestProps = {}) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.PUT_DIAL_REQUEST;
  }

  public renderParameters(): object {
    return omitUndefined({
      ProfileEngagementPreferenceConfig: this.props.engagementPreferenceIndex !== undefined
        ? { EngagementPreferenceIndex: Tokenization.stringifyNumber(this.props.engagementPreferenceIndex) }
        : undefined,
      SourceEndpoint: this.props.sourcePhoneNumber !== undefined
        ? { Address: this.props.sourcePhoneNumber.jsonValue, Type: 'TELEPHONE_NUMBER' }
        : undefined,
      DialCriteria: this.props.onlyIfInSegment !== undefined
        ? [{ CheckSegmentMembershipForCustomerProfile: { SegmentArn: this.props.onlyIfInSegment.jsonValue } }]
        : undefined,
      Attributes: this.props.attributes !== undefined ? renderParameterValueMap(this.props.attributes) : undefined,
    });
  }
}
