import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

const view = (text: string, links?: LinkInfo[]) =>
  renderToStaticMarkup(<MarkdownView text={text} source="N.md" links={links} />);

describe('MarkdownView: callout headings', () => {
  it('shows the callout type as a heading instead of the [!type] marker', () => {
    expect(view('> [!WARNING]\n> Careful **now**.')).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="WARNING"><p class="md-callout-title">Warning</p><p>Careful <strong>now</strong>.</p></div></div>',
    );
  });

  it('uses the text after the marker as the title, keeping wiki links and a fold sign out of it', () => {
    const html = view('> [!tip]- See [[A]]\n> body', [
      { text: '[[A]]', source: 'N.md', status: 'resolved', target: 'A.md' },
    ]);

    expect(html).toContain(
      '<p class="md-callout-title">See <button type="button" class="wiki-link" title="A.md">A</button></p><p>body</p>',
    );
    expect(html).not.toContain('[!tip]');
  });

  it('renders a heading-only callout and keeps later blocks inside it', () => {
    expect(view('> [!note]\n>\n> - one')).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="note"><p class="md-callout-title">Note</p><ul><li><p>one</p></li></ul></div></div>',
    );
  });
});
