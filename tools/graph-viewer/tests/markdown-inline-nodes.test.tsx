import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

const resolved = (raw: string, target: string): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'resolved',
  target,
});

const unresolved = (raw: string): LinkInfo => ({ text: raw, source: 'N.md', status: 'unresolved' });

const ambiguous = (raw: string, candidates: string[]): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'ambiguous',
  candidates,
});

function view(text: string, links?: LinkInfo[]): string {
  return renderToStaticMarkup(<MarkdownView text={text} source="N.md" links={links} />);
}

function paragraph(text: string, links?: LinkInfo[]): string {
  const html = view(text, links);
  const match = /^<div class="markdown"><p>([\s\S]*)<\/p><\/div>$/.exec(html);
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
}

const button = (target: string, label: string) =>
  `<button type="button" class="wiki-link" title="${target}">${label}</button>`;
const UNRESOLVED = (label: string) =>
  `<span class="wiki-link unresolved" title="Unresolved: no note matches this link">${label}</span>`;
const UNKNOWN = (label: string) =>
  `<span class="wiki-link unknown" title="The file changed after the graph was built; save or reopen it to resolve links">${label}</span>`;
const AMBIGUOUS_C =
  '<span class="wiki-link ambiguous" title="Ambiguous: x/C.md, y/C.md">C<span class="wiki-candidates">' +
  '<button type="button" class="wiki-candidate" title="x/C.md">x/C</button>' +
  '<button type="button" class="wiki-candidate" title="y/C.md">y/C</button></span></span>';
const SOFT = '<br class="md-soft-break"/>';

describe('MD-04a.1 semantic output for every inline node', () => {
  it('renders text, escapes, raw inline HTML as text, code, links and images', () => {
    expect(paragraph('a \\* <b>x</b> `c` [l](u) ![i](p.png) ![r](https://x.org/r.png)')).toBe(
      'a * &lt;b&gt;x&lt;/b&gt; <code>c</code> <span class="md-link" title="u">l</span> ' +
        '<img class="md-image" src="/vault/p.png" alt="i" loading="lazy"/> ' +
        '<span class="md-image-missing" title="https://x.org/r.png">r</span>',
    );
  });

  it('shows a link title as the tooltip, followed by the destination', () => {
    expect(paragraph('[l](u "The title") [m](v)')).toBe(
      '<span class="md-link" title="The title\nu">l</span> <span class="md-link" title="v">m</span>',
    );
  });

  it('renders emphasis, strong, strikethrough and highlight as elements and nests them', () => {
    expect(paragraph('*a* **b** ~~c~~ ==d== **x *y ~~z ==w==~~***')).toBe(
      '<em>a</em> <strong>b</strong> <s>c</s> <mark>d</mark> <strong>x <em>y <s>z <mark>w</mark></s></em></strong>',
    );
  });

  it('renders wiki links with each status, navigation target and candidates, and an unparsable one as text', () => {
    expect(
      paragraph('[[A]] [[B|b]] [[C]] [[#Top]] [[D#H]]', [
        resolved('[[A]]', 'A.md'),
        unresolved('[[B|b]]'),
        ambiguous('[[C]]', ['x/C.md', 'y/C.md']),
        resolved('[[D#H]]', 'D.md'),
      ]),
    ).toBe(
      `${button('A.md', 'A')} ${UNRESOLVED('b')} ${AMBIGUOUS_C} [[#Top]] ${button('D.md', 'D &gt; H')}`,
    );
  });

  it('renders an image inside formatting and inside link text, with its alt text', () => {
    expect(paragraph('**![a *b*](p.png)** [![c](q.png)](u)')).toBe(
      '<strong><img class="md-image" src="/vault/p.png" alt="a b" loading="lazy"/></strong> ' +
        '<span class="md-link" title="u"><img class="md-image" src="/vault/q.png" alt="c" loading="lazy"/></span>',
    );
  });
});

describe('MD-04a.3 soft and hard breaks (D-075)', () => {
  it('renders a soft break as a visible line break, distinct from a hard break', () => {
    expect(paragraph('a\nb  \nc\\\nd')).toBe(`a${SOFT}b<br/>c<br/>d`);
  });

  it('keeps soft breaks inside formatting, link text and list items', () => {
    expect(paragraph('*a\nb* [c\nd](u)')).toBe(
      `<em>a${SOFT}b</em> <span class="md-link" title="u">c${SOFT}d</span>`,
    );
    expect(view('- a\n  b')).toBe(`<div class="markdown"><ul><li><p>a${SOFT}b</p></li></ul></div>`);
  });
});

describe('MD-04a.2 link statuses are bound to their own occurrence (Q-14)', () => {
  it('gives repeated identical links their own statuses in order', () => {
    expect(
      paragraph('[[A]] and [[A]] and [[A]]', [
        resolved('[[A]]', 'A.md'),
        unresolved('[[A]]'),
        resolved('[[A]]', 'B.md'),
      ]),
    ).toBe(`${button('A.md', 'A')} and ${UNRESOLVED('A')} and ${button('B.md', 'A')}`);
  });

  it('keeps statuses of links nested in formatting, images and links, including a link only in alt text', () => {
    expect(
      paragraph('![x [[A]]](p.png) **[[B]]** [t [[C]]](u) *[[D]]*', [
        unresolved('[[A]]'),
        resolved('[[B]]', 'B.md'),
        ambiguous('[[C]]', ['x/C.md', 'y/C.md']),
        resolved('[[D]]', 'D.md'),
      ]),
    ).toBe(
      '<img class="md-image" src="/vault/p.png" alt="x [[A]]" loading="lazy"/> ' +
        `<strong>${button('B.md', 'B')}</strong> ` +
        `<span class="md-link" title="u">t ${AMBIGUOUS_C}</span> ` +
        `<em>${button('D.md', 'D')}</em>`,
    );
  });

  it('never gives a link without an occurrence the status of the next link', () => {
    expect(
      paragraph('[[#Top]] [[A]] [[]] [[B]]', [unresolved('[[A]]'), resolved('[[B]]', 'B.md')]),
    ).toBe(`[[#Top]] ${UNRESOLVED('A')} [[]] ${button('B.md', 'B')}`);
  });

  it('marks every link unknown for a stale, reordered, longer or shorter LinkInfo list', () => {
    const text = '[[A]] **[[B]]** [[A]]';
    const all = [resolved('[[A]]', 'A.md'), resolved('[[B]]', 'B.md'), resolved('[[A]]', 'A.md')];
    const expected = `${UNKNOWN('A')} <strong>${UNKNOWN('B')}</strong> ${UNKNOWN('A')}`;
    expect(paragraph(text, all)).toBe(
      `${button('A.md', 'A')} <strong>${button('B.md', 'B')}</strong> ${button('A.md', 'A')}`,
    );
    for (const links of [
      [resolved('[[A]]', 'A.md'), resolved('[[Z]]', 'B.md'), resolved('[[A]]', 'A.md')],
      [resolved('[[B]]', 'B.md'), resolved('[[A]]', 'A.md'), resolved('[[A]]', 'A.md')],
      [...all, resolved('[[A]]', 'A.md')],
      all.slice(0, 2),
      [],
    ]) {
      expect(paragraph(text, links)).toBe(expected);
    }
  });
});

describe('MD-04a.6 formatting with code, links, escapes and nested formatting (MD-A fallback degradations)', () => {
  it('renders the code, the link, the literal character and nested formatting in each formatting kind, with wiki-link statuses', () => {
    const cases: Array<[string, string]> = [
      ['**', 'strong'],
      ['*', 'em'],
      ['~~', 's'],
      ['==', 'mark'],
    ];
    for (const [delimiter, tag] of cases) {
      const inner = delimiter === '*' ? '**' : '*';
      const innerTag = delimiter === '*' ? 'strong' : 'em';
      const text = `${delimiter}a \`c\` [l [[A]]](u) \\* ${inner}e [[B]]${inner} [[C]]${delimiter}`;
      expect(
        paragraph(text, [
          resolved('[[A]]', 'A.md'),
          unresolved('[[B]]'),
          ambiguous('[[C]]', ['x/C.md', 'y/C.md']),
        ]),
      ).toBe(
        `<${tag}>a <code>c</code> <span class="md-link" title="u">l ${button('A.md', 'A')}</span> * ` +
          `<${innerTag}>e ${UNRESOLVED('B')}</${innerTag}> ${AMBIGUOUS_C}</${tag}>`,
      );
    }
  });
});

describe('MD-04a.4 no markdown-it formatting layer in the viewer sources', () => {
  const root = join(import.meta.dirname, '..', 'src');

  function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });
  }

  it('has no inline-format module and no markdown-it importer (MD-04b.4)', () => {
    const files = sources(root);
    expect(files.length).toBeGreaterThan(10);
    expect(existsSync(join(root, 'editor', 'inline-format.ts'))).toBe(false);
    const importers = (pattern: RegExp) =>
      files
        .filter((file) => pattern.test(readFileSync(file, 'utf8')))
        .map((file) => file.slice(root.length + 1));
    expect(importers(/markdown-it-mark/)).toEqual([]);
    expect(importers(/inline-format/)).toEqual([]);
    expect(importers(/markdown-it/)).toEqual([]);
    expect(existsSync(join(root, 'editor', 'table.ts'))).toBe(false);
  });
});
