import { ValidationError } from 'aws-cdk-lib';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { DurationValue } from '../duration-value';
import type { ParameterValue } from '../parameter-value';
import type { Action, ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { Condition } from './base/condition';
import { NonTerminalAction } from './base/non-terminal-action';
import { renderDurationString } from '../private/duration';
import type { UserPoolValue } from '../resource-values';

/**
 * Properties for an `AuthenticateParticipant` action.
 */
export interface AuthenticateParticipantProps extends ActionProps {
  /**
   * The Amazon Cognito user pool the customer signs in with, as its ARN.
   */
  readonly userPool: UserPoolValue;

  /**
   * The id of the user pool app client to sign in through.
   */
  readonly appClientId: ParameterValue;

  /**
   * The Customer Profiles object type that maps the signed-in identity to a
   * customer profile.
   */
  readonly profileObjectTypeName: ParameterValue;

  /**
   * How long the customer has to sign in. Documented as between 3 and 15
   * minutes.
   *
   * Amazon Connect Customer currently rejects a reference here, so use a fixed
   * `Duration`; a reference would have to resolve to a number of minutes.
   */
  readonly timeLimit: DurationValue;
}

/**
 * Asks a chat customer to sign in with Amazon Cognito, and links the contact to
 * their customer profile once they have.
 *
 * Only valid in a flow of type `CONTACT_FLOW`.
 *
 * Amazon Connect Customer requires the opt-out branch to be routed, so call
 * `whenOptedOut` once. It also requires exactly two error transitions,
 * `ActionErrorType.NO_MATCHING_ERROR` and `ActionErrorType.TIME_LIMIT_EXCEEDED`,
 * which this library falls through to `next` when they are not handled
 * explicitly.
 *
 * @example
 * declare const anonymous: connectflows.TransferContactToQueue;
 * declare const authenticated: connectflows.TransferContactToQueue;
 *
 * const signIn = new connectflows.AuthenticateParticipant(this, 'SignIn', {
 *   userPool: connectflows.UserPoolValue.fromString(
 *     'arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE',
 *   ),
 *   appClientId: connectflows.ParameterValue.fromString('1example23456789'),
 *   profileObjectTypeName: connectflows.ParameterValue.fromString('CognitoIdentity'),
 *   timeLimit: connectflows.DurationValue.of(Duration.minutes(5)),
 * });
 * signIn.whenOptedOut(anonymous);
 * signIn.next(authenticated);
 */
export class AuthenticateParticipant extends NonTerminalAction {
  private readonly props: AuthenticateParticipantProps;
  private routesOptedOut = false;

  constructor(scope: Construct, id: string, props: AuthenticateParticipantProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.AUTHENTICATE_PARTICIPANT;
  }

  /**
   * Continue the flow with `action` when the customer chose not to sign in.
   *
   * @param action the action to run for a customer who opted out
   */
  public whenOptedOut(action: Action): void {
    if (this.routesOptedOut) {
      throw new ValidationError(
        lit`DuplicateOptedOutBranch`,
        `action ${JSON.stringify(this.identifier)} already has that branch; call whenOptedOut() only once`,
        this,
      );
    }
    this.routesOptedOut = true;
    this.addConditionTransition(Condition.isEqualTo('OptedOut'), action);
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.TIME_LIMIT_EXCEEDED];
  }

  public renderTransitions(): object {
    if (!this.routesOptedOut) {
      throw new ValidationError(
        lit`AuthenticateParticipantMissingBranch`,
        `action ${JSON.stringify(this.identifier)} must route its opt-out branch, but whenOptedOut() was not called; ` +
          'Amazon Connect rejects an AuthenticateParticipant without it',
        this,
      );
    }

    return super.renderTransitions();
  }

  public renderParameters(): object {
    return {
      CognitoConfiguration: {
        UserPoolArn: this.props.userPool.jsonValue,
        AppClientId: this.props.appClientId.jsonValue,
      },
      CustomerProfilesConfiguration: {
        ObjectTypeName: this.props.profileObjectTypeName.jsonValue,
      },
      TimeLimitMinutes: renderDurationString(this.props.timeLimit, 'minutes', 'timeLimit'),
    };
  }
}
