import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';
import { GraphViewToggle } from '../src/components/GraphViewToggle.js';
import { LayoutControls } from '../src/components/LayoutControls.js';
import { faCopy, faFolderOpen, faTag, faTags } from '@fortawesome/free-solid-svg-icons';
import { FileExplorer } from '../src/components/FileExplorer.js';
import {
  edgeLinks,
  graphStatistics,
  InfoPanel,
  type Selection,
} from '../src/components/InfoPanel.js';
import { connectionCounts, GraphLegend } from '../src/components/GraphLegend.js';
import { Icon } from '../src/components/Icon.js';
import { MarkdownView, renderedWikiLinks } from '../src/components/MarkdownView.js';
import { NoteEditor } from '../src/components/NoteEditor.js';
import { Sidebar } from '../src/components/Sidebar.js';
import { SnippetMenu } from '../src/components/SnippetMenu.js';
import { SNIPPETS, type Snippet } from '../src/snippets/definitions.js';
import { TagBrowser } from '../src/components/TagBrowser.js';
import { ActiveTagChip } from '../src/components/TagChips.js';
import { clampedThreshold, TagLayerControls } from '../src/components/TagLayerControls.js';
import { tagIndex, type TagSort } from '../src/tags.js';
import type { LinkInfo, TagRelation } from '../../../src/index.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import { NoteContent } from '../src/components/NoteContent.js';
import { NoteDetails, neighbourGroups } from '../src/components/NoteDetails.js';
import { Toolbar } from '../src/components/Toolbar.js';
import { DEFAULT_LAYOUT, type GraphMode, type Layout } from '../src/layout.js';
import type { NoteContent as Note, NoteSource } from '../src/note-source.js';
import type { Navigation, Panel } from '../src/note-session.js';
import { type GraphSnapshot, NO_TAG_RELATIONS, type SnapshotNote } from '../src/snapshot.js';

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

const linked: SnapshotNote = {
  ...index,
  links: [
    { text: '[[x]]', source: 'Index.md', status: 'resolved', target: '<script>x.md' },
    { text: '[[Gone]]', source: 'Index.md', status: 'unresolved' },
    {
      text: '[[Home]]',
      source: 'Index.md',
      status: 'ambiguous',
      candidates: ['Index.md', '<script>x.md'],
    },
  ],
};

const notesById = new Map([
  [hostile.id, hostile],
  [index.id, index],
]);

const browserSource: NoteSource = { readNote: async () => ({ ok: false, message: 'unused' }) };

describe('NoteDetails', () => {
  it('shows title, path, aliases, tags, neighbours, edges and wiki links, each note once', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={index} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).toContain('<h2 class="details-title">Home page</h2>');
    expect(html).toContain('<dt>Path</dt><dd class="mono">Index.md</dd><dt>Aliases</dt>');
    expect(html).not.toContain('Note id');
    expect(html).toContain('<dt>Neighbours</dt><dd>1 note</dd>');
    expect(html).toContain('<dt>Incoming edges</dt><dd>1</dd><dt>Outgoing edges</dt><dd>1</dd>');
    expect(html).not.toContain(' in · ');
    expect(html).toContain('<dt>Wiki links</dt><dd>0 in this note</dd>');
    expect(html.match(/&lt;\/aside&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/g)).toHaveLength(1);
  });

  it('groups neighbours as mutual, incoming only and outgoing only, and reports a self-link apart', () => {
    const note = {
      ...index,
      id: 'S.md',
      incoming: ['A.md', 'B.md', 'S.md'],
      outgoing: ['B.md', 'C.md', 'S.md'],
      inDegree: 3,
      outDegree: 3,
    };

    expect(neighbourGroups(note)).toEqual({
      mutual: ['B.md'],
      incoming: ['A.md'],
      outgoing: ['C.md'],
      neighbours: 3,
      selfLink: true,
    });
    const html = renderToStaticMarkup(
      <NoteDetails note={note} notesById={notesById} onSelect={() => undefined} />,
    );
    expect(html).toContain('<span class="muted"> · links to itself</span>');
    expect(html).toMatch(/relation-both[^>]*>.*?<\/svg>Mutual \(1\)/);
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

  it('asks the user to open a note when nothing is selected', () => {
    expect(
      renderToStaticMarkup(
        <NoteDetails note={null} notesById={notesById} onSelect={() => undefined} />,
      ),
    ).toBe('<aside class="details"><p class="muted">Open a note to see its details.</p></aside>');
  });
});

describe('Toolbar and App', () => {
  const toolbar = (graphMode: GraphMode, infoOpen = false) =>
    renderToStaticMarkup(
      <Toolbar
        graphMode={graphMode}
        onGraphMode={() => undefined}
        infoOpen={infoOpen}
        onToggleInfo={() => undefined}
      />,
    );

  it('has a Notes / Split / Graph control with icons and labels, and one information toggle (U-5, U-6)', () => {
    const html = toolbar('split');
    const segments = [...html.matchAll(/<button[^>]*class="segment"[^>]*>(.*?)<\/button>/g)].map(
      (match) => match[0],
    );

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatch(
      /aria-pressed="false" title="Show only the note">.*data-icon="file-lines".*<span>Notes<\/span>/,
    );
    expect(segments[1]).toMatch(
      /aria-pressed="true" title="Show the note and the graph side by side">.*data-icon="table-columns".*<span>Split<\/span>/,
    );
    expect(segments[2]).toMatch(
      /aria-pressed="false" title="Show only the graph">.*data-icon="circle-nodes".*<span>Graph<\/span>/,
    );
    expect(html.match(/data-icon="circle-info"/g)).toHaveLength(1);
    expect(html).toContain(
      'aria-pressed="false" aria-label="Show the details panel" title="Show the details panel"',
    );
    expect(toolbar('graph', true)).toContain(
      'aria-label="Hide the details panel" title="Hide the details panel"',
    );
    expect(html).not.toMatch(/sidebar|data-icon="bars"|angles|square-caret/);
  });

  it('shows the cropped synora symbol and the lowercase wordmark, with no sidebar button while the sidebar is open', () => {
    const html = toolbar('notes');

    expect(html).toMatch(
      /^<header class="toolbar"><span class="brand"><span class="brand-mark"><img src="data:image\/svg\+xml,[^"]*Standalone%20symbol%20·%20Lavender[^"]*" alt=""\/><\/span><span class="brand-name">synora<\/span><\/span><div class="segmented toolbar-centre"/,
    );
  });

  it('shows no vault name and no counters in the top bar', () => {
    const html = toolbar('notes');

    expect(html).not.toMatch(/\d+ notes?|\d+ edges?|class="vault"|class="counts"/);
  });

  it('shows empty states instead of the canvas for a vault without notes', () => {
    const empty: GraphSnapshot = {
      vaultName: 'empty',
      notes: [],
      edges: [],
      tagRelations: NO_TAG_RELATIONS,
    };

    const html = renderToStaticMarkup(
      <App snapshot={empty} source={browserSource} initialLayout={DEFAULT_LAYOUT} />,
    );

    expect(html).toContain('This vault has no Markdown notes.');
    expect(html).toContain('No Markdown notes.');
    expect(html).toContain('No notes to show.');
    expect(html).not.toContain('graph-canvas');
  });
});

describe('InfoPanel: details of the selected graph element (D-2 … D-4)', () => {
  const alone: SnapshotNote = { ...index, id: 'Alone.md', inDegree: 0, outDegree: 0, links: [] };
  const snapshot: GraphSnapshot = {
    vaultName: 'v',
    notes: [linked, hostile, alone],
    edges: [
      { source: 'Index.md', target: '<script>x.md' },
      { source: '<script>x.md', target: 'Index.md' },
    ],
    tagRelations: NO_TAG_RELATIONS,
  };
  const linkedById = new Map([
    [linked.id, linked],
    [
      hostile.id,
      {
        ...hostile,
        links: [
          { text: '[[Home]]', source: hostile.id, status: 'resolved' as const, target: 'Index.md' },
        ],
      },
    ],
    [alone.id, alone],
  ]);
  const render = (selection: Selection) =>
    renderToStaticMarkup(
      <InfoPanel
        snapshot={snapshot}
        selection={selection}
        notesById={linkedById}
        onSelect={() => undefined}
      />,
    );

  it('counts notes, edges, isolated notes, wiki links and problem links', () => {
    expect(graphStatistics(snapshot)).toEqual({
      notes: 3,
      edges: 2,
      isolated: 1,
      links: 3,
      problemLinks: 2,
    });
  });

  it('without a selection asks to select a node or edge and shows the graph statistics', () => {
    const html = render(null);

    expect(html).toContain(
      '<p class="muted info-empty">Select a node or edge to view details.</p>',
    );
    expect(html).toContain(
      '<dt>Notes</dt><dd>3</dd><dt>Edges</dt><dd>2</dd><dt>Isolated notes</dt><dd>1</dd>',
    );
    expect(html).toContain('<dt>Unresolved or ambiguous</dt><dd>2</dd>');
  });

  it('for a node shows the details, the link statistics and an Open note action unless it is the open note', () => {
    const html = render({ kind: 'node', id: 'Index.md' });
    const withAction = (openNoteId: string | null) =>
      renderToStaticMarkup(
        <InfoPanel
          snapshot={snapshot}
          selection={{ kind: 'node', id: 'Index.md' }}
          notesById={linkedById}
          onSelect={() => undefined}
          onOpenNote={() => undefined}
          openNoteId={openNoteId}
        />,
      );

    expect(html).toContain('<h2 class="details-title">Home page</h2>');
    expect(html).toContain(
      '<dt>Wiki links</dt><dd>3 in this note<span class="link-status unresolved"> · 2 unresolved or ambiguous</span></dd>',
    );
    expect(html).toContain('Links in this note (3)');
    expect(html).not.toContain('Select a node or edge');
    expect(html).not.toContain('Open note');
    expect(withAction(null)).toContain(
      '<button type="button" class="button"><svg class="icon" data-icon="file-lines"',
    );
    expect(withAction(null)).toContain('<span>Open note</span>');
    expect(withAction('Index.md')).not.toContain('Open note');
  });

  it('in Notes mode shows no graph statistics when nothing is open', () => {
    const html = renderToStaticMarkup(
      <InfoPanel
        snapshot={snapshot}
        selection={null}
        notesById={linkedById}
        onSelect={() => undefined}
        overview={false}
      />,
    );

    expect(html).toBe(
      '<div class="info-panel"><p class="muted info-empty">Open a note to see its details.</p></div>',
    );
  });

  it('for a one-way edge shows source, target, direction and the wiki links behind it', () => {
    const html = render({
      kind: 'edge',
      edge: { source: 'Index.md', target: '<script>x.md', mutual: false },
    });

    expect(html).toContain('<h2 class="details-title">Link</h2>');
    expect(html).toContain(
      '<dt>Source</dt><dd><button type="button" class="link-button" title="Index.md">Home page</button></dd>',
    );
    expect(html).toContain(
      '<dt>Target</dt><dd><button type="button" class="link-button" title="&lt;script&gt;x.md">',
    );
    expect(html).toContain(
      '<dt>Direction</dt><dd>From Home page to &lt;/aside&gt;&lt;script&gt;alert(1)&lt;/script&gt;</dd>',
    );
    expect(html).toContain('<dt>Wiki links</dt><dd>1</dd>');
    expect(html).toContain('<li class="mono">[[x]]</li>');
    expect(html).not.toContain('<script');
  });

  it('for a mutual edge lists the links of both directions', () => {
    const html = render({
      kind: 'edge',
      edge: { source: 'Index.md', target: '<script>x.md', mutual: true },
    });

    expect(html).toContain('<h2 class="details-title">Mutual link</h2>');
    expect(html).toContain('<dd>Both ways: each note links to the other</dd>');
    expect(html).toContain('<dt>Wiki links</dt><dd>2</dd>');
    expect(html).toContain('<li class="mono">[[x]]</li>');
    expect(html).toContain('<li class="mono">[[Home]]</li>');
  });

  it('for a self-loop says that the note links to itself', () => {
    const html = render({
      kind: 'edge',
      edge: { source: 'Alone.md', target: 'Alone.md', mutual: false },
    });

    expect(html).toContain('<h2 class="details-title">Self-link</h2>');
    expect(html).toContain('<dd>The note links to itself</dd>');
  });

  it('takes the links of an edge only from resolved occurrences with that target', () => {
    expect(edgeLinks(linkedById, 'Index.md', '<script>x.md').map((link) => link.text)).toEqual([
      '[[x]]',
    ]);
    expect(edgeLinks(linkedById, 'Index.md', 'Index.md')).toEqual([]);
    expect(edgeLinks(linkedById, 'Missing.md', 'Index.md')).toEqual([]);
  });
});

describe('App layout (U-1, U-4, U-5, U-6, U-7, D-1)', () => {
  const vault: GraphSnapshot = {
    vaultName: 'notes <v>',
    notes: [index, hostile],
    edges: [],
    tagRelations: NO_TAG_RELATIONS,
  };
  const render = (layout: Partial<Layout>) =>
    renderToStaticMarkup(
      <App
        snapshot={vault}
        source={browserSource}
        initialLayout={{ ...DEFAULT_LAYOUT, ...layout }}
      />,
    );

  it('fresh launch: Split, explorer open, details closed, graph visible, no note open', () => {
    const html = render({});

    expect(DEFAULT_LAYOUT).toMatchObject({
      graphMode: 'split',
      explorerOpen: true,
      infoOpen: false,
    });
    expect(html).toContain('class="graph-canvas"');
    expect(html).not.toContain('details-panel');
    expect(html).toContain('<nav class="explorer" aria-label="Sidebar">');
    expect(html).toContain('Open a note from the file explorer or the graph.');
  });

  it('groups the graph controls: view mode, then navigation and layout, then tag relations', () => {
    for (const graphMode of ['split', 'graph'] as const) {
      const html = render({ graphMode });
      const controls = html.slice(html.indexOf('<div class="graph-controls">'));
      const view = controls.indexOf(
        '<div class="graph-control-group"><span class="segmented graph-view-toggle"',
      );
      const navigation = controls.indexOf(
        '<div class="graph-control-group" role="group" aria-label="Graph navigation"><button type="button" class="icon-button" aria-label="Fit the graph to the view"',
      );
      const tags = controls.indexOf(
        '<div class="graph-control-group" role="group" aria-label="Tag relations"><button type="button" class="icon-button" aria-pressed="false"',
      );

      expect([graphMode, view >= 0, navigation > view, tags > navigation]).toEqual([
        graphMode,
        true,
        true,
        true,
      ]);
      expect(controls.match(/class="graph-control-group"/g)).toHaveLength(3);
      expect(controls).not.toContain('tag-threshold');
    }
  });

  it('split mode: explorer, note, then the graph column with the canvas above the details panel', () => {
    const html = render({ infoOpen: true });

    expect(html).toContain(
      'grid-template-columns:240px var(--splitter) minmax(0, 1fr) var(--splitter) 440px',
    );
    expect(html).toContain('<h2 class="panel-title" title="notes &lt;v&gt;">notes &lt;v&gt;</h2>');
    expect(html).toContain(
      '<section class="graph-column side" style="grid-area:side;grid-template-rows:minmax(160px, 1fr) var(--splitter) minmax(96px, 260px)" aria-label="Graph">',
    );
    const column = html.slice(html.indexOf('class="graph-column'));
    expect(column.indexOf('class="graph-canvas"')).toBeLessThan(
      column.indexOf('aria-label="Resize the details panel"'),
    );
    expect(column.indexOf('aria-label="Resize the details panel"')).toBeLessThan(
      column.indexOf('class="details-panel"'),
    );
    expect(column).toContain('aria-orientation="horizontal"');
    expect(column).toContain('Select a node or edge to view details.');
  });

  it('with the details panel closed the canvas fills the column', () => {
    const html = render({ infoOpen: false });

    expect(html).toContain(
      'style="grid-area:side;grid-template-rows:minmax(0, 1fr)" aria-label="Graph"',
    );
    expect(html).not.toContain('details-panel');
  });

  it('notes mode: no canvas, a note-only prompt, and no graph statistics in the details panel', () => {
    const html = render({ graphMode: 'notes', infoOpen: true });

    expect(html).not.toContain('graph-canvas');
    expect(html).toContain('Open a note from the file explorer.');
    expect(html).toContain('class="details-panel"');
    expect(html).not.toContain('Graph statistics');
    expect(html).not.toContain('Select a node or edge');
    expect(render({ graphMode: 'notes' })).toContain('minmax(0, 1fr) 0 0px');
  });

  it('graph mode: the graph takes the centre with no note prompt; the details show the overview', () => {
    const html = render({ graphMode: 'graph', infoOpen: true });

    expect(html).toContain('<section class="graph-column" style="grid-area:center;');
    expect(html).not.toContain('class="workspace"');
    expect(html).not.toContain('Open a note from');
    expect(html).toContain('<nav class="explorer"');
    expect(html).toContain('Select a node or edge to view details.');
  });

  it('a collapsed sidebar leaves a 34 px rail with the expand control; the branding stays alone', () => {
    const html = render({ explorerOpen: false, graphMode: 'notes' });

    expect(html).toContain('grid-template-columns:34px 0 minmax(0, 1fr) 0 0px');
    expect(html).toContain(
      '<nav class="sidebar-rail" aria-label="Sidebar"><button type="button" class="icon-button quiet" aria-label="Expand the sidebar" aria-expanded="false" title="Expand the sidebar"><svg class="icon" data-icon="square-caret-right"',
    );
    expect(html).not.toContain('class="explorer"');
    expect(html).not.toContain('role="separator"');
    expect(html).toMatch(
      /<span class="brand">.*?<\/span><\/span><div class="segmented toolbar-centre"/,
    );
  });

  it('uses only Font Awesome SVG icons: no icon fonts, emoji or arrow characters', () => {
    const html = render({}) + render({ graphMode: 'graph' }) + render({ graphMode: 'notes' });

    expect(html).toMatch(/<svg class="icon[^"]*" data-icon="[a-z-]+" viewBox="0 0 \d+ 512"/);
    expect(html).not.toMatch(/<i[ >]|class="fa|\p{Extended_Pictographic}|[←→—▸▾●↔]/u);
  });
});

describe('Tag navigation (TG-2 … TG-7)', () => {
  const tagged = (id: string, title: string, tags: string[]): SnapshotNote => ({
    ...index,
    id,
    path: id,
    title,
    tags,
  });
  const vaultNotes = [
    tagged('A.md', 'Alpha', ['graphs', 'cs']),
    tagged('B.md', 'Beta', ['graphs']),
    tagged('C.md', 'Gamma', []),
  ];
  const byId = new Map(vaultNotes.map((note) => [note.id, note]));
  const browser = (
    activeTag: string | null,
    sort: TagSort = 'name',
    entries = tagIndex(vaultNotes),
  ) =>
    renderToStaticMarkup(
      <TagBrowser
        entries={entries}
        notesById={byId}
        activeTag={activeTag}
        activeNoteId="B.md"
        sort={sort}
        onSort={() => undefined}
        onTag={() => undefined}
        onOpen={() => undefined}
      />,
    );

  it('lists every tag with its note count, a search field and the sort control', () => {
    const html = browser(null);
    const rows = [
      ...html.matchAll(
        /<span class="tree-label">([^<]*)<\/span><span class="tag-count">(\d+)<\/span>/g,
      ),
    ].map((match) => `${match[1]} ${match[2]}`);

    expect(rows).toEqual(['cs 1', 'graphs 2']);
    expect(browser(null, 'count')).toMatch(
      /graphs<\/span><span class="tag-count">2<\/span>.*cs<\/span>/s,
    );
    expect(html).toContain('placeholder="Search tags" aria-label="Search tags"');
    expect(html).toContain('aria-pressed="true" title="Sort tags by name"');
    expect(html).toContain('data-icon="arrow-down-a-z"');
    expect(html).toContain('data-icon="arrow-down-wide-short"');
    expect(html).not.toContain('tag-notes');
  });

  it('shows the notes of the active tag with a clear button and marks the open note', () => {
    const html = browser('graphs');

    expect(html).toContain('aria-pressed="true" title="Clear the tag filter graphs"');
    expect(html).toContain('<section class="tag-notes" aria-label="Notes tagged graphs">');
    expect(html).toContain('aria-label="Clear the tag filter" title="Clear the tag filter"');
    const notesSection = html.slice(html.indexOf('class="tag-notes"'));
    expect([...notesSection.matchAll(/title="([^"]+\.md)"/g)].map((match) => match[1])).toEqual([
      'A.md',
      'B.md',
    ]);
    expect(notesSection).toContain('class="tree-row active" aria-current="true" title="B.md"');
  });

  it('says so when the vault has no tags', () => {
    expect(browser(null, 'name', [])).toBe(
      '<p class="muted panel-empty">This vault has no tags.</p>',
    );
  });

  it('has Files and Tags tabs with icons; the selected tab shows its content', () => {
    const html = renderToStaticMarkup(
      <Sidebar
        vaultName="v"
        tab="tags"
        onTab={() => undefined}
        files={<p>files</p>}
        tags={<p>tags</p>}
        onCollapse={() => undefined}
      />,
    );

    expect(html).toContain(
      '<div class="sidebar-header"><h2 class="panel-title" title="v">v</h2><button type="button" class="icon-button quiet" aria-label="Collapse the sidebar" aria-expanded="true" title="Collapse the sidebar"><svg class="icon" data-icon="square-caret-left"',
    );

    expect(html).toContain(
      'role="tab" aria-selected="false"><svg class="icon" data-icon="folder-tree"',
    );
    expect(html).toContain('role="tab" aria-selected="true"><svg class="icon" data-icon="tags"');
    expect(html).toContain('<div class="sidebar-body" role="tabpanel"><p>tags</p></div>');
  });

  it('shows the active tag above the graph with a clear button', () => {
    expect(
      renderToStaticMarkup(<ActiveTagChip tag="graphs" onClear={() => undefined} />),
    ).toContain(
      '<span class="graph-filter" title="Notes tagged graphs"><svg class="icon" data-icon="tag" viewBox="0 0 ' +
        String(faTag.icon[0]) +
        ' 512" aria-hidden="true" focusable="false"><path fill="currentColor" d="' +
        String(faTag.icon[4]) +
        '"></path></svg><span class="graph-filter-label">graphs</span><button type="button" class="icon-button" aria-label="Clear the tag filter" title="Clear the tag filter"><svg class="icon" data-icon="xmark"',
    );
  });

  it('counts the matching notes in the details panel without changing the statistics', () => {
    const snapshot: GraphSnapshot = {
      vaultName: 'v',
      notes: vaultNotes,
      edges: [],
      tagRelations: NO_TAG_RELATIONS,
    };
    const plain = renderToStaticMarkup(
      <InfoPanel
        snapshot={snapshot}
        selection={null}
        notesById={byId}
        onSelect={() => undefined}
      />,
    );
    const filtered = renderToStaticMarkup(
      <InfoPanel
        snapshot={snapshot}
        selection={null}
        notesById={byId}
        onSelect={() => undefined}
        tagMatch={{ tag: 'graphs', count: 2 }}
      />,
    );

    expect(filtered).toContain('2 of 3 notes have the tag graphs.');
    expect(filtered.replace(/<p class="muted info-empty">2 of 3[^<]*<\/p>/, '')).toBe(plain);
  });

  it('opens the Tags tab in the app when the layout says so', () => {
    const html = renderToStaticMarkup(
      <App
        snapshot={{ vaultName: 'v', notes: vaultNotes, edges: [], tagRelations: NO_TAG_RELATIONS }}
        source={browserSource}
        initialLayout={{ ...DEFAULT_LAYOUT, sidebarTab: 'tags' }}
      />,
    );

    expect(html).toContain('<div class="tag-browser">');
    expect(html).not.toContain('role="tree"');
  });
});

describe('SnippetMenu (x7 S-2)', () => {
  const render = (refusalOf: (snippet: Snippet) => string | null) =>
    renderToStaticMarkup(
      <SnippetMenu
        snippets={SNIPPETS}
        refusalOf={refusalOf}
        position={{ top: 20, left: 40 }}
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );

  it('lists every snippet with icon, name, description and abbreviation; the first is active', () => {
    const html = render(() => null);

    expect(html).toContain(
      '<div class="snippet-menu" style="top:20px;left:40px" role="dialog" aria-label="Insert a snippet">',
    );
    expect(html).toContain('placeholder="Search snippets" aria-label="Search snippets"');
    expect(html.match(/role="option"/g)).toHaveLength(18);
    expect(html).toContain(
      'id="snippet-0" role="option" aria-selected="true" aria-disabled="false" class="snippet-item active"',
    );
    expect(html).toContain('<span class="snippet-name">Note template</span>');
    expect(html).toContain('<span class="snippet-abbreviation">;callout</span>');
    expect(html).toContain('data-icon="list-check"');
  });

  it('shows refused snippets disabled with the reason instead of the description', () => {
    const html = render((snippet) =>
      snippet.id === 'meta' ? 'The note already has frontmatter.' : null,
    );

    expect(html).toContain(
      'aria-disabled="true" class="snippet-item" title="The note already has frontmatter."',
    );
    expect(html).toContain(
      '<span class="snippet-description">The note already has frontmatter.</span>',
    );
  });
});

describe('SnippetMenu placement and active entry (DST-S1)', () => {
  it('renders the flipped, width-capped position from menuPlacement as inline style', () => {
    const html = renderToStaticMarkup(
      <SnippetMenu
        snippets={SNIPPETS}
        refusalOf={() => null}
        position={{ bottom: 44, left: 0, maxWidth: 250, maxHeight: 180 }}
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );

    expect(html).toContain(
      '<div class="snippet-menu" style="bottom:44px;left:0;max-width:250px;max-height:180px" role="dialog"',
    );
  });

  it('starts on the first enabled entry and points aria-activedescendant at it', () => {
    const html = renderToStaticMarkup(
      <SnippetMenu
        snippets={SNIPPETS}
        refusalOf={(snippet) => (snippet.id === 'note' ? 'Only for an empty note.' : null)}
        position={{ top: 0, left: 0 }}
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );

    expect(html).toContain('aria-activedescendant="snippet-1"');
    expect(html).toContain(
      'id="snippet-0" role="option" aria-selected="false" aria-disabled="true" class="snippet-item"',
    );
    expect(html).toContain(
      'id="snippet-1" role="option" aria-selected="true" aria-disabled="false" class="snippet-item active"',
    );
    expect(html).not.toContain('snippet-notice');
  });
});

describe('NoteEditor (x7)', () => {
  it('keeps the editor textarea markup of x6 and shows no menu or hint by default', () => {
    const html = renderToStaticMarkup(
      <NoteEditor
        value="text"
        readOnly={false}
        label="Markdown of A.md"
        onChange={() => undefined}
      />,
    );

    expect(html).toBe(
      '<div class="note-editor-frame"><textarea class="note-editor" spellCheck="false" aria-label="Markdown of A.md">text</textarea></div>',
    );
  });
});

describe('GraphLegend (connections of the selected note)', () => {
  const linked = (incoming: string[], outgoing: string[]): SnapshotNote => ({
    ...index,
    id: 'S.md',
    incoming,
    outgoing,
  });

  it('counts incoming, outgoing and mutual neighbours; a self-link is left out', () => {
    expect(connectionCounts(linked(['A.md', 'B.md', 'S.md'], ['B.md', 'C.md', 'S.md']))).toEqual({
      incoming: 1,
      outgoing: 1,
      mutual: 1,
    });
  });

  it('lists only the kinds the note has, each with an arrow icon, a label and the count', () => {
    const html = renderToStaticMarkup(<GraphLegend note={linked(['A.md'], ['A.md', 'C.md'])} />);

    expect(html).toContain(
      '<ul class="graph-legend" aria-label="Connections of the selected note">',
    );
    expect(html).not.toContain('Incoming');
    expect(html).toContain('data-icon="arrow-right-long"');
    expect(html).toContain('<span>Outgoing</span><span class="legend-count">1</span>');
    expect(html).toContain('data-icon="arrows-left-right"');
    expect(html).toContain('<span>Mutual</span><span class="legend-count">1</span>');
    expect(renderToStaticMarkup(<GraphLegend note={linked([], [])} />)).toBe('');
  });

  it('marks the incoming and outgoing lists of the details with the same arrows', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={index} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).toContain('data-icon="arrow-left-long" viewBox');
    expect(html).toMatch(/class="icon relation-in"[^>]*>.*?<\/svg>Incoming \(0\)/);
    expect(html).toMatch(/class="icon relation-out"[^>]*>.*?<\/svg>Outgoing \(0\)/);
  });
});

describe('Tag relations in the viewer (EXT-06.6)', () => {
  const data = (relations: TagRelation[], truncated = false) => ({
    relations,
    truncated,
    limit: 3000,
  });
  const controls = (
    enabled: boolean,
    truncated = false,
    threshold = 2,
    max = 3,
    thresholdOpen = true,
  ) =>
    renderToStaticMarkup(
      <TagLayerControls
        enabled={enabled}
        onToggle={() => undefined}
        threshold={threshold}
        max={max}
        onThreshold={() => undefined}
        data={data([{ notes: ['A.md', 'B.md'], sharedTags: ['x', 'y'] }], truncated)}
        shown={1}
        defaultThresholdOpen={thresholdOpen}
      />,
    );

  it('shows the drawn count on the toggle and keeps the threshold in a closed popover until asked', () => {
    const closed = controls(true, false, 2, 3, false);

    expect(closed).toContain('<span class="tag-layer-count">1</span>');
    expect(closed).toContain(
      'aria-haspopup="dialog" aria-expanded="false" aria-label="Minimum shared tags: 2"',
    );
    expect(closed).not.toContain('class="graph-popover"');
    expect(controls(true, true, 2, 3, false)).toContain(
      '<span class="tag-layer-count limited">1</span>',
    );
    expect(controls(true)).toContain(
      '<span class="graph-popover" role="dialog" aria-label="Minimum shared tags">',
    );
  });

  it('offers an off toggle by default with an icon and tooltip, and no threshold while off', () => {
    const html = controls(false);

    expect(html).toBe(
      `<button type="button" class="icon-button" aria-pressed="false" aria-label="Show relations through shared tags" title="Show relations through shared tags"><svg class="icon" data-icon="tags" viewBox="0 0 ${faTags.icon[0]} 512" aria-hidden="true" focusable="false"><path fill="currentColor" d="${String(faTags.icon[4])}"></path></svg></button>`,
    );
  });

  it('shows the shared-tag threshold when on, and says so when the drawing limit was reached', () => {
    const on = controls(true);
    const truncated = controls(true, true);

    expect(on).toContain('aria-pressed="true" aria-label="Hide relations through shared tags"');
    expect(on).toContain(
      '<span class="segmented tag-threshold" role="group" aria-label="Minimum shared tags" title="Minimum shared-tag threshold: draw a relation only when both notes share at least this many tags">',
    );
    expect(on).toContain('<output class="tag-threshold-value" aria-live="polite">2</output>');
    expect(on).toContain(
      'aria-label="Minimum shared tags: 2" title="Minimum shared-tag threshold: draw a relation only when both notes share at least this many tags">≥2</button>',
    );
    expect(on).toContain('aria-label="Fewer shared tags">');
    expect(on).toContain('aria-label="More shared tags">');
    expect(on).not.toContain('tag-layer-limit');
    expect(truncated).toContain(
      '<span class="tag-layer-limit" role="status">First 3,000 relations only; 1 shown</span>',
    );
  });

  it('labels the threshold popover and keeps the chosen threshold within 1 and the largest shared-tag count', () => {
    expect(controls(true)).toContain(
      '<span class="graph-popover" role="dialog" aria-label="Minimum shared tags"><span class="graph-popover-label">Minimum shared tags</span>',
    );
    expect([
      clampedThreshold(3, 4),
      clampedThreshold(6, 4),
      clampedThreshold(4, 2),
      clampedThreshold(0, 4),
      clampedThreshold(3, 0),
    ]).toEqual([3, 4, 2, 1, 1]);
  });

  it('steps the threshold between 1 and the largest shared-tag count', () => {
    const lowest = controls(true, false, 1, 4);
    const highest = controls(true, false, 4, 4);
    const only = controls(true, false, 1, 1);

    expect(lowest).toContain('aria-label="Fewer shared tags" disabled="">');
    expect(lowest).toContain('aria-label="More shared tags">');
    expect(highest).toContain('aria-label="Fewer shared tags">');
    expect(highest).toContain(
      'aria-label="More shared tags" title="No two notes share more than 4 tags" disabled="">',
    );
    expect(highest).toContain('aria-live="polite">4</output>');
    expect(only).toContain('aria-label="Fewer shared tags" disabled="">');
    expect(only).toContain(
      'aria-label="More shared tags" title="No two notes share more than 1 tag" disabled="">',
    );
  });

  it('shows a selected tag relation as undirected, with both notes and the shared tags as chips', () => {
    const html = renderToStaticMarkup(
      <InfoPanel
        snapshot={{
          vaultName: 'v',
          notes: [index, hostile],
          edges: [],
          tagRelations: NO_TAG_RELATIONS,
        }}
        selection={{
          kind: 'edge',
          edge: {
            source: 'Index.md',
            target: '<script>x.md',
            mutual: false,
            sharedTags: ['maths', '67'],
          },
        }}
        notesById={notesById}
        onSelect={() => undefined}
      />,
    );

    expect(html).toContain('<h2 class="details-title">Tag relation</h2>');
    expect(html).toContain(
      '<dd>Undirected: the notes share tags; neither links to the other through it</dd>',
    );
    expect(html).toContain('<dt>Shared tags</dt><dd>2</dd>');
    expect(html).toContain(
      '<button type="button" class="tag" title="Show notes tagged maths">maths</button>',
    );
    expect(html).not.toContain('Wiki links');
  });

  it('lists notes related by tags apart from the wiki-link statistics, with "at least" when truncated', () => {
    const render = (atLeast: boolean) =>
      renderToStaticMarkup(
        <NoteDetails
          note={index}
          notesById={notesById}
          onSelect={() => undefined}
          tagRelated={{ count: 4, atLeast }}
        />,
      );

    expect(render(false)).toContain('<dt>Related by tags</dt><dd>4 notes</dd>');
    expect(render(true)).toContain('<dt>Related by tags</dt><dd>at least 4 notes</dd>');
  });

  it('keeps the layer off on a fresh launch even when the vault has tag relations', () => {
    const html = renderToStaticMarkup(
      <App
        snapshot={{
          vaultName: 'v',
          notes: [index, hostile],
          edges: [],
          tagRelations: data([{ notes: ['<script>x.md', 'Index.md'], sharedTags: ['x'] }]),
        }}
        source={browserSource}
        initialLayout={DEFAULT_LAYOUT}
      />,
    );

    expect(html).toContain('aria-pressed="false" aria-label="Show relations through shared tags"');
    expect(html).not.toContain('tag-layer');
  });
});

describe('Icon (U-7)', () => {
  it('draws the definition with its own viewBox and path', () => {
    const html = renderToStaticMarkup(<Icon icon={faFolderOpen} className="x" />);

    expect(html).toBe(
      `<svg class="icon x" data-icon="folder-open" viewBox="0 0 ${faFolderOpen.icon[0]} ${faFolderOpen.icon[1]}" aria-hidden="true" focusable="false"><path fill="currentColor" d="${String(faFolderOpen.icon[4])}"></path></svg>`,
    );
    expect(faFolderOpen.icon[0]).toBe(576);
  });
});

describe('FileExplorer (U-1, U-3)', () => {
  const note = (id: string): SnapshotNote => ({
    ...index,
    id,
    path: id,
    title: `title of ${id}`,
    inDegree: 0,
    outDegree: 0,
    incoming: [],
    outgoing: [],
  });
  const notes = ['Index.md', 'CS/Graph.md', 'CS/Deep/Leaf.md', 'Graph.md', 'Alone.md'].map(note);
  const render = (activeId: string | null, dirty = false) =>
    renderToStaticMarkup(
      <FileExplorer notes={notes} activeId={activeId} dirty={dirty} onOpen={() => undefined} />,
    );

  it('lists folders before files, by file name, all expanded, with tree roles and levels', () => {
    const html = render(null);
    const labels = [...html.matchAll(/<span class="tree-label">([^<]*)<\/span>/g)].map((m) => m[1]);

    expect(labels).toEqual(['CS', 'Deep', 'Leaf', 'Graph', 'Alone', 'Graph', 'Index']);
    expect(html).toContain('<ul class="tree" role="tree">');
    expect(html).toContain('role="treeitem" aria-level="1" aria-expanded="true" title="CS"');
    expect(html).toContain(
      'role="treeitem" aria-level="3" aria-selected="false" title="CS/Deep/Leaf.md"',
    );
    expect(html).toContain('data-icon="folder-open"');
    expect(html).toContain('data-icon="file-lines"');
  });

  it('highlights the active note and marks unsaved changes on it', () => {
    const clean = render('CS/Graph.md');
    const dirty = render('CS/Graph.md', true);

    expect(clean).toContain(
      'class="tree-row active" style="padding-left:calc(1 * var(--indent) + var(--space-2))" role="treeitem" aria-level="2" aria-selected="true" title="CS/Graph.md"',
    );
    expect(clean).not.toContain('dirty-mark');
    expect(dirty).toContain('<span class="dirty-mark" title="Unsaved changes">');
  });
});

describe('NoteDetails: links, back and note content (P-2, P-4)', () => {
  it('lists every link of the note with its status; resolved targets and candidates are buttons', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={linked} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).toContain('Links in this note');
    expect(html).toContain(
      '<span class="mono">[[x]]</span> <button type="button" class="link-button" title="&lt;script&gt;x.md">&lt;/aside&gt;&lt;script&gt;alert(1)&lt;/script&gt;</button>',
    );
    expect(html).toContain(
      '<span class="mono">[[Gone]]</span> <span class="link-status unresolved">unresolved</span>',
    );
    expect(html).toContain(
      '<span class="link-status">ambiguous:</span> <button type="button" class="link-button" title="Index.md">Home page</button>',
    );
    expect(html).not.toContain('<script');
  });

  it('has no back button or note text any more, and shows "None" for empty aliases and tags', () => {
    const html = renderToStaticMarkup(
      <NoteDetails note={index} notesById={notesById} onSelect={() => undefined} />,
    );

    expect(html).not.toContain('Back');
    expect(html).toContain('<dt>Aliases</dt><dd><span class="muted">None</span></dd>');
    expect(html).toMatch(/<\/dl><h3 class="section-title"><svg class="icon relation-both"/);
  });
});

const COPY_ICON = renderToStaticMarkup(<Icon icon={faCopy} />);

describe('MarkdownView (P-3)', () => {
  it('renders every block and inline kind of the supported subset', () => {
    const html = renderToStaticMarkup(
      <MarkdownView
        text={[
          '# Title',
          '',
          'Text with `code`, [label](https://example.com) and [[Wiki]].',
          '',
          '- one',
          '- two',
          '',
          '1. first',
          '',
          '> quoted',
          '',
          '> [!note]',
          '> callout',
          '',
          '---',
          '',
          '```',
          'fenced [[x]]',
          '```',
        ].join('\n')}
      />,
    );

    expect(html).toBe(
      '<div class="markdown"><h1>Title</h1>' +
        '<p>Text with <code>code</code>, <span class="md-link" title="https://example.com">label</span> and <span class="wiki-link unknown" title="The file changed after the graph was built; save or reopen it to resolve links">Wiki</span>.</p>' +
        '<ul><li><p>one</p></li><li><p>two</p></li></ul>' +
        '<ol><li><p>first</p></li></ol>' +
        '<blockquote><p>quoted</p></blockquote>' +
        '<div class="md-callout" data-callout="note"><p class="md-callout-title">Note</p><p>callout</p></div>' +
        '<hr/>' +
        '<div class="md-code-block"><div class="md-code-header"><span class="md-code-language">Plain text</span>' +
        '<button type="button" class="icon-button quiet" aria-label="Copy code" title="Copy code">' +
        COPY_ICON +
        '</button></div><pre class="md-code"><code>fenced [[x]]\n</code></pre></div></div>',
    );
  });

  it('shows raw HTML, scripts and javascript: links as text', () => {
    const html = renderToStaticMarkup(
      <MarkdownView
        text={[
          '<script>alert(1)</script>',
          '',
          'Inline <img src=x onerror=alert(2)> and [x](javascript:alert(3)).',
        ].join('\n')}
      />,
    );

    expect(html).not.toMatch(/<script|<img|href=/);
    expect(html).toContain('<pre class="md-code">&lt;script&gt;alert(1)&lt;/script&gt;</pre>');
    expect(html).toContain('Inline &lt;img src=x onerror=alert(2)&gt; and ');
    expect(html).toContain('<span class="md-link" title="javascript:alert(3)">x</span>');
  });

  it('renders deeply nested containers without exhausting the stack', () => {
    const html = renderToStaticMarkup(<MarkdownView text={`${'> '.repeat(5000)}deep`} />);

    expect(html.match(/<blockquote>/g)).toHaveLength(65);
    expect(html).toContain('<pre class="md-code">');
  });
});

describe('MarkdownView: wiki links in View mode (P-3, W-1 … W-5)', () => {
  const link = (text: string, rest: Partial<LinkInfo> = {}): LinkInfo =>
    ({ text, source: 'Index.md', status: 'unresolved', ...rest }) as LinkInfo;
  const body = [
    'See [[Algorithms]], [[Graph Theory]] and [[Sorting#Quicksort|quicksort]].',
    '',
    'Missing: [[Missing Note]]. Twice: [[Graph]]. Heading: [[Sorting#Merge]]. Not a link: [[#Top]].',
    '',
    'Code `[[Algorithms]]` stays.',
    '',
    '```',
    '[[Algorithms]]',
    '```',
  ].join('\n');
  const resolutions: LinkInfo[] = [
    link('[[Algorithms]]', { status: 'resolved', target: 'CS/Algorithms.md' }),
    link('[[Graph Theory]]', { status: 'resolved', target: 'Graph.md' }),
    link('[[Sorting#Quicksort|quicksort]]', { status: 'resolved', target: 'Sorting.md' }),
    link('[[Missing Note]]'),
    link('[[Graph]]', { status: 'ambiguous', candidates: ['x/Graph.md', 'y/Graph.md'] }),
    link('[[Sorting#Merge]]', { status: 'resolved', target: 'Sorting.md' }),
  ];
  const render = (links: LinkInfo[] | undefined) =>
    renderToStaticMarkup(
      <MarkdownView text={body} source="Index.md" links={links} onOpen={() => undefined} />,
    );

  it('shows resolved links as buttons without brackets; an alias shows only the alias', () => {
    const html = render(resolutions);

    expect(html).toContain(
      '<p>See <button type="button" class="wiki-link" title="CS/Algorithms.md">Algorithms</button>, ' +
        '<button type="button" class="wiki-link" title="Graph.md">Graph Theory</button> and ' +
        '<button type="button" class="wiki-link" title="Sorting.md">quicksort</button>.</p>',
    );
    expect(html).toContain(
      '<button type="button" class="wiki-link" title="Sorting.md">Sorting &gt; Merge</button>',
    );
    expect(html).toContain('Not a link: [[#Top]].');
  });

  it('marks unresolved links and offers the candidates of ambiguous ones', () => {
    const html = render(resolutions);

    expect(html).toContain(
      'Missing: <span class="wiki-link unresolved" title="Unresolved: no note matches this link">Missing Note</span>.',
    );
    expect(html).toContain(
      '<span class="wiki-link ambiguous" title="Ambiguous: x/Graph.md, y/Graph.md">Graph<span class="wiki-candidates">' +
        '<button type="button" class="wiki-candidate" title="x/Graph.md">x/Graph</button>' +
        '<button type="button" class="wiki-candidate" title="y/Graph.md">y/Graph</button></span></span>',
    );
  });

  it('keeps wiki links in inline code and code blocks literal', () => {
    const html = render(resolutions);

    expect(html).toContain('<p>Code <code>[[Algorithms]]</code> stays.</p>');
    expect(html).toContain('<pre class="md-code"><code>[[Algorithms]]\n</code></pre>');
    expect(html.match(/class="wiki-link"/g)).toHaveLength(4);
  });

  it('never shows the brackets of a link outside code', () => {
    const html = render(resolutions)
      .replace(/<code>.*?<\/code>/gs, '')
      .replace('[[#Top]]', '');

    expect(html).not.toMatch(/\[\[|\]\]/);
  });

  it('marks every link as unknown when the snapshot does not match the text, instead of guessing', () => {
    const shifted = render(resolutions.slice(1));
    const changed = render([
      link('[[Other]]', { status: 'resolved', target: 'Other.md' }),
      ...resolutions.slice(1),
    ]);

    for (const html of [shifted, changed, render(undefined)]) {
      expect(html).not.toContain('class="wiki-link"');
      expect(html.match(/class="wiki-link unknown"/g)).toHaveLength(6);
      expect(html).toContain('>quicksort</span>');
    }
  });

  it('shows an escaped pipe as part of the target, a link inside a Markdown link and text around links', () => {
    const text = 'A [[B\\|b]] then [see [[C]]](https://x.test) end';
    const links = renderedWikiLinks(parseMarkdown(text), text, 'Index.md', [
      link('[[B\\|b]]', { status: 'resolved', target: 'B.md' }),
      link('[[C]]', { status: 'resolved', target: 'C.md' }),
    ]);
    const html = renderToStaticMarkup(
      <MarkdownView
        text={text}
        links={[
          link('[[B\\|b]]', { status: 'resolved', target: 'B.md' }),
          link('[[C]]', { status: 'resolved', target: 'C.md' }),
        ]}
      />,
    );

    expect(links.map(({ text: shown, state }) => [shown, state.status])).toEqual([
      ['B|b', 'resolved'],
      ['C', 'resolved'],
    ]);
    expect(html).toContain(
      '<p>A <button type="button" class="wiki-link" title="B.md">B|b</button> then ',
    );
    expect(html).toContain(
      '<span class="md-link" title="https://x.test">see <button type="button" class="wiki-link" title="C.md">C</button></span> end</p>',
    );
  });
});

describe('NoteContent in the workspace (P-2, P-3, P-5, E-1, E-3, E-5, U-4)', () => {
  const note: Note = {
    id: 'A.md',
    title: 'A',
    path: 'A.md',
    content: '---\ntitle: A\n---\nBody',
    bodyStart: 17,
    readOnly: null,
    baseline: 'h',
  };
  const ignore = () => undefined;

  function render(
    panel: Panel,
    {
      canEdit = true,
      pending = null,
      back = false,
    }: { canEdit?: boolean; pending?: Navigation | null; back?: boolean } = {},
  ): string {
    return renderToStaticMarkup(
      <NoteContent
        panel={panel}
        title="Title <A>"
        pending={pending}
        canEdit={canEdit}
        onBack={back ? ignore : undefined}
        onEdit={ignore}
        onView={ignore}
        onChange={ignore}
        onSave={ignore}
        onDiscard={ignore}
        onKeepEditing={ignore}
      />,
    );
  }

  it('shows an empty workspace, loading and error states', () => {
    expect(render({ kind: 'empty' })).toBe(
      '<section class="workspace" aria-label="Note"><p class="empty-state">Open a note from the file explorer or the graph.</p></section>',
    );
    expect(render({ kind: 'loading', id: 'A.md' })).toContain(
      '<p class="muted">Loading the note</p>',
    );
    const failed = render({ kind: 'failed', id: 'A.md', message: 'Cannot read <A.md>: not-found' });
    expect(failed).toContain(
      '<p class="note-error" role="alert"><svg class="icon" data-icon="triangle-exclamation"',
    );
    expect(failed).toContain('<span>Cannot read &lt;A.md&gt;: not-found</span>');
  });

  it('shows title, path, Back and the View/Edit switch in the header, and the body without frontmatter', () => {
    const html = render({ kind: 'viewing', note });
    const withBack = render({ kind: 'viewing', note }, { back: true });

    expect(html).toContain('<h1 class="note-title">Title &lt;A&gt;</h1>');
    expect(html).toContain('<p class="note-path mono">A.md</p>');
    expect(html).toContain('disabled="" aria-label="Back"');
    expect(withBack).not.toContain('disabled="" aria-label="Back"');
    expect(html).toContain('aria-pressed="true" title="View"');
    expect(html).toContain('aria-pressed="false" title="Edit this note"');
    expect(html).toContain('<div class="markdown"><p>Body</p></div>');
    expect(html).not.toContain('title: A');
  });

  it('shows tag chips as buttons under the path, marks the active tag, and no tag block without tags (TG-1)', () => {
    const withTags = (tags: string[] | undefined) =>
      renderToStaticMarkup(
        <NoteContent
          panel={{ kind: 'viewing', note }}
          title="A"
          tags={tags}
          activeTag="maths"
          pending={null}
          canEdit
          onBack={undefined}
          onEdit={ignore}
          onView={ignore}
          onChange={ignore}
          onSave={ignore}
          onDiscard={ignore}
          onKeepEditing={ignore}
        />,
      );

    const html = withTags(['maths', '<b>graphs</b>']);
    expect(html).toContain(
      '<p class="note-path mono">A.md</p><div class="note-tags"><ul class="tag-row" aria-label="Tags">' +
        '<li><button type="button" class="tag active" aria-pressed="true" title="Clear the tag filter maths">maths</button></li>' +
        '<li><button type="button" class="tag" aria-pressed="false" title="Show notes tagged &lt;b&gt;graphs&lt;/b&gt;">&lt;b&gt;graphs&lt;/b&gt;</button></li></ul>',
    );
    expect(html).toContain('<ul class="tag-row tag-measure" aria-hidden="true">');
    expect(html).not.toContain('<b>');
    for (const empty of [[], undefined]) {
      expect(withTags(empty)).not.toContain('note-tags');
    }
  });

  it('renders the wiki links of the open note from the snapshot links (W-1)', () => {
    const html = renderToStaticMarkup(
      <NoteContent
        panel={{ kind: 'viewing', note: { ...note, content: 'To [[B|bee]]', bodyStart: 0 } }}
        title="A"
        links={[{ text: '[[B|bee]]', source: 'A.md', status: 'resolved', target: 'B.md' }]}
        onOpenLink={ignore}
        pending={null}
        canEdit
        onBack={undefined}
        onEdit={ignore}
        onView={ignore}
        onChange={ignore}
        onSave={ignore}
        onDiscard={ignore}
        onKeepEditing={ignore}
      />,
    );

    expect(html).toContain(
      '<p>To <button type="button" class="wiki-link" title="B.md">bee</button></p>',
    );
  });

  it('disables Edit with the reason for read-only notes and in browser mode', () => {
    const readOnly = render({ kind: 'viewing', note: { ...note, readOnly: 'not-utf8' } });
    const browser = render({ kind: 'viewing', note }, { canEdit: false });

    expect(readOnly).toContain(
      'aria-pressed="false" disabled="" title="This file is not valid UTF-8',
    );
    expect(readOnly).toContain('<p class="note-warning"><svg');
    expect(browser).toContain(
      'aria-pressed="false" disabled="" title="Editing is available in the desktop app."',
    );
  });

  it('shows the editor, Save, the unsaved marker, the question before leaving and the save error', () => {
    const clean = render({ kind: 'editing', note, text: note.content, saving: false, error: null });
    const dirty = render(
      { kind: 'editing', note, text: 'changed <b>', saving: false, error: 'Cannot write A.md' },
      { pending: { kind: 'open', id: 'B.md' } },
    );
    const saving = render({ kind: 'editing', note, text: 'changed', saving: true, error: null });

    expect(clean).toContain(
      '<textarea class="note-editor" spellCheck="false" aria-label="Markdown of A.md">',
    );
    expect(clean).toContain('disabled="" title="Save (Ctrl+S / Cmd+S)"');
    expect(clean).not.toContain('dirty-mark');
    expect(clean).toContain('aria-pressed="true" disabled="" title="Edit this note"');
    expect(dirty).toContain('changed &lt;b&gt;</textarea>');
    expect(dirty).toContain('<span class="dirty-mark" title="Unsaved changes">');
    expect(dirty).toContain('Save the changes before leaving this note?');
    expect(dirty).toContain('>Discard</button>');
    expect(dirty).toContain('>Keep editing</button>');
    expect(dirty).toContain('<span>Cannot write A.md</span>');
    expect(saving).toContain('<span>Saving</span>');
    expect(saving).toContain('readOnly=""');

    // Save lives in the compact editor footer, never in the note header, and disappears in View mode.
    const headerOf = (html: string) =>
      html.slice(html.indexOf('<header class="note-header"'), html.indexOf('</header>'));
    const footerOf = (html: string) =>
      html.slice(html.indexOf('<footer class="note-editor-footer"'));

    expect(headerOf(clean)).not.toContain('Save (Ctrl+S / Cmd+S)');
    expect(footerOf(clean)).toContain('disabled="" title="Save (Ctrl+S / Cmd+S)"');
    expect(footerOf(dirty)).toContain('title="Save (Ctrl+S / Cmd+S)"');
    expect(footerOf(dirty)).not.toContain('disabled="" title="Save (Ctrl+S / Cmd+S)"');
    expect(footerOf(saving)).toContain('disabled="" title="Save (Ctrl+S / Cmd+S)"');

    const viewing = render({ kind: 'viewing', note });
    expect(viewing).not.toContain('note-editor-footer');
    expect(viewing).not.toContain('Save (Ctrl+S / Cmd+S)');
  });
});

describe('2D / 3D graph view (x9)', () => {
  const toggle = (view: '2d' | '3d', unavailable: string | null = null) =>
    renderToStaticMarkup(
      <GraphViewToggle view={view} onView={() => undefined} unavailable={unavailable} />,
    );

  it('offers a compact 2D / 3D switch with tooltips', () => {
    expect(toggle('2d')).toBe(
      '<span class="segmented graph-view-toggle" role="group" aria-label="Graph view">' +
        '<button type="button" class="segment" aria-pressed="true" title="Show the graph in 2D">2D</button>' +
        '<button type="button" class="segment" aria-pressed="false" title="Show the graph in 3D: drag to rotate, scroll to zoom, right-drag to pan">3D</button>' +
        '</span>',
    );
    expect(toggle('3d')).toContain('aria-pressed="true" title="Show the graph in 3D');
  });

  it('disables only 3D, with the reason, when it cannot be shown', () => {
    const html = toggle(
      '2d',
      "3D view needs WebGL 2, which isn't available on this system. The 2D graph works normally.",
    );

    expect(html).toContain(
      'aria-pressed="false" disabled="" title="3D view needs WebGL 2, which isn&#x27;t available on this system. The 2D graph works normally.">3D</button>',
    );
    expect(html).toContain('aria-pressed="true" title="Show the graph in 2D">2D</button>');
  });

  it('starts in 2D with the Cytoscape canvas; the 3D renderer is not loaded', () => {
    const html = renderToStaticMarkup(
      <App
        snapshot={{
          vaultName: 'v',
          notes: [index, hostile],
          edges: [],
          tagRelations: NO_TAG_RELATIONS,
        }}
        source={browserSource}
        initialLayout={DEFAULT_LAYOUT}
      />,
    );

    expect(html).toContain('<div class="graph-canvas"></div>');
    expect(html).not.toContain('graph-canvas-3d');
    expect(html).not.toContain('Loading the 3D view');
    expect(html).toMatch(/aria-pressed="true" title="Show the graph in 2D">2D<\/button>/);
  });
});

describe('Layout controls (x9d)', () => {
  const controls = (view: '2d' | '3d', pinnedTitle: string | null) =>
    renderToStaticMarkup(
      <LayoutControls
        view={view}
        pinnedTitle={pinnedTitle}
        onUnpin={() => undefined}
        onReset={() => undefined}
      />,
    );

  it('offers Unpin for the selected pinned note in 3D, disabled otherwise', () => {
    expect(controls('3d', 'Graph Theory')).toContain(
      'aria-label="Unpin Graph Theory" title="Unpin Graph Theory">',
    );
    expect(controls('3d', null)).toContain(
      'aria-label="Select a pinned note to unpin it" title="Select a pinned note to unpin it" disabled="">',
    );
    expect(controls('3d', null)).toContain('data-icon="thumbtack-slash"');
  });

  it('offers Reset layout in both views and Unpin only in 3D', () => {
    expect(controls('3d', null)).toContain(
      'title="Reset the 3D layout: unpin every note and arrange the graph again"',
    );
    expect(controls('2d', 'Graph Theory')).not.toContain('Unpin');
    expect(controls('2d', null)).toContain('title="Reset the 2D layout: arrange the graph again"');
    expect(controls('2d', null)).toContain('data-icon="rotate-left"');
  });

  it('shows Reset layout in the graph controls of a fresh launch', () => {
    const html = renderToStaticMarkup(
      <App
        snapshot={{
          vaultName: 'v',
          notes: [index, hostile],
          edges: [],
          tagRelations: NO_TAG_RELATIONS,
        }}
        source={browserSource}
        initialLayout={DEFAULT_LAYOUT}
      />,
    );

    expect(html).toContain('title="Reset the 2D layout: arrange the graph again"');
    expect(html).not.toContain('Unpin');
  });
});
