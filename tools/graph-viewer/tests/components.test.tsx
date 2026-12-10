import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';
import { NoteDetails } from '../src/components/NoteDetails.js';
import { Toolbar } from '../src/components/Toolbar.js';
import type { GraphSnapshot, SnapshotNote } from '../src/snapshot.js';

const hostile: SnapshotNote = {
  id: '<script>x.md',
  title: '</aside><script>alert(1)</script>',
  path: '<script>x.md',
  aliases: ['<img src=x onerror=alert(2)>'],
  tags: ['& <!--'],
  inDegree: 1,
  outDegree: 2,
  incoming: ['Index.md'],
  outgoing: ['Index.md', 'Missing.md'],
  links: [],
};

const index: SnapshotNote = {
  id: 'Index.md',
  title: 'Home page',
  path: 'Index.md',
  aliases: [],
  tags: [],
  inDegree: 1,
  outDegree: 1,
  incoming: ['<script>x.md'],
  outgoing: ['<script>x.md'],
  links: [],
};

const notesById = new Map([
  [hostile.id, hostile],
  [index.id, index],
]);

describe('NoteDetails', () => {
  it('shows title, path, aliases, tags, degrees and the titles of incoming and outgoing notes', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={index} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).toContain('<h2 class="details-title">Home page</h2>');
    expect(html).toContain('<dd class="mono">Index.md</dd>');
    expect(html).toContain('<dt>In-degree</dt><dd>1</dd><dt>Out-degree</dt><dd>1</dd>');
    expect(html.match(/&lt;\/aside&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/g)).toHaveLength(2);
  });

  it('renders hostile metadata as text, never as markup', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={hostile} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<!--');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
    expect(html).toContain('&amp; &lt;!--');
    expect(html).toContain('>Missing.md</button>');
  });

  it('asks the user to select a note when nothing is selected', () => {
    expect(
      renderToStaticMarkup(
        <NoteDetails note={null} notesById={notesById} onSelect={() => undefined} />,
      ),
    ).toBe('<aside class="details"><p class="muted">Select a note to see its details.</p></aside>');
  });
});

describe('Toolbar and App', () => {
  it('shows the vault name and the note and edge counts', () => {
    const html = renderToStaticMarkup(
      <Toolbar
        vaultName="<b>my vault</b>"
        noteCount={1}
        edgeCount={3}
        canFit
        onFit={() => undefined}
      />,
    );

    expect(html).toContain('&lt;b&gt;my vault&lt;/b&gt;');
    expect(html).toContain('1 note · 3 edges');
  });

  it('shows an empty state instead of the canvas for a vault without notes', () => {
    const empty: GraphSnapshot = { vaultName: 'empty', notes: [], edges: [] };

    const html = renderToStaticMarkup(<App snapshot={empty} />);

    expect(html).toContain('This vault has no Markdown notes.');
    expect(html).not.toContain('graph-canvas');
    expect(html).toContain('0 notes · 0 edges');
    expect(html).toContain('disabled=""');
  });
});
