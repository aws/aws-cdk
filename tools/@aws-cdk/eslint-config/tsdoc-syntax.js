// @ts-check
import fs from 'fs';
import { TSDocConfiguration, TSDocParser, TSDocTagDefinition, TSDocTagSyntaxKind } from '@microsoft/tsdoc';

/**
 * ESLint rule that reports TSDoc syntax errors in doc comments.
 *
 * jsii 7.1 parses doc comments with TSDoc, which is stricter than the TypeScript compiler that
 * earlier jsii versions used. We do not use `eslint-plugin-tsdoc` because it cannot switch off single
 * messages, and we do not want to enforce these two yet:
 * - `tsdoc-undefined-tag`: many tags are only used by CDK or by other doc tools.
 * - `tsdoc-param-tag-missing-hyphen`: jsii accepts `@param name description`.
 *
 * Code inside `@example` is not TSDoc, so messages located there are skipped. Values of `@default`
 * are written as plain text (`@default {}`), so messages located in them are skipped too.
 */
const IGNORED_MESSAGES = new Set(['tsdoc-undefined-tag', 'tsdoc-param-tag-missing-hyphen']);
const VERBATIM_TAGS = new Set(['@example', '@default']);

/**
 * JSDoc tags that declare types or structure. In TypeScript the code already says this, so the tags
 * only repeat it, and jsii copies them into the docs as custom tags.
 */
const JSDOC_TYPE_TAGS = new Set([
  '@augments', '@callback', '@class', '@enum', '@export', '@extends', '@implements', '@interface',
  '@memberof', '@prop', '@property', '@type', '@typedef',
]);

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
 * The block tag whose content contains `offset`: the tag that starts the last line beginning with a tag,
 * up to and including the line of `offset`. Undefined if `offset` is on a tag name itself.
 */
function enclosingBlockTag(/** @type{string} */ text, /** @type{number} */ offset) {
  let tag;
  let lineStart = 0;
  for (const line of text.split('\n')) {
    if (lineStart > offset) { break; }
    const match = /^(\s*(?:\/\*\*|\*)?\s*)(@[A-Za-z]+)/.exec(line);
    if (match) {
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
      jsdocTypeTag: 'Do not use the JSDoc tag "{{ tag }}"; TypeScript already declares this',
    },
  },
  create(context) {
    const parser = makeParser();
    const sourceCode = context.sourceCode;

    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          if (comment.type !== 'Block' || !comment.value.startsWith('*')) { continue; }
          const text = `/*${comment.value}*/`;
          for (const message of parser.parseString(text).log.messages) {
            if (VERBATIM_TAGS.has(enclosingBlockTag(text, message.textRange.pos) ?? '')) { continue; }
            const loc = sourceCode.getLocFromIndex(comment.range[0] + message.textRange.pos);
            const tag = message.messageId === 'tsdoc-undefined-tag' ? /"(@\w+)"/.exec(message.unformattedText)?.[1] : undefined;
            if (tag && JSDOC_TYPE_TAGS.has(tag)) {
              context.report({ loc, messageId: 'jsdocTypeTag', data: { tag } });
              continue;
            }
            if (IGNORED_MESSAGES.has(message.messageId)) { continue; }
            if (isIntended(message, text)) { continue; }
            context.report({ loc, messageId: 'tsdoc', data: { text: message.unformattedText, id: message.messageId } });
          }
        }
      },
    };
  },
};
