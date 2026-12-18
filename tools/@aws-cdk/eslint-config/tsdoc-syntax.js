// @ts-check
import fs from 'fs';
import { TSDocConfiguration, TSDocParser, TSDocTagDefinition, TSDocTagSyntaxKind } from '@microsoft/tsdoc';

/**
 * ESLint rule that checks doc comments.
 *
 * It reports TSDoc syntax errors, because jsii parses doc comments with TSDoc. We do not use
 * `eslint-plugin-tsdoc` because it cannot skip messages in parts of a comment that are not TSDoc.
 *
 * `eslint --fix` fixes a `@param` without the hyphen after the name, a colon after a block tag
 * (`@default: 1`), tag lines that only repeat what TypeScript declares (`@private`, `@interface Foo`)
 * and comments that only hold `@inheritDoc`.
 *
 * Tags that are neither TSDoc tags nor defined in `tsdoc.json` are errors (`tsdoc-undefined-tag`).
 * A tag that is only used by another tool must be added to `tsdoc.json` first.
 *
 * Code inside `@example` is not TSDoc, so messages located there are skipped. Values of `@default`
 * are written as plain text (`@default {}`), so messages located in them are skipped too.
 *
 * It also reports doc comment conventions that TSDoc does not check:
 * - tags we do not use, such as JSDoc type tags or misspelled tags (see `PROHIBITED_TAGS`).
 * - an `@inheritDoc` in a comment with no other text, because members inherit docs without it.
 * - a `@default` value written entirely in backticks.
 */
const VERBATIM_TAGS = new Set(['@example', '@default']);

/**
 * Tags we do not use, with what to do instead. The check is case-sensitive, so it also catches a
 * misspelled case such as `@See`.
 */
const typescriptDeclaresThis = 'TypeScript already declares this';
const PROHIBITED_TAGS = new Map(Object.entries({
  ...Object.fromEntries(['@augments', '@callback', '@class', '@enum', '@export', '@extends', '@implements', '@interface',
    '@memberof', '@override', '@prop', '@property', '@protected', '@type', '@typedef'].map((t) => [t, typescriptDeclaresThis])),
  '@attributes': 'use @attribute',
  '@external': 'use @see for links',
  '@maximum': 'write it as prose',
  '@maxLength': 'write it as prose',
  '@minimum': 'write it as prose',
  '@note': 'write it as prose',
  '@parm': 'use @param',
  '@params': 'use @param',
  '@pattern': 'write it as prose',
  '@private': typescriptDeclaresThis,
  '@remarks': 'paragraphs after the summary are the remarks',
  '@required': 'the type already says whether a property is optional',
  '@return': 'use @returns',
  '@See': 'use @see',
  '@stateful': 'nothing reads it',
  '@stateless': 'nothing reads it',
  '@summary': 'the first paragraph is the summary',
  '@template': 'use @typeParam',
  '@TODO': 'use a TODO code comment',
}));

const BARE_INHERITDOC = 'a member without docs already inherits them; use it only to add text to the inherited docs';

/** Whether `message` is about an undefined tag that is already reported as a prohibited tag. */
function isReportedAsProhibited(/** @type{any} */ message) {
  if (message.messageId !== 'tsdoc-undefined-tag') { return false; }
  const tag = /"(@[A-Za-z]+)"/.exec(message.unformattedText)?.[1];
  return tag !== undefined && PROHIBITED_TAGS.has(tag);
}

/** Whether `tag` is an `@inheritDoc` (in any case) in a comment that has no other text. */
function isBareInheritDoc(/** @type{string} */ tag, /** @type{string} */ text) {
  if (tag.toLowerCase() !== '@inheritdoc') { return false; }
  return text.replace(/^\s*\/\*\*|\*\/\s*$/g, '').replace(/^\s*\*/gm, '').replace(/@inheritdoc/i, '').trim() === '';
}

/** Tags whose line can be deleted, because TypeScript already declares what they say. */
const DELETABLE_TAGS = new Set(['@augments', '@callback', '@class', '@enum', '@export', '@extends', '@implements',
  '@interface', '@memberof', '@override', '@private', '@protected', '@type', '@typedef']);

/** @typedef {(fixer: import('eslint').Rule.RuleFixer) => import('eslint').Rule.Fix} Fix */

/**
 * A fix that deletes the tag line starting at `lineStart` in `text`, if the line holds nothing but the
 * tag and an optional `{Type}` or name, and the next line does not continue it. When this leaves a blank
 * line right before the end of the comment, that blank line is deleted too.
 * @returns {Fix | undefined}
 */
function deleteTagLineFix(/** @type{string} */ text, /** @type{number} */ lineStart, /** @type{number} */ commentStart) {
  const lines = text.slice(0, lineStart).split('\n');
  const previous = lines.length >= 2 ? lines[lines.length - 2] : undefined;
  const lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd === -1) { return undefined; }
  const line = text.slice(lineStart, lineEnd);
  if (!/^\s*\*\s*@[A-Za-z]+(\s+\{[^}]*\}|\s+[A-Za-z_$][\w$.]*)?\s*$/.test(line)) { return undefined; }
  const nextEnd = text.indexOf('\n', lineEnd + 1);
  const next = text.slice(lineEnd + 1, nextEnd === -1 ? text.length : nextEnd);
  const nextIsEnd = /^\s*\*\/\s*$/.test(next);
  if (!nextIsEnd && !/^\s*\*\s*(@|$)/.test(next)) { return undefined; }

  // With a blank line before and the end of the comment after, delete the blank line as well
  const from = nextIsEnd && previous !== undefined && /^\s*\*\s*$/.test(previous)
    ? lineStart - previous.length - 1
    : lineStart;
  return (fixer) => fixer.removeRange([commentStart + from, commentStart + lineEnd + 1]);
}

/**
 * A fix that deletes the whole comment starting at `commentStart`, with the indentation before it and
 * the line break after it, if nothing else is on those lines.
 * @returns {Fix | undefined}
 */
function deleteCommentFix(/** @type{import('eslint').SourceCode} */ sourceCode, /** @type{[number, number]} */ range) {
  const source = sourceCode.text;
  const lineStart = source.lastIndexOf('\n', range[0] - 1) + 1;
  if (source.slice(lineStart, range[0]).trim() !== '') { return undefined; }
  const lineEnd = source.indexOf('\n', range[1]);
  if (lineEnd === -1 || source.slice(range[1], lineEnd).trim() !== '') { return undefined; }
  return (fixer) => fixer.removeRange([lineStart, lineEnd + 1]);
}

/**
 * A fix that removes the colon from a block tag such as `@default: 1`, for the
 * `tsdoc-characters-after-block-tag` message at `offset`.
 * @returns {Fix | undefined}
 */
function blockTagColonFix(/** @type{string} */ text, /** @type{number} */ offset, /** @type{number} */ commentStart, /** @type{Set<string>} */ blockTags) {
  const match = /^(@[A-Za-z]+):( ?)/.exec(text.slice(offset));
  if (!match || !blockTags.has(match[1].toUpperCase())) { return undefined; }
  const from = commentStart + offset + match[1].length;
  return (fixer) => fixer.replaceTextRange([from, from + 1 + match[2].length], ' ');
}

/** @type{Record<string, TSDocTagSyntaxKind>} */
const SYNTAX_KINDS = {
  block: TSDocTagSyntaxKind.BlockTag,
  modifier: TSDocTagSyntaxKind.ModifierTag,
  inline: TSDocTagSyntaxKind.InlineTag,
};

/** Builds a parser that knows the jsii and CDK tags listed in `tsdoc.json`. */
function makeParser() {
  const configuration = new TSDocConfiguration();
  const tsdocJson = JSON.parse(fs.readFileSync(new URL('./tsdoc.json', import.meta.url), 'utf-8'));
  for (const { tagName, syntaxKind, allowMultiple } of tsdocJson.tagDefinitions) {
    configuration.addTagDefinition(new TSDocTagDefinition({ tagName, syntaxKind: SYNTAX_KINDS[syntaxKind], allowMultiple }));
  }
  return new TSDocParser(configuration);
}

/**
 * Two things TSDoc flags that are meant this way in our docs:
 * - a `>` that starts a line is a Markdown block quote.
 * - jsii reads `@inheritDoc` (in any case) as a tag on its own line, not as the inline `{@inheritDoc}`.
 */
function isIntended(/** @type{any} */ message, /** @type{string} */ text) {
  if (message.messageId === 'tsdoc-escape-greater-than') {
    const lineStart = text.lastIndexOf('\n', message.textRange.pos) + 1;
    return /^\s*\*?\s*$/.test(text.slice(lineStart, message.textRange.pos));
  }
  return message.messageId === 'tsdoc-inline-tag-missing-braces' && /"@inheritdoc"/i.test(message.unformattedText);
}

/**
 * The block tag whose content contains `offset`: the tag that starts the last line beginning with a
 * known block tag, up to and including the line of `offset`. Other lines that start with `@`, such as
 * a decorator in an `@example`, do not end a block. Undefined if `offset` is on a tag name itself.
 */
function enclosingBlockTag(/** @type{string} */ text, /** @type{number} */ offset, /** @type{Set<string>} */ blockTags) {
  let tag;
  let lineStart = 0;
  for (const line of text.split('\n')) {
    if (lineStart > offset) { break; }
    const match = /^(\s*(?:\/\*\*|\*)?\s*)(@[A-Za-z]+)/.exec(line);
    if (match && blockTags.has(match[2].toUpperCase())) {
      const tagStart = lineStart + match[1].length;
      if (offset >= tagStart && offset < tagStart + match[2].length) { return undefined; }
      if (tagStart <= offset) { tag = match[2]; }
    }
    lineStart += line.length + 1;
  }
  return tag;
}

/**
 * A fix that turns `@param name text` (or `@param name: text`) into `@param name - text` on the line of
 * `offset`. Undefined if the line does not look like that, so ESLint reports the message without a fix.
 */
function paramHyphenFix(/** @type{string} */ text, /** @type{number} */ offset, /** @type{number} */ commentStart) {
  const lineStart = text.lastIndexOf('\n', offset) + 1;
  const lineEnd = text.indexOf('\n', offset);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  const match = /@param(\s+)([A-Za-z_$][\w$]*):?[ \t]+(?=\S)/.exec(line);
  if (!match) { return undefined; }
  const from = commentStart + lineStart + match.index;
  const to = from + match[0].length;
  return (/** @type{import('eslint').Rule.RuleFixer} */ fixer) => fixer.replaceTextRange([from, to], `@param${match[1]}${match[2]} - `);
}

/**
 * The fix for a TSDoc parser message, for the messages that have one.
 * @returns {Fix | undefined}
 */
function messageFix(/** @type{any} */ message, /** @type{string} */ text, /** @type{number} */ commentStart, /** @type{Set<string>} */ blockTags) {
  switch (message.messageId) {
    case 'tsdoc-param-tag-missing-hyphen': return paramHyphenFix(text, message.textRange.pos, commentStart);
    case 'tsdoc-characters-after-block-tag': return blockTagColonFix(text, message.textRange.pos, commentStart, blockTags);
    default: return undefined;
  }
}

/** @type{import('eslint').Rule.RuleModule} */
export const tsdocSyntax = {
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: {
      tsdoc: '{{ text }} ({{ id }})',
      prohibitedTag: 'Do not use the tag "{{ tag }}": {{ hint }}',
      fencedDefault: 'Write the @default value without backticks, and quote string values',
    },
  },
  create(context) {
    const parser = makeParser();
    const blockTags = new Set(parser.configuration.tagDefinitions
      .filter((d) => d.syntaxKind === TSDocTagSyntaxKind.BlockTag)
      .map((d) => d.tagNameWithUpperCase));
    const sourceCode = context.sourceCode;

    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          const start = comment.range?.[0];
          if (comment.type !== 'Block' || !comment.value.startsWith('*') || start === undefined) { continue; }
          const text = `/*${comment.value}*/`;
          const locOf = (/** @type{number} */ offset) => sourceCode.getLocFromIndex(start + offset);

          for (const match of text.matchAll(/^(\s*(?:\/\*\*|\*)?\s*)(@[A-Za-z]+)(.*)$/gm)) {
            const tag = match[2];
            const loc = locOf(match.index + match[1].length);
            const hint = PROHIBITED_TAGS.get(tag);
            if (hint) {
              const fix = DELETABLE_TAGS.has(tag) ? deleteTagLineFix(text, match.index, start) : undefined;
              context.report({ loc, messageId: 'prohibitedTag', data: { tag, hint }, fix });
            } else if (isBareInheritDoc(tag, text)) {
              const fix = comment.range ? deleteCommentFix(sourceCode, comment.range) : undefined;
              context.report({ loc, messageId: 'prohibitedTag', data: { tag, hint: BARE_INHERITDOC }, fix });
            } else if (tag === '@default' && /^\s+`[^`]+`\s*$/.test(match[3])) {
              context.report({ loc, messageId: 'fencedDefault' });
            }
          }

          for (const message of parser.parseString(text).log.messages) {
            if (VERBATIM_TAGS.has(enclosingBlockTag(text, message.textRange.pos, blockTags) ?? '')) { continue; }
            if (isReportedAsProhibited(message)) { continue; }
            if (isIntended(message, text)) { continue; }
            context.report({
              loc: locOf(message.textRange.pos),
              messageId: 'tsdoc',
              data: { text: message.unformattedText, id: message.messageId },
              fix: messageFix(message, text, start, blockTags),
            });
          }
        }
      },
    };
  },
};
