import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { type LinkInfo, SynoraEngine } from '../../../src/index.js';
import { MarkdownView } from '../src/components/MarkdownView.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import { toggleTaskAt } from '../src/editor/format.js';
import { NoteService } from '../note-service.js';

const resolved = (raw: string, target: string): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'resolved',
  target,
});

function view(text: string, links?: LinkInfo[]): string {
  return renderToStaticMarkup(<MarkdownView text={text} source="N.md" links={links} />);
}

function firstTaskSpan(body: string): { start: number; end: number } {
  const [list] = parseMarkdown(body).children;
  const task = list?.type === 'list' ? list.children[0]?.task : null;
  if (task === null || task === undefined) throw new Error('no task item');
  return task.span;
}

function paragraph(text: string): string {
  const html = view(text);
  const match = /^<div class="markdown"><p>([\s\S]*)<\/p><\/div>$/.exec(html);
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
}

describe('inline formatting from parser nodes (MD-04a, migrated from the markdown-it token tests)', () => {
  it('reads bold, italic, strikethrough and highlight as elements, and code and links as their own nodes', () => {
    expect(paragraph('**a** _b_ ~~c~~ ==d== `e` [f](g)')).toBe(
      '<strong>a</strong> <em>b</em> <s>c</s> <mark>d</mark> <code>e</code> <span class="md-link" title="g">f</span>',
    );
  });

  it('keeps unmatched delimiters as text', () => {
    expect(paragraph('**a _b ~~c')).toBe('**a _b ~~c');
  });
});

describe('MarkdownView: formatting around wiki links, code and escapes', () => {
  it('formats around a wiki link and keeps its resolution and navigation target', () => {
    const html = view('**see [[A]]** and _[[B|label]]_', [
      resolved('[[A]]', 'A.md'),
      resolved('[[B|label]]', 'B.md'),
    ]);

    expect(html).toContain(
      '<strong>see <button type="button" class="wiki-link" title="A.md">A</button></strong>',
    );
    expect(html).toContain(
      '<em><button type="button" class="wiki-link" title="B.md">label</button></em>',
    );
  });

  it('does not read delimiters inside a wiki link as formatting', () => {
    const html = view('[[A|**x**]] and [[_B_]]', [
      resolved('[[A|**x**]]', 'A.md'),
      resolved('[[_B_]]', '_B_.md'),
    ]);

    expect(html).toContain('title="A.md">**x**</button>');
    expect(html).toContain('title="_B_.md">_B_</button>');
    expect(html).not.toMatch(/<strong>|<em>/);
  });

  it('leaves escaped delimiters and code spans literal, and formats around a code span', () => {
    expect(view('\\*not\\* and \\=\\=no\\=\\=')).not.toMatch(/<em>|<mark>/);
    expect(view('\\*not\\*')).toContain('*not*');
    expect(view('`**x**`')).toContain('<code>**x**</code>');
    expect(view('**a `b` c**')).toContain('<strong>a <code>b</code> c</strong>');
  });

  it('formats headings and list items, keeps code blocks and callouts as they were', () => {
    const html = view(
      ['# A ==b==', '', '- ~~c~~', '', '```', '**d**', '```', '', '> [!note] **e**'].join('\n'),
    );

    expect(html).toContain('<h1>A <mark>b</mark></h1>');
    expect(html).toContain('<li><p><s>c</s></p></li>');
    expect(html).toContain('<code>**d**\n</code>');
    expect(html).toContain('data-callout="note"');
    expect(html).toContain('<strong>e</strong>');
  });

  it('keeps private-use characters of the source as text', () => {
    expect(view('a \uE000 **b**')).toContain('a \uE000 <strong>b</strong>');
  });

  it('keeps each wiki link at its own source position next to private-use characters and code', () => {
    const html = view('\uE000[[A]]\uE001 `\uE002` **[[B]]\uE000**', [
      resolved('[[A]]', 'A.md'),
      resolved('[[B]]', 'B.md'),
    ]);

    expect(html).toContain(
      '\uE000<button type="button" class="wiki-link" title="A.md">A</button>\uE001 <code>\uE002</code> ',
    );
    expect(html).toContain(
      '<strong><button type="button" class="wiki-link" title="B.md">B</button>\uE000</strong>',
    );
  });
});

describe('MarkdownView: checkboxes', () => {
  it('shows a checkbox for "[ ]" and "[x]" list items, read-only without a toggle handler', () => {
    const html = view('- [ ] one\n- [x] **two**\n- [y] three');

    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain('checked=""');
    expect(html).toContain('<strong>two</strong>');
    expect(html).toContain('[y] three');
    expect(html).not.toContain('[ ] one');
  });

  it('enables the checkbox of every task item, quoted ones included, since the toggle uses task.span (MD-04b.2)', () => {
    const html = renderToStaticMarkup(
      <MarkdownView text={'- [ ] one\n> - [ ] quoted'} onToggleTask={() => undefined} />,
    );
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).not.toContain('disabled');
  });
});

describe('raw Markdown is preserved', () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('saves an unchanged note byte for byte, and a toggled checkbox changes one byte of a CRLF file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-format-'));
    roots.push(root);
    const original = '\uFEFF---\r\ntags: [x]\r\n---\r\n- [ ] **one** [[N]]\r\n';
    await writeFile(join(root, 'N.md'), original);
    const engine = new SynoraEngine();
    await engine.build(root);
    const service = new NoteService(engine, root, 'vault');
    const opened = await service.read('N.md');
    if (!opened.ok) throw new Error(opened.message);

    const unchanged = await service.save('N.md', opened.note.content, opened.note.baseline);
    expect(unchanged.ok).toBe(true);
    expect(await readFile(join(root, 'N.md'), 'utf8')).toBe(original);

    if (!unchanged.ok) return;
    const body = unchanged.note.content.slice(unchanged.note.bodyStart);
    const toggled = toggleTaskAt(body, firstTaskSpan(body));
    expect(toggled).not.toBeNull();
    const content = unchanged.note.content.slice(0, unchanged.note.bodyStart) + (toggled ?? '');
    const saved = await service.save('N.md', content, unchanged.note.baseline);
    expect(saved.ok).toBe(true);
    expect(await readFile(join(root, 'N.md'), 'utf8')).toBe(original.replace('[ ]', '[x]'));
  });

  it('refuses a checkbox toggle when the file changed on disk after it was opened', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-format-'));
    roots.push(root);
    await writeFile(join(root, 'N.md'), '- [ ] one\n');
    const engine = new SynoraEngine();
    await engine.build(root);
    const service = new NoteService(engine, root, 'vault');
    const opened = await service.read('N.md');
    if (!opened.ok) throw new Error(opened.message);
    await writeFile(join(root, 'N.md'), '- [ ] one\n- [ ] added elsewhere\n');

    const result = await service.save(
      'N.md',
      toggleTaskAt(opened.note.content, firstTaskSpan(opened.note.content)) ?? '',
      opened.note.baseline,
    );

    expect(result.ok).toBe(false);
    expect(await readFile(join(root, 'N.md'), 'utf8')).toBe('- [ ] one\n- [ ] added elsewhere\n');
  });
});
