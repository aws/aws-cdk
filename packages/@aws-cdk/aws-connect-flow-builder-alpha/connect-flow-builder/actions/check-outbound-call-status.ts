import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * The operand of the branch taken when a person answered.
 */
const CALL_ANSWERED = 'CallAnswered';

/**
 * The operand of the branch taken when a voicemail with a beep was detected.
 */
const VOICEMAIL_BEEP = 'VoicemailBeep';

/**
 * The operand of the branch taken when a voicemail with no detectable beep was
 * reached.
 */
const VOICEMAIL_NO_BEEP = 'VoicemailNoBeep';

/**
 * The operand of the branch taken when Amazon Connect Customer could not tell.
 */
const NOT_DETECTED = 'NotDetected';

/**
 * Properties for a `CheckOutboundCallStatus` action.
 */
export interface CheckOutboundCallStatusProps extends ActionProps {}

/**
 * Branches an outbound flow on what answered the call.
 *
 * This is the answering machine detection result, so it only means anything for
 * a contact dialled by an outbound campaign.
 *
 * All four branches must be routed. Amazon Connect Customer rejects the action with any
 * other number of them, so unlike the other branching actions this one cannot
 * lean on `next` to catch the results you did not name — route the ones you do
 * not care about at the same action you gave `next`.
 *
 * Note that a result with no matching branch raises
 * `ActionErrorType.NO_MATCHING_ERROR`, not `NO_MATCHING_CONDITION` as the other
 * branching actions do.
 *
 * @example
 * declare const end: connectflows.EndFlowExecution;
 * declare const talkToPerson: connectflows.MessageParticipant;
 * declare const leaveMessage: connectflows.MessageParticipant;
 *
 * const status = new connectflows.CheckOutboundCallStatus(this, 'CheckProgress');
 * status.whenCallAnswered(talkToPerson);
 * status.whenVoicemailBeep(leaveMessage);
 * status.whenVoicemailNoBeep(end);
 * status.whenNotDetected(end);
 * status.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-checkoutboundcallstatus.html
 */
export class CheckOutboundCallStatus extends NonTerminalAction {
  private routesCallAnswered = false;
  private routesVoicemailBeep = false;
  private routesVoicemailNoBeep = false;
  private routesNotDetected = false;

  constructor(scope: Construct, id: string, props: CheckOutboundCallStatusProps = {}) {
    super(scope, id, props);
  }

  public get actionType(): ActionType {
    return ActionType.CHECK_OUTBOUND_CALL_STATUS;
  }

  /**
   * Continue the flow with `action` when a person answered the call.
   *
   * @param action the action to run when the call was answered
   */
  public whenCallAnswered(action: Action): void {
    this.routesCallAnswered = this.claimBranch(this.routesCallAnswered, 'whenCallAnswered');
    this.addConditionTransition(Condition.isEqualTo(CALL_ANSWERED), action);
  }

  /**
   * Continue the flow with `action` when the call reached a voicemail and a beep
   * was detected.
   *
   * This is the branch to leave a recorded message on, since the beep is what
   * says the voicemail is ready to record.
   *
   * @param action the action to run when a voicemail beep was heard
   */
  public whenVoicemailBeep(action: Action): void {
    this.routesVoicemailBeep = this.claimBranch(this.routesVoicemailBeep, 'whenVoicemailBeep');
    this.addConditionTransition(Condition.isEqualTo(VOICEMAIL_BEEP), action);
  }

  /**
   * Continue the flow with `action` when the call reached a voicemail but no beep
   * was detected, or the beep could not be identified.
   *
   * @param action the action to run when a voicemail without a beep was reached
   */
  public whenVoicemailNoBeep(action: Action): void {
    this.routesVoicemailNoBeep = this.claimBranch(this.routesVoicemailNoBeep, 'whenVoicemailNoBeep');
    this.addConditionTransition(Condition.isEqualTo(VOICEMAIL_NO_BEEP), action);
  }

  /**
   * Continue the flow with `action` when Amazon Connect Customer could not tell whether a
   * person or a machine answered.
   *
   * Long silences and heavy background noise are the usual causes.
   *
   * @param action the action to run when the result was inconclusive
   */
  public whenNotDetected(action: Action): void {
    this.routesNotDetected = this.claimBranch(this.routesNotDetected, 'whenNotDetected');
    this.addConditionTransition(Condition.isEqualTo(NOT_DETECTED), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderTransitions(): object {
    const missing = [
      ...this.routesCallAnswered ? [] : ['whenCallAnswered()'],
      ...this.routesVoicemailBeep ? [] : ['whenVoicemailBeep()'],
      ...this.routesVoicemailNoBeep ? [] : ['whenVoicemailNoBeep()'],
      ...this.routesNotDetected ? [] : ['whenNotDetected()'],
    ];
    if (missing.length > 0) {
      throw new ValidationError(
        lit`OutboundCallStatusMissingBranch`,
        `action ${JSON.stringify(this.identifier)} must route all four of its branches, but ${missing.join(', ')} ` +
          'was not called; Amazon Connect rejects a CheckOutboundCallStatus with any other number of them',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {};
  }

  /**
   * Record that one of the four branches has been routed, refusing a second call
   * that would render the same condition twice.
   */
  private claimBranch(alreadyRouted: boolean, methodName: string): boolean {
    if (alreadyRouted) {
      throw new ValidationError(
        lit`DuplicateOutboundCallStatusBranch`,
        `action ${JSON.stringify(this.identifier)} already has that branch; call ${methodName}() only once`,
        this,
      );
    }
    return true;
  }
}
