import type { IReadableBox } from 'aws-cdk-lib/core/lib/helpers-internal';
import { md5hash } from 'aws-cdk-lib/core/lib/helpers-internal';
import { Construct } from 'constructs';
import type { ActionType } from './action-type';
import { MAX_ACTION_IDENTIFIER_LENGTH } from '../../private/constants';
import type { ActionJson } from '../../private/flow-language';
import { warnIfUnreachable } from '../../private/reachability';

/**
 * Properties common to every flow action.
 */
export interface ActionProps {
  /**
   * The identifier this action is given in the flow language, and the name by
   * which other actions transition to it.
   *
   * Must be unique within the flow and at most 50 characters long. Set it for an
   * action you refer to in flow logs, queries or alarms, so that renaming the
   * construct doesn't change it.
   *
   * @default - the construct id, with any character other than letters, digits,
   * spaces, `.`, `_` and `-` removed, shortened with a hash if it's longer than
   * 50 characters
   */
  readonly identifier?: string;
}

/**
 * A single action within an Amazon Connect Customer flow.
 *
 * An action is a node in the flow graph: it does one thing, and — unless it is
 * terminal — names the action to run next. A flow is described by handing its
 * first action to `FlowContent.forFlow` or `FlowContent.forModule`, which walks
 * the transitions to collect every reachable action.
 *
 * Subclass this only to model an action type this library does not yet cover.
 * For a one-off, writing the flow language by hand and passing it straight to
 * the `content` of `CfnContactFlow` is usually less work.
 */
export abstract class Action extends Construct {
  /**
   * The identifier this action is given in the flow language.
   */
  public readonly identifier: string;

  /**
   * The flow language type of this action, for example `MessageParticipant`.
   */
  public readonly actionType: ActionType;

  /**
   * @param scope the construct scope
   * @param id the construct id
   * @param actionType the flow language type of the action; a subclass for an
   * action this library doesn't model yet names it with `ActionType.of`
   * @param props properties common to every action
   */
  constructor(scope: Construct, id: string, actionType: ActionType, props: ActionProps = {}) {
    super(scope, id);
    this.actionType = actionType;

    this.identifier = props.identifier ?? defaultIdentifier(this.node.id);

    // Checked once the whole app is built, against every flow rendered in it.
    this.node.addValidation({
      validate: () => {
        warnIfUnreachable(this);
        return [];
      },
    });
  }

  /**
   * Every action this action can transition to.
   *
   * Used to walk the flow graph; a terminal action returns an empty list.
   */
  public abstract get outboundActions(): Action[];

  /**
   * Render this action's `Parameters` object.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public abstract renderParameters(): object;

  /**
   * Render this action's `Transitions` object.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public abstract renderTransitions(): object;

  /**
   * The boxes holding this action's transitions, so that the rendered content
   * can attribute each transition to the user code that added it.
   *
   * @internal
   */
  public _transitionBoxes(): IReadableBox<unknown>[] {
    return [];
  }

  /**
   * Render this action to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderAction(): object {
    return {
      Identifier: this.identifier,
      Type: this.actionType.name,
      Transitions: this.renderTransitions(),
      Parameters: this.renderParameters(),
    } satisfies ActionJson;
  }
}

/** The characters Amazon Connect Customer accepts in an action identifier, as confirmed by probe. */
const INVALID_IDENTIFIER_CHARACTERS = /[^\p{L}\p{N} ._-]/gu;

/** The length of the hash that shortens an identifier that's too long. */
const IDENTIFIER_HASH_LENGTH = 8;

/**
 * The identifier an action gets when none is given: its construct id, which
 * stays the same when the construct moves to another scope.
 */
function defaultIdentifier(constructId: string): string {
  const cleaned = constructId.replace(INVALID_IDENTIFIER_CHARACTERS, '');
  if (cleaned.length === 0) {
    return md5hash(constructId).slice(0, IDENTIFIER_HASH_LENGTH);
  }
  if (cleaned.length <= MAX_ACTION_IDENTIFIER_LENGTH) {
    return cleaned;
  }
  const hash = md5hash(constructId).slice(0, IDENTIFIER_HASH_LENGTH);
  return cleaned.slice(0, MAX_ACTION_IDENTIFIER_LENGTH - IDENTIFIER_HASH_LENGTH) + hash;
}
