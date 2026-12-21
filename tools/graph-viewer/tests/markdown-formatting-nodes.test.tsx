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

const unresolved = (raw: string): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'unresolved',
});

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

const RESOLVED_X = '<button type="button" class="wiki-link" title="X.md">X</button>';

describe('MD-01b.7 formatting nodes render through their children (D-089)', () => {
  it('renders the MD-04a.6 reference input: code, link, escape, nested emphasis and a resolved wiki link inside strong', () => {
    expect(paragraph('**a `c` [l](u) \\* *e* [[X]]**', [resolved('[[X]]', 'X.md')])).toBe(
      `<strong>a <code>c</code> <span class="md-link" title="u">l</span> * <em>e</em> ${RESOLVED_X}</strong>`,
    );
  });

  it('keeps an escaped delimiter literal inside formatting ("**a \\* b**")', () => {
    expect(paragraph('**a \\* b**')).toBe('<strong>a * b</strong>');
  });

  it('renders an image inside emphasis through VaultImage', () => {
    expect(paragraph('*![alt](i.png)*')).toBe(
      '<em><img class="md-image" src="/vault/i.png" alt="alt" loading="lazy"/></em>',
    );
  });

  it('keeps each wiki-link status inside strikethrough, highlight and emphasis', () => {
    const html = paragraph('~~[[A]]~~ ==[[B]]== _[[C|c]]_', [
      unresolved('[[A]]'),
      ambiguous('[[B]]', ['x/B.md', 'y/B.md']),
      resolved('[[C|c]]', 'C.md'),
    ]);
    expect(html).toBe(
      '<s><span class="wiki-link unresolved" title="Unresolved: no note matches this link">A</span></s> ' +
        '<mark><span class="wiki-link ambiguous" title="Ambiguous: x/B.md, y/B.md">B<span class="wiki-candidates">' +
        '<button type="button" class="wiki-candidate" title="x/B.md">x/B</button>' +
        '<button type="button" class="wiki-candidate" title="y/B.md">y/B</button></span></span></mark> ' +
        '<em><button type="button" class="wiki-link" title="C.md">c</button></em>',
    );
  });

  it('marks every link unknown inside formatting when the engine list does not match (Q-14)', () => {
    const html = paragraph('**[[A]]** *[[A]]*', [resolved('[[A]]', 'A.md')]);
    expect(html.match(/wiki-link unknown/g)).toHaveLength(2);
    expect(html).not.toContain('title="A.md"');
  });

  it('renders nested formatting as nested elements', () => {
    expect(paragraph('***a***')).toBe('<em><strong>a</strong></em>');
    expect(paragraph('~~**a** ==b *c*==~~')).toBe(
      '<s><strong>a</strong> <mark>b <em>c</em></mark></s>',
    );
  });

  it('renders formatting inside link text', () => {
    expect(paragraph('[**a** `b`](u)')).toBe(
      '<span class="md-link" title="u"><strong>a</strong> <code>b</code></span>',
    );
  });

  it('falls back to the literal source text at MAX_DEPTH (64) without overflow, keeping all text', () => {
    const depth = 200;
    const source = `${'*a '.repeat(depth)}b${' a*'.repeat(depth)}`;
    const html = paragraph(source);
    expect(html.match(/<em>/g)).toHaveLength(64);
    const inner = `${'*a '.repeat(depth - 64)}b${' a*'.repeat(depth - 64)}`;
    expect(html).toBe(`${'<em>a '.repeat(64)}${inner}${' a</em>'.repeat(64)}`);
  });

  it('renders 10,000 nested emphasis levels without a stack overflow', () => {
    const depth = 10_000;
    const html = paragraph(`${'*a '.repeat(depth)}b${' a*'.repeat(depth)}`);
    expect(html.match(/<em>/g)).toHaveLength(64);
    expect(html.startsWith('<em>a <em>a ')).toBe(true);
    expect(html.endsWith(' a</em> a</em>')).toBe(true);
  });

  it('renders all 6,500 code spans inside one element as code: the slot limit is gone with the slot mechanism (MD-04a scope 4, D-089)', () => {
    const source = `**${'`c` '.repeat(6500)}x**`;
    expect(paragraph(source)).toBe(`<strong>${'<code>c</code> '.repeat(6500)}x</strong>`);
  });

  it('keeps formatting inside one table cell and shows the delimiters of a node crossing cells as text', () => {
    expect(view('| **a** | b |\n|---|---|\n| *c | d* |')).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th><strong>a</strong></th><th>b</th></tr></thead>' +
        '<tbody><tr><td>*c</td><td>d*</td></tr></tbody></table></div></div>',
    );
  });

  it('keeps code inside a node crossing cells as code: "| *a `c` | d* |"', () => {
    expect(view('| *a `c` | d* |\n|---|---|')).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th>*a <code>c</code></th><th>d*</th></tr></thead>' +
        '<tbody></tbody></table></div></div>',
    );
  });

  it('keeps an escape, a link and an image inside a node crossing cells', () => {
    const html = view('| **\\* [l](u) ![i](p.png) | z** |\n|---|---|');
    expect(html).toContain(
      '<th>*** <span class="md-link" title="u">l</span> <img class="md-image" src="/vault/p.png" alt="i" loading="lazy"/></th>',
    );
    expect(html).toContain('<th>z**</th>');
  });
});
