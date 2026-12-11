/**
 * Internal constants shared across the construct library.
 *
 * These mirror hard limits enforced by the Amazon Connect Customer service and are
 * deliberately not part of the public API.
 */

/**
 * The version of the flow language emitted by this library.
 */
export const FLOW_LANGUAGE_VERSION = '2019-10-30';

/**
 * The maximum length of a contact flow or flow module name.
 */
export const MAX_FLOW_NAME_LENGTH = 127;

/**
 * The maximum length of an individual action identifier.
 */
export const MAX_ACTION_IDENTIFIER_LENGTH = 50;

/**
 * The most actions Amazon Connect Customer accepts in one contact flow or flow module.
 */
export const MAX_ACTIONS_PER_FLOW = 250;

/**
 * The longest serialized content, in characters, Amazon Connect Customer accepts for
 * one contact flow or flow module.
 */
export const MAX_FLOW_CONTENT_LENGTH = 524_288;
