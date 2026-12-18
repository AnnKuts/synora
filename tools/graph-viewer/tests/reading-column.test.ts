import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = () => readFile(join(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8');

function rule(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

describe('note reading column', () => {
  it('centres the header and the body on one column of the reading width', async () => {
    const css = await styles();
    const inline =
      /padding: var\(--space-[34]\) (max\(var\(--space-6\), calc\(\(100% - var\(--reading-width\)\) \/ 2\)\))/;

    expect(css).toMatch(/--reading-width: 800px;/);
    const header = inline.exec(rule(css, '.note-header'))?.[1];
    const body = inline.exec(rule(css, '.note-body'))?.[1];
    expect(header).toBeDefined();
    expect(body).toBe(header);
  });

  it('lets rendered Markdown and the editor fill the same column, and scrolls wide content inside it', async () => {
    const css = await styles();

    expect(rule(css, '.markdown')).not.toContain('max-width');
    expect(rule(css, '.note-editor')).toContain('width: 100%');
    expect(rule(css, '.md-table')).toContain('overflow-x: auto');
    expect(css).toMatch(/\.md-code \{[^}]*overflow-x: auto/);
  });

  it('keeps the note header responsive without character-by-character wrapping and pins the editor footer', async () => {
    const css = await styles();

    expect(css).toMatch(/\.workspace \{[^}]*container-type: inline-size/);
    expect(rule(css, '.note-header')).toContain('flex-wrap: wrap');
    expect(rule(css, '.note-heading')).toContain('min-width: 0');
    expect(rule(css, '.note-title')).toContain('white-space: nowrap');
    expect(rule(css, '.note-title')).toContain('text-overflow: ellipsis');
    expect(rule(css, '.note-title')).not.toContain('word-break: break-word');
    expect(rule(css, '.note-editor-footer')).toContain('flex: none');
    expect(rule(css, '.note-editor-footer')).toContain('justify-content: flex-end');
    expect(css).toContain('@container (max-width: 440px)');
  });
});
