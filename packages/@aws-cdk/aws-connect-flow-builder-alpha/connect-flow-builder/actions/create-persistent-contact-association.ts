import type { Construct } from 'constructs';
import type { ParameterValue } from '../parameter-value';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';

/**
 * How much of an earlier chat a persistent chat brings back.
 */
export enum PersistentChatRehydrationType {
  /**
   * The whole of the earlier chat session.
   */
  ENTIRE_PAST_SESSION = 'Entire Past Session',

  /**
   * Only the earlier contact segment the source contact id names.
   */
  FROM_SEGMENT = 'From Segment',
}

/**
 * Properties for a `CreatePersistentContactAssociation` action.
 */
export interface CreatePersistentContactAssociationProps extends ActionProps {
  /**
   * The earlier chat contact to continue from.
   *
   * Must be a reference, such as a contact attribute set by the application
   * that started the chat. Amazon Connect Customer rejects a literal id.
   */
  readonly sourceContactId: ParameterValue;

  /**
   * How much of the earlier chat to bring back.
   */
  readonly rehydrationType: PersistentChatRehydrationType;
}

/**
 * Turns the current chat into a persistent chat, so the participant sees the
 * transcript of an earlier chat and the conversation carries on from it.
 *
 * Amazon Connect Customer requires exactly one error transition,
 * `ActionErrorType.NO_MATCHING_ERROR`, and this library falls it through to
 * `next` when it is not handled explicitly.
 *
 * @example
 * declare const toQueue: connectflows.TransferContactToQueue;
 *
 * const persist = new connectflows.CreatePersistentContactAssociation(this, 'ContinueChat', {
 *   sourceContactId: connectflows.ParameterValue.fromJsonPath('$.Attributes.previousContactId'),
 *   rehydrationType: connectflows.PersistentChatRehydrationType.ENTIRE_PAST_SESSION,
 * });
 * persist.next(toQueue);
 */
export class CreatePersistentContactAssociation extends NonTerminalAction {
  private readonly props: CreatePersistentContactAssociationProps;

  constructor(scope: Construct, id: string, props: CreatePersistentContactAssociationProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.CREATE_PERSISTENT_CONTACT_ASSOCIATION;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    return [ActionErrorType.NO_MATCHING_ERROR];
  }

  public renderParameters(): object {
    return {
      SourceContactId: this.props.sourceContactId.jsonValue,
      RehydrationType: this.props.rehydrationType,
    };
  }
}
