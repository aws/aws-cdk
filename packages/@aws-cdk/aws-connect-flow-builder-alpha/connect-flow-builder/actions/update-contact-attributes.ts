import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { requireNonEmpty } from '../private/checks';
import { omitUndefined } from '../private/render';

/**
 * Which contact an `UpdateContactAttributes` action writes to.
 *
 * `ContactDataTarget` is the same two values for `UpdateContactData`.
 *
 * @see ContactDataTarget
 */
export enum ContactAttributesTarget {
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
 * Properties for an `UpdateContactAttributes` action.
 */
export interface UpdateContactAttributesProps extends ActionProps {
  /**
   * The attributes to set on the contact, keyed by attribute name.
   *
   * Values may be literals or references resolved at contact time, so an
   * attribute can carry data from an earlier action — a participant's stored
   * input, or a field returned by a Lambda function.
   *
   * Later actions read an attribute back with `ParameterValue.fromJsonPath('$.Attributes.<name>')`, and it
   * is visible to the agent in their contact panel.
   */
  readonly attributes: { [key: string]: ParameterValue };

  /**
   * Which contact to write the attributes to.
   *
   * @default - the service default of `ContactAttributesTarget.CURRENT`
   */
  readonly targetContact?: ContactAttributesTarget;
}

/**
 * Sets attributes on a contact.
 *
 * Contact attributes are the flow's memory: they carry data from one action to
 * the next, survive a transfer to another flow, and are shown to the agent who
 * takes the contact.
 *
 * @example
 * declare const end: connectflows.DisconnectParticipant;
 *
 * const remember = new connectflows.UpdateContactAttributes(this, 'Remember', {
 *   attributes: {
 *     tier: connectflows.ParameterValue.fromString('gold'),
 *   },
 * });
 * remember.next(end);
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/contact-actions-updatecontactattributes.html
 */
export class UpdateContactAttributes extends NonTerminalAction {
  private readonly props: UpdateContactAttributesProps;

  constructor(scope: Construct, id: string, props: UpdateContactAttributesProps) {
    super(scope, id, props);

    requireNonEmpty(lit`UpdateContactAttributesWithoutAttributes`, props.attributes, 'attributes', this);
    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.UPDATE_CONTACT_ATTRIBUTES;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return omitUndefined({
      Attributes: Object.fromEntries(
        Object.entries(this.props.attributes).map(([name, value]) => [name, value.jsonValue]),
      ),
      TargetContact: this.props.targetContact,
    });
  }
}
