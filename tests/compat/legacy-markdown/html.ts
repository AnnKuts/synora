// Frozen at edaa358, test-only legacy oracle (D-079); remove in MD-F after preserving its regression cases.
const TAG_NAME = '[A-Za-z][A-Za-z0-9-]*';
const SPACE = '(?:[ \\t]+(?:\\n[ \\t]*)?|\\n[ \\t]*)';
const OPTIONAL_SPACE = '[ \\t]*(?:\\n[ \\t]*)?';
const ATTRIBUTE_VALUE = `(?:[^"'=<>\`\\x00-\\x20]+|'[^']*'|"[^"]*")`;
const ATTRIBUTE = `${SPACE}[A-Za-z_:][A-Za-z0-9_.:-]*(?:${OPTIONAL_SPACE}=${OPTIONAL_SPACE}${ATTRIBUTE_VALUE})?`;
const OPEN_TAG = `<${TAG_NAME}(?:${ATTRIBUTE})*${OPTIONAL_SPACE}/?>`;
const CLOSING_TAG = `</${TAG_NAME}${OPTIONAL_SPACE}>`;
const COMMENT = '<!-->|<!--->|<!--[\\s\\S]*?-->';
const PROCESSING_INSTRUCTION = '<\\?[\\s\\S]*?\\?>';
const DECLARATION = '<![A-Za-z][^>]*>';
const CDATA = '<!\\[CDATA\\[[\\s\\S]*?\\]\\]>';

const BLOCK_TAG_NAMES =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|' +
  'dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|' +
  'hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|' +
  'search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';

export const HTML_INLINE = new RegExp(
  `${OPEN_TAG}|${CLOSING_TAG}|${COMMENT}|${PROCESSING_INSTRUCTION}|${DECLARATION}|${CDATA}`,
  'y',
);

export const HTML_BLOCK_START: readonly RegExp[] = [
  /^<(?:pre|script|style|textarea)(?:[ \t>]|$)/i,
  /^<!--/,
  /^<\?/,
  /^<![A-Za-z]/,
  /^<!\[CDATA\[/,
  new RegExp(`^</?(?:${BLOCK_TAG_NAMES})(?:[ \\t]|/?>|$)`, 'i'),
  new RegExp(
    `^(?!<(?:pre|script|style|textarea)(?![A-Za-z0-9-]))(?:${OPEN_TAG}|${CLOSING_TAG})[ \\t]*$`,
    'i',
  ),
];

export const HTML_BLOCK_END: readonly RegExp[] = [
  /<\/(?:pre|script|style|textarea)>/i,
  /-->/,
  /\?>/,
  />/,
  /\]\]>/,
];

export const LAST_CONDITION_WITH_END = HTML_BLOCK_END.length;
