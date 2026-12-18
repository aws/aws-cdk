// @ts-check
import fs from 'fs';
import { TSDocConfiguration, TSDocParser, TSDocTagDefinition, TSDocTagSyntaxKind } from '@microsoft/tsdoc';

/**
 * ESLint rule that checks doc comments.
 *
 * It reports TSDoc syntax errors, because jsii parses doc comments with TSDoc. We do not use
 * `eslint-plugin-tsdoc` because it cannot switch off single messages, and we do not want to enforce
 * these two yet:
 * - `tsdoc-undefined-tag`: many tags are only used by CDK or by other doc tools.
 * - `tsdoc-param-tag-missing-hyphen`: jsii accepts `@param name description`.
 *
 * Code inside `@example` is not TSDoc, so messages located there are skipped. Values of `@default`
 * are written as plain text (`@default {}`), so messages located in them are skipped too.
 *
 * It also reports doc comment conventions that TSDoc does not check:
 * - tags we do not use, such as JSDoc type tags or misspelled tags (see `PROHIBITED_TAGS`).
 * - an `@inheritDoc` in a comment with no other text, because members inherit docs without it.
 * - a `@default` value written entirely in backticks.
 */
const IGNORED_MESSAGES = new Set(['tsdoc-undefined-tag', 'tsdoc-param-tag-missing-hyphen']);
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

/** Whether `tag` is an `@inheritDoc` (in any case) in a comment that has no other text. */
function isBareInheritDoc(/** @type{string} */ tag, /** @type{string} */ text) {
  if (tag.toLowerCase() !== '@inheritdoc') { return false; }
  return text.replace(/^\s*\/\*\*|\*\/\s*$/g, '').replace(/^\s*\*/gm, '').replace(/@inheritdoc/i, '').trim() === '';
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

/** @type{import('eslint').Rule.RuleModule} */
export const tsdocSyntax = {
  meta: {
    type: 'problem',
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
            const hint = PROHIBITED_TAGS.get(tag) ?? (isBareInheritDoc(tag, text) ? BARE_INHERITDOC : undefined);
            const loc = locOf(match.index + match[1].length);
            if (hint) {
              context.report({ loc, messageId: 'prohibitedTag', data: { tag, hint } });
            } else if (tag === '@default' && /^\s+`[^`]+`\s*$/.test(match[3])) {
              context.report({ loc, messageId: 'fencedDefault' });
            }
          }

          for (const message of parser.parseString(text).log.messages) {
            if (IGNORED_MESSAGES.has(message.messageId)) { continue; }
            if (VERBATIM_TAGS.has(enclosingBlockTag(text, message.textRange.pos, blockTags) ?? '')) { continue; }
            if (isIntended(message, text)) { continue; }
            context.report({ loc: locOf(message.textRange.pos), messageId: 'tsdoc', data: { text: message.unformattedText, id: message.messageId } });
          }
        }
      },
    };
  },
};
