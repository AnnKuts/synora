import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LeftoverNotice } from '../src/components/LeftoverNotice.js';
import type { Leftover } from '../src/note-source.js';

const ignore = () => undefined;
const LEFTOVERS: Leftover[] = [
  { path: '.A.md.0123456789ab.synora-tmp', kind: 'save', note: 'A.md' },
  { path: 'sub/.n.md.fedcba987654.synora-rename', kind: 'rename', note: 'sub/n.md' },
];

function render(leftovers: Leftover[], reveal: boolean): string {
  return renderToStaticMarkup(
    <LeftoverNotice
      leftovers={leftovers}
      message={null}
      busy={false}
      onRestore={ignore}
      onReveal={reveal ? ignore : undefined}
      onDismiss={ignore}
    />,
  );
}

function buttons(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1] ?? '');
}

describe('the notice about files left by an interrupted save or rename', () => {
  it('names each file and what it belongs to, and offers restore and reveal but no delete', () => {
    const html = render(LEFTOVERS, true);

    expect(html).toContain('synora found 2 hidden files left by an interrupted save or rename.');
    expect(html).toContain('Nothing has been deleted');
    expect(html).toContain('(copy from an interrupted save of A.md)');
    expect(html).toContain('(note parked by an interrupted rename of sub/n.md)');
    expect(buttons(html)).toEqual([
      'Restore as note',
      'Reveal in Finder',
      'Restore as note',
      'Reveal in Finder',
      'Hide',
    ]);
  });

  it('shows nothing without left-over files and no reveal button where revealing is unavailable', () => {
    expect(render([], true)).toBe('');
    expect(buttons(render(LEFTOVERS.slice(0, 1), false))).toEqual(['Restore as note', 'Hide']);
  });
});
