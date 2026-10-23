import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * The operand of the branch taken when the caller is enrolled in voice
 * authentication.
 */
const ENROLLED = 'Enrolled';

/**
 * The operand of the branch taken when the caller has not been enrolled in voice
 * authentication.
 */
const NOT_ENROLLED = 'NotEnrolled';

/**
 * The operand of the branch taken when the caller has opted out of voice
 * authentication.
 */
const OPTED_OUT = 'OptedOut';

/**
 * The operand of the branch taken when the caller's voice matched their
 * enrolment.
 */
const AUTHENTICATED = 'Authenticated';

/**
 * The operand of the branch taken when the caller's voice did not match their
 * enrolment.
 */
const NOT_AUTHENTICATED = 'NotAuthenticated';

/**
 * The operand of the branch taken when Voice ID heard too little to decide.
 */
const INCONCLUSIVE = 'Inconclusive';

/**
 * The operand of the branch taken when the caller's fraud risk score met the
 * threshold.
 */
const HIGH_RISK = 'HighRisk';

/**
 * The operand of the branch taken when the caller's fraud risk score stayed
 * under the threshold.
 */
const LOW_RISK = 'LowRisk';

/**
 * Which of Amazon Connect Voice ID's three results a `CheckVoiceId` action
 * branches on.
 *
 * The member values are verbatim the strings emitted in the flow language JSON.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-checkvoiceid.html
 */
export enum CheckVoiceIdOption {
  /**
   * Whether the caller is enrolled in voice authentication at all.
   *
   * Requires `whenEnrolled`, `whenNotEnrolled` and `whenOptedOut`. Amazon Connect Customer
   * does not charge for checking enrolment status, so this is the cheap check to
   * put in front of the others.
   */
  ENROLLMENT_STATUS = 'enrollmentStatus',

  /**
   * Whether the caller's voice matches the enrolment Voice ID holds for them.
   *
   * Requires `whenAuthenticated`, `whenNotAuthenticated`, `whenInconclusive`,
   * `whenNotEnrolled` and `whenOptedOut`. Amazon Connect Customer does not charge when the
   * result is inconclusive, not enrolled or opted out.
   */
  VOICE_AUTHENTICATION = 'voiceAuthentication',

  /**
   * Whether the caller's voice matches a fraudster on a watchlist.
   *
   * Requires `whenHighRisk`, `whenLowRisk` and `whenInconclusive`.
   */
  FRAUD_DETECTION = 'fraudDetection',
}

/**
 * The results each option produces, which is exactly the set of branches Amazon
 * Connect requires that option to route.
 */
const BRANCHES_BY_OPTION: { [option: string]: string[] } = {
  [CheckVoiceIdOption.ENROLLMENT_STATUS]: [ENROLLED, NOT_ENROLLED, OPTED_OUT],
  [CheckVoiceIdOption.VOICE_AUTHENTICATION]: [
    AUTHENTICATED,
    NOT_AUTHENTICATED,
    INCONCLUSIVE,
    NOT_ENROLLED,
    OPTED_OUT,
  ],
  [CheckVoiceIdOption.FRAUD_DETECTION]: [HIGH_RISK, LOW_RISK, INCONCLUSIVE],
};

/**
 * The method that routes each result, so that a message can name the call the
 * user should make rather than the operand this library sends.
 */
const BRANCH_METHODS: { [operand: string]: string } = {
  [ENROLLED]: 'whenEnrolled',
  [NOT_ENROLLED]: 'whenNotEnrolled',
  [OPTED_OUT]: 'whenOptedOut',
  [AUTHENTICATED]: 'whenAuthenticated',
  [NOT_AUTHENTICATED]: 'whenNotAuthenticated',
  [INCONCLUSIVE]: 'whenInconclusive',
  [HIGH_RISK]: 'whenHighRisk',
  [LOW_RISK]: 'whenLowRisk',
};

/**
 * Properties for a `CheckVoiceId` action.
 */
export interface CheckVoiceIdProps extends ActionProps {
  /**
   * Which of Voice ID's three results to branch on.
   *
   * This chooses the question the action asks, and with it the exact set of
   * branches that must be routed — the three options do not share a result set.
   * Amazon Connect Customer rejects an action without an option.
   */
  readonly option: CheckVoiceIdOption;
}

/**
 * Branches the flow on what Amazon Connect Voice ID made of the caller's voice.
 *
 * The action reads a result Voice ID has already produced rather than producing
 * one itself, so it needs a `StartVoiceIdStream` earlier in the flow to have sent
 * Voice ID the audio, and enough of that audio to have been analysed — Voice ID
 * needs about ten seconds of speech before it can authenticate, and answers
 * `whenInconclusive` until it has them.
 *
 * `option` chooses which of the three results is checked, and **every** branch
 * that option produces must be routed: Amazon Connect Customer requires the branches to be
 * exactly the option's own set, so a missing one, a repeated one, or one belonging
 * to a different option is rejected. Route the results you do not care about at
 * whatever you gave `next`.
 *
 * Only the voice channel is supported. On a chat or task contact the action takes
 * `ActionErrorType.NO_MATCHING_ERROR`, which is also the branch an unmatched
 * result takes — unlike the other branching actions, Connect Customer rejects a
 * `CheckVoiceId` that routes `ActionErrorType.NO_MATCHING_CONDITION` at all.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 * declare const toAgent: connectflows.TransferContactToAgent;
 * declare const enrolWithAnAgent: connectflows.TransferContactToAgent;
 * declare const askSecurityQuestions: connectflows.GetParticipantInput;
 *
 * const check = new connectflows.CheckVoiceId(this, 'CheckCaller', {
 *   option: connectflows.CheckVoiceIdOption.VOICE_AUTHENTICATION,
 * });
 * check.whenAuthenticated(toAgent);
 * check.whenNotAuthenticated(askSecurityQuestions);
 * check.whenInconclusive(askSecurityQuestions);
 * check.whenNotEnrolled(enrolWithAnAgent);
 * check.whenOptedOut(askSecurityQuestions);
 * check.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/flow-control-actions-checkvoiceid.html
 */
export class CheckVoiceId extends NonTerminalAction {
  private readonly option: CheckVoiceIdOption;
  private readonly routed = new Set<string>();

  constructor(scope: Construct, id: string, props: CheckVoiceIdProps) {
    super(scope, id, props);
    this.option = props.option;
  }

  public get actionType(): ActionType {
    return ActionType.CHECK_VOICE_ID;
  }

  /**
   * Continue the flow with `action` when the caller is enrolled in voice
   * authentication.
   *
   * Required by `CheckVoiceIdOption.ENROLLMENT_STATUS`, and rejected by the other
   * two options.
   *
   * @param action the action to run when the caller is enrolled
   */
  public whenEnrolled(action: Action): void {
    this.addBranch(ENROLLED, action);
  }

  /**
   * Continue the flow with `action` when the caller has not been enrolled in
   * voice authentication.
   *
   * Required by both `CheckVoiceIdOption.ENROLLMENT_STATUS` and
   * `CheckVoiceIdOption.VOICE_AUTHENTICATION`, and rejected by
   * `CheckVoiceIdOption.FRAUD_DETECTION`. Route it at whatever enrols the caller
   * — an agent, usually — since there is nothing for Voice ID to compare the
   * voice against until they are.
   *
   * @param action the action to run when the caller is not enrolled
   */
  public whenNotEnrolled(action: Action): void {
    this.addBranch(NOT_ENROLLED, action);
  }

  /**
   * Continue the flow with `action` when the caller has opted out of voice
   * authentication.
   *
   * Required by both `CheckVoiceIdOption.ENROLLMENT_STATUS` and
   * `CheckVoiceIdOption.VOICE_AUTHENTICATION`, and rejected by
   * `CheckVoiceIdOption.FRAUD_DETECTION`.
   *
   * @param action the action to run when the caller has opted out
   */
  public whenOptedOut(action: Action): void {
    this.addBranch(OPTED_OUT, action);
  }

  /**
   * Continue the flow with `action` when the caller's voice matched their
   * enrolment.
   *
   * Required by `CheckVoiceIdOption.VOICE_AUTHENTICATION`, and rejected by the
   * other two options. Taken when the authentication score reached the threshold
   * configured for the instance.
   *
   * @param action the action to run when the caller was authenticated
   */
  public whenAuthenticated(action: Action): void {
    this.addBranch(AUTHENTICATED, action);
  }

  /**
   * Continue the flow with `action` when the caller's voice did not match their
   * enrolment.
   *
   * Required by `CheckVoiceIdOption.VOICE_AUTHENTICATION`, and rejected by the
   * other two options. Taken when the authentication score fell short of the
   * threshold configured for the instance.
   *
   * @param action the action to run when the caller was not authenticated
   */
  public whenNotAuthenticated(action: Action): void {
    this.addBranch(NOT_AUTHENTICATED, action);
  }

  /**
   * Continue the flow with `action` when Voice ID heard too little of the caller
   * to decide.
   *
   * Required by both `CheckVoiceIdOption.VOICE_AUTHENTICATION` and
   * `CheckVoiceIdOption.FRAUD_DETECTION`, and rejected by
   * `CheckVoiceIdOption.ENROLLMENT_STATUS`. The usual cause is that the caller has
   * not yet spoken for the ten seconds Voice ID needs, so a flow that checks early
   * should treat this as "ask again later" rather than as a failure.
   *
   * @param action the action to run when the result was inconclusive
   */
  public whenInconclusive(action: Action): void {
    this.addBranch(INCONCLUSIVE, action);
  }

  /**
   * Continue the flow with `action` when the caller's voice matched a fraudster
   * on a watchlist closely enough to meet the risk threshold.
   *
   * Required by `CheckVoiceIdOption.FRAUD_DETECTION`, and rejected by the other
   * two options.
   *
   * @param action the action to run when the caller is high risk
   */
  public whenHighRisk(action: Action): void {
    this.addBranch(HIGH_RISK, action);
  }

  /**
   * Continue the flow with `action` when the caller's fraud risk score stayed
   * under the threshold.
   *
   * Required by `CheckVoiceIdOption.FRAUD_DETECTION`, and rejected by the other
   * two options.
   *
   * @param action the action to run when the caller is low risk
   */
  public whenLowRisk(action: Action): void {
    this.addBranch(LOW_RISK, action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderTransitions(): object {
    // Amazon Connect rejects a CheckVoiceId that carries this error at all,
    // rather than falling it through to the default transition as the other
    // branching actions do: "Invalid Action error. Error: NoMatchingCondition".

    const missing = BRANCHES_BY_OPTION[this.option].filter((operand) => !this.routed.has(operand));
    if (missing.length > 0) {
      throw new ValidationError(
        lit`VoiceIdMissingBranch`,
        `action ${JSON.stringify(this.identifier)} must route every branch of ${JSON.stringify(this.option)}, but ` +
          `${missing.map((operand) => `${BRANCH_METHODS[operand]}()`).join(', ')} ` +
          'was not called; Amazon Connect rejects a CheckVoiceId with any other set of them',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      CheckVoiceIdOption: this.option,
    };
  }

  /**
   * Route one result, refusing both a result the chosen option never produces and
   * a second call for a result already routed — Amazon Connect Customer rejects either.
   */
  private addBranch(operand: string, action: Action): void {
    if (this.routed.has(operand)) {
      throw new ValidationError(
        lit`DuplicateVoiceIdBranch`,
        `action ${JSON.stringify(this.identifier)} already routes that result; ` +
          `call ${BRANCH_METHODS[operand]}() only once`,
        this,
      );
    }

    this.routed.add(operand);
    this.addConditionTransition(Condition.isEqualTo(operand), action);
  }
}
