import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { requireNonEmpty } from '../private/checks';

/**
 * Properties for an `UntagContact` action.
 */
export interface UntagContactProps extends ActionProps {
  /**
   * The keys of the tags to remove from the contact.
   *
   * At least one key is required; Amazon Connect Customer rejects an empty list. Either
   * all of them are removed or none are.
   *
   * Only user-defined tags can be removed. Naming an `aws:` prefixed system tag,
   * or a tag the contact does not carry, is not something the service reports
   * back to the flow.
   */
  readonly tagKeys: ParameterValue[];
}

/**
 * Removes user-defined tags from the contact.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const untag = new connectflows.UntagContact(this, 'ForgetTier', {
 *   tagKeys: [connectflows.ParameterValue.fromString('tier')],
 * });
 * untag.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/contact-actions-untagcontact.html
 */
export class UntagContact extends NonTerminalAction {
  private readonly tagKeys: ParameterValue[];

  constructor(scope: Construct, id: string, props: UntagContactProps) {
    super(scope, id, props);

    requireNonEmpty(lit`UntagContactWithoutTagKeys`, props.tagKeys, 'tagKeys', this);
    this.tagKeys = props.tagKeys;
  }

  public get actionType(): ActionType {
    return ActionType.UNTAG_CONTACT;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      TagKeys: this.tagKeys.map((key) => key.jsonValue),
    };
  }
}
