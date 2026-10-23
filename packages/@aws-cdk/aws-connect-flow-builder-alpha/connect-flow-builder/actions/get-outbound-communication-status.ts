import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * Properties for a `GetOutboundCommunicationStatus` action.
 */
export interface GetOutboundCommunicationStatusProps extends ActionProps {
  /**
   * The outbound communications to fetch the delivery status of, as references.
   *
   * The communication the campaign sent most recently is
   * `ParameterValue.fromJsonPath('$.OutboundCommunication.Latest.Id')`.
   */
  readonly communicationIds: ParameterValue[];
}

/**
 * Fetches the delivery status of an outbound communication a campaign sent,
 * such as whether an email was delivered or bounced.
 *
 * The status is readable afterwards at
 * ``$.DeliveryReceipts['`<communication id path>`']``. To branch on it, follow
 * this action with a `Compare` on that value, which is what the flow designer's
 * "Check communication status" block does.
 *
 * Only valid in a `CAMPAIGN` flow; Amazon Connect Customer rejects it in
 * any other flow type. Connect Customer requires no error transition here, and
 * refuses every error type except `ActionErrorType.NO_MATCHING_ERROR`.
 *
 * @example
 * declare const checkStatus: connectflows.Compare;
 *
 * const status = new connectflows.GetOutboundCommunicationStatus(this, 'GetEmailStatus', {
 *   communicationIds: [connectflows.ParameterValue.fromJsonPath('$.OutboundCommunication.Latest.Id')],
 * });
 * status.next(checkStatus);
 */
export class GetOutboundCommunicationStatus extends NonTerminalAction {
  private readonly props: GetOutboundCommunicationStatusProps;

  constructor(scope: Construct, id: string, props: GetOutboundCommunicationStatusProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_OUTBOUND_COMMUNICATION_STATUS;
  }

  public renderParameters(): object {
    return {
      OutboundCommunicationIds: this.props.communicationIds.map((id) => id.jsonValue),
    };
  }
}
