import { Tokenization } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined, renderParameterValueMap } from '../private/render';

/**
 * Properties for a `GetCustomerProfileRecommendations` action.
 */
export interface GetCustomerProfileRecommendationsProps extends ActionProps {
  /**
   * The customer profile to get recommendations for, as a profile id or a
   * reference to one.
   */
  readonly profileId: ParameterValue;

  /**
   * The name of the Customer Profiles recommender to ask. Must be static.
   */
  readonly recommenderName: string;

  /**
   * How many recommendations to return. Documented as between 1 and 3. Must be
   * static.
   */
  readonly maxResults: number;

  /**
   * Context to pass to the recommender, keyed by name.
   *
   * @default - no context is passed
   */
  readonly context?: { [name: string]: ParameterValue };

  /**
   * The attributes of each recommended item to return.
   *
   * @default - the recommender's default attributes
   */
  readonly recommendationAttributes?: string[];
}

/**
 * Asks an Amazon Connect Customer Profiles recommender for recommendations for a
 * customer profile, and makes them available to the rest of the flow.
 *
 * Amazon Connect Customer requires exactly two error transitions,
 * `ActionErrorType.NO_MATCHING_ERROR` and `ActionErrorType.NONE_FOUND_ERROR`,
 * and this library falls them through to `next` when they are not handled
 * explicitly.
 *
 * @example
 * declare const offer: connectflows.MessageParticipant;
 *
 * const recommend = new connectflows.GetCustomerProfileRecommendations(this, 'Recommend', {
 *   profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
 *   recommenderName: 'next-best-offer',
 *   maxResults: 1,
 * });
 * recommend.next(offer);
 */
export class GetCustomerProfileRecommendations extends NonTerminalAction {
  private readonly props: GetCustomerProfileRecommendationsProps;

  constructor(scope: Construct, id: string, props: GetCustomerProfileRecommendationsProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CUSTOMER_PROFILE_RECOMMENDATIONS;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR, ActionErrorType.NONE_FOUND_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      ProfileId: this.props.profileId.jsonValue,
      RecommenderName: this.props.recommenderName,
      MaxResults: Tokenization.stringifyNumber(this.props.maxResults),
      Context: this.props.context !== undefined ? renderParameterValueMap(this.props.context) : undefined,
      RecommendationAttributes: this.props.recommendationAttributes,
    });
  }
}
