import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { requireNonEmpty } from '../private/checks';

/**
 * Properties for a `TagContact` action.
 */
export interface TagContactProps extends ActionProps {
  /**
   * The tags to set on the contact, keyed by tag key.
   *
   * At least one tag is required; Amazon Connect Customer rejects an empty collection.
   * Either all of them are set or none are, so a flow never ends up with half of
   * this map applied.
   *
   * A key may itself be a JSON path — pass `'$.Attributes.tierTagKey'` as the
   * key — which is why the keys are plain strings rather than a stronger type.
   */
  readonly tags: { [key: string]: ParameterValue };
}

/**
 * Sets user-defined tags on the contact.
 *
 * Tags set here are user-defined ones. The `aws:` prefixed system tags are
 * created by AWS services and cannot be written or removed from a flow.
 *
 * Setting a tag that already exists overwrites it, and tags set by an earlier
 * action in the flow survive — use `UntagContact` to take one off.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const tag = new connectflows.TagContact(this, 'TagVip', {
 *   tags: {
 *     tier: connectflows.ParameterValue.fromString('gold'),
 *     campaign: connectflows.ParameterValue.fromJsonPath('$.Attributes.campaignId'),
 *   },
 * });
 * tag.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-tagcontact.html
 */
export class TagContact extends NonTerminalAction {
  private readonly tags: { [key: string]: ParameterValue };

  constructor(scope: Construct, id: string, props: TagContactProps) {
    super(scope, id, props);

    requireNonEmpty(lit`TagContactWithoutTags`, props.tags, 'tags', this);
    this.tags = props.tags;
  }

  public get actionType(): ActionType {
    return ActionType.TAG_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      Tags: Object.fromEntries(
        Object.entries(this.tags).map(([key, value]) => [key, value.jsonValue]),
      ),
    };
  }
}
