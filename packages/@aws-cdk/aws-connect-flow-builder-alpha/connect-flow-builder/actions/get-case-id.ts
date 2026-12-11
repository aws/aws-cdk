import type { Construct } from 'constructs';
import type { ActionProps } from './base/action';
import { ActionErrorType, ActionType } from './base/action-type';
import { NonTerminalAction } from './base/non-terminal-action';
import { omitUndefined } from '../private/render';

/**
 * Which contact a `GetCaseId` action looks up the case for.
 */
export enum CaseContactToSearch {
  /**
   * The contact running the flow.
   */
  CURRENT = 'Current',

  /**
   * The first contact in the chain the current contact belongs to.
   */
  INITIAL = 'Initial',

  /**
   * The contact before the current one in its chain.
   */
  PREVIOUS = 'Previous',

  /**
   * The contact related to the current one, such as the original contact of a
   * callback.
   */
  RELATED = 'Related',

  /**
   * The task contact associated with the current one.
   */
  TASK = 'Task',
}

/**
 * Which contact a `GetCaseId` action links to the case it found.
 */
export enum CaseContactToLink {
  /**
   * The contact running the flow.
   */
  CURRENT = 'Current',

  /**
   * The contact related to the current one.
   */
  RELATED = 'Related',
}

/**
 * Properties for a `GetCaseId` action.
 */
export interface GetCaseIdProps extends ActionProps {
  /**
   * The contact whose case to find.
   */
  readonly contactToSearch: CaseContactToSearch;

  /**
   * Link a contact to the case once it is found.
   *
   * Rendered as `LinkContactToCase: "true"` plus `ContactToLink`. Setting it
   * also makes `ActionErrorType.CONTACT_NOT_LINKED` a required error transition.
   *
   * @default - no contact is linked; rendered as `LinkContactToCase: "false"`
   */
  readonly contactToLink?: CaseContactToLink;
}

/**
 * Finds the case a contact is linked to and makes its id available to the rest
 * of the flow.
 *
 * Amazon Connect Customer requires `ActionErrorType.NO_MATCHING_ERROR`,
 * `ActionErrorType.MULTIPLE_FOUND` and `ActionErrorType.NONE_FOUND` to be
 * routed, plus `ActionErrorType.CONTACT_NOT_LINKED` when `contactToLink` is
 * set, and refuses any other error. This library falls the required ones
 * through to `next` when they are not handled explicitly.
 *
 * @example
 * declare const updateCase: connectflows.UpdateCase;
 * declare const createCase: connectflows.CreateCase;
 *
 * const find = new connectflows.GetCaseId(this, 'FindCase', {
 *   contactToSearch: connectflows.CaseContactToSearch.PREVIOUS,
 *   contactToLink: connectflows.CaseContactToLink.CURRENT,
 * });
 * find.addErrorTransition(connectflows.ActionErrorType.NONE_FOUND, createCase);
 * find.next(updateCase);
 */
export class GetCaseId extends NonTerminalAction {
  private readonly props: GetCaseIdProps;

  constructor(scope: Construct, id: string, props: GetCaseIdProps) {
    super(scope, id, props);

    this.props = props;
  }

  public get actionType(): ActionType {
    return ActionType.GET_CASE_ID;
  }

  protected get requiredErrorTypes(): ActionErrorType[] {
    const required = [
      ActionErrorType.NO_MATCHING_ERROR,
      ActionErrorType.MULTIPLE_FOUND,
      ActionErrorType.NONE_FOUND,
    ];
    return this.props.contactToLink !== undefined ? [...required, ActionErrorType.CONTACT_NOT_LINKED] : required;
  }

  public renderParameters(): object {
    return omitUndefined({
      LinkContactToCase: `${this.props.contactToLink !== undefined}`,
      ContactToLink: this.props.contactToLink,
      ContactToSearch: this.props.contactToSearch,
    });
  }
}
