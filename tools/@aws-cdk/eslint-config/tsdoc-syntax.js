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
 * Code inside `@example` is not TSDoc, so messages located there are skipped.
 */
const IGNORED_MESSAGES = new Set(['tsdoc-undefined-tag', 'tsdoc-param-tag-missing-hyphen']);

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

/** The tag that starts the last line of `text` (up to `offset`) beginning with a tag, if any. */
function enclosingBlockTag(/** @type{string} */ text, /** @type{number} */ offset) {
  let tag;
  for (const line of text.slice(0, offset).split('\n')) {
    tag = /^\s*(?:\/\*\*|\*)?\s*(@[A-Za-z]+)/.exec(line)?.[1] ?? tag;
  }
  return tag;
}

/** @type{import('eslint').Rule.RuleModule} */
export const tsdocSyntax = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { tsdoc: '{{ text }} ({{ id }})' },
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
            if (IGNORED_MESSAGES.has(message.messageId)) { continue; }
            if (enclosingBlockTag(text, message.textRange.pos) === '@example') { continue; }
            if (isIntended(message, text)) { continue; }
            context.report({
              loc: sourceCode.getLocFromIndex(comment.range[0] + message.textRange.pos),
              messageId: 'tsdoc',
              data: { text: message.unformattedText, id: message.messageId },
            });
          }
        }
      },
    };
  },
};
