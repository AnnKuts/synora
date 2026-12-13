import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

const SPEC_BLOCK_NAMES = [
  'address',
  'article',
  'aside',
  'base',
  'basefont',
  'blockquote',
  'body',
  'caption',
  'center',
  'col',
  'colgroup',
  'dd',
  'details',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'frame',
  'frameset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'iframe',
  'legend',
  'li',
  'link',
  'main',
  'menu',
  'menuitem',
  'nav',
  'noframes',
  'ol',
  'optgroup',
  'option',
  'p',
  'param',
  'search',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'track',
  'ul',
];

function variants(name: string): string[] {
  return [name, name.toUpperCase(), name.charAt(0).toUpperCase() + name.slice(1)];
}

describe('HTML block start condition 6: the CommonMark 0.31.2 tag names, in any case (EXT-02, spec 4.6)', () => {
  it.each(SPEC_BLOCK_NAMES.flatMap(variants))(
    '"<%s>" after a paragraph starts an HTML block, so its wiki link is not extracted',
    (tag) => {
      const source = `para\n<${tag}>[[x]]`;

      expect(parseMarkdown(source).children.map((block) => block.type)).toEqual([
        'paragraph',
        'htmlBlock',
      ]);
      expect(
        parseNote({ relativePath: 'N.md', fileName: 'N.md', content: source }).wikiLinks,
      ).toEqual([]);
    },
  );

  it('keeps a tag that is not in the list inside the paragraph, where its wiki link counts', () => {
    const source = 'para\n<span>[[x]]';

    expect(parseMarkdown(source).children.map((block) => block.type)).toEqual(['paragraph']);
    expect(
      parseNote({ relativePath: 'N.md', fileName: 'N.md', content: source }).wikiLinks.map(
        (link) => link.target,
      ),
    ).toEqual(['x']);
  });
});
