import fc from 'fast-check';

export const markdownToken = fc.constantFrom(
  'a',
  'b c',
  ' ',
  '  ',
  '    ',
  '\t',
  '\n',
  '\n',
  '\r\n',
  '\r',
  '# ',
  '###### x',
  '- ',
  '-\t',
  '+ ',
  '1. ',
  '10) ',
  '  - ',
  '    - ',
  '```',
  '````',
  '~~~',
  '``` js',
  '``` js```',
  '`',
  '``',
  '`a```',
  '[',
  ']',
  '(',
  ')',
  '[x](y)',
  '[x](<y z>)',
  '[x]( y )',
  '[x](y "t" )',
  "[x](y 'a(b')",
  '[x](y "a\\"b")',
  '\\',
  '\\[',
  '\\`',
  '[[w]]',
  '>',
  '> ',
  '>\t',
  '> [!note] ',
  '***',
  '---',
  '___',
  '- - -',
  '* * *',
  '===',
  'é',
  '😀',
);

export const markdownLike = fc
  .array(markdownToken, { maxLength: 30, size: 'max' })
  .map((tokens) => tokens.join(''));

export const anyText = fc.oneof(
  markdownLike,
  fc.string({ unit: 'binary', maxLength: 60, size: 'max' }),
);

export const lineEndingTokens = fc.array(
  fc.constantFrom('a', ' ', '  ', '    ', '- ', '1. ', '# ', '```', '`', '[x](y)', '\n'),
  { maxLength: 30, size: 'max' },
);
