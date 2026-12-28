import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';
import {
  DEFAULT_LAYOUT,
  type GraphMode,
  type Layout,
  launchLayout,
  noteOpeningLayout,
  requestedLayout,
  storedLayout,
} from '../src/layout.js';
import type { NoteSource } from '../src/note-source.js';
import {
  latestRequest,
  type OpenRequest,
  openRequestOf,
  startupView,
  withoutView,
} from '../src/open-request.js';
import { type GraphSnapshot, NO_TAG_RELATIONS, type SnapshotNote } from '../src/snapshot.js';

const note: SnapshotNote = {
  id: 'Index.md',
  title: 'Index',
  path: 'Index.md',
  aliases: [],
  tags: [],
  inDegree: 0,
  outDegree: 0,
  incoming: [],
  outgoing: [],
  links: [],
};
const vault: GraphSnapshot = {
  vaultName: 'vault',
  notes: [note],
  edges: [],
  tagRelations: NO_TAG_RELATIONS,
};
const source: NoteSource = { readNote: async () => ({ ok: false, message: 'unused' }) };

function pressedMode(html: string): string[] {
  const group = html.slice(html.indexOf('aria-label="View"'));
  return group
    .slice(0, group.indexOf('</div>'))
    .split('<button')
    .slice(1)
    .filter((button) => button.includes('aria-pressed="true"'))
    .map((button) => /<span>([^<]+)<\/span>/.exec(button)?.[1] ?? '');
}

describe('one-shot Graph View on launch (AC-25.1, AC-25.6)', () => {
  const render = (graphMode: GraphMode, requestedView?: 'graph' | null) =>
    renderToStaticMarkup(
      <App
        snapshot={vault}
        source={source}
        initialLayout={{ ...DEFAULT_LAYOUT, graphMode }}
        {...(requestedView === undefined ? {} : { requestedView })}
      />,
    );

  it('opens a vault saved in Split or Notes mode in Graph mode when the launch asks for graph', () => {
    for (const saved of ['split', 'notes'] as const) {
      const requested = render(saved, 'graph');

      expect(pressedMode(requested)).toEqual(['Graph']);
      expect(requested).toBe(render('graph'));
      expect(requested).not.toBe(render(saved));
    }
  });

  it('keeps the saved mode when the launch asks for no view', () => {
    for (const saved of ['split', 'notes', 'graph'] as const) {
      expect(render(saved, null)).toBe(render(saved));
      expect(pressedMode(render(saved))).toEqual([
        { split: 'Split', notes: 'Notes', graph: 'Graph' }[saved],
      ]);
    }
  });
});

describe('the saved layout during a one-shot Graph View', () => {
  const split = { ...DEFAULT_LAYOUT, graphMode: 'split' as const };

  it('shows Graph but remembers the previous mode for storing', () => {
    expect(launchLayout(split, 'graph')).toEqual({
      layout: { ...split, graphMode: 'graph' },
      storedMode: 'split',
    });
    expect(launchLayout(split, null)).toEqual({ layout: split, storedMode: null });
    const graph = { ...DEFAULT_LAYOUT, graphMode: 'graph' as const };
    expect(launchLayout(graph, 'graph')).toEqual({ layout: graph, storedMode: null });
  });

  it('stores the previous mode with other layout changes while Graph stays shown', () => {
    const shown = { ...split, graphMode: 'graph' as const, explorerWidth: 300 };

    expect(storedLayout(shown, 'split')).toEqual({
      layout: { ...shown, graphMode: 'split' },
      storedMode: 'split',
    });
  });

  it('stores the chosen mode once the user leaves Graph, and from then on', () => {
    const left = { ...split, graphMode: 'notes' as const };
    const after = storedLayout(left, 'split');

    expect(after).toEqual({ layout: left, storedMode: null });
    const back = { ...split, graphMode: 'graph' as const };
    expect(storedLayout(back, after.storedMode)).toEqual({ layout: back, storedMode: null });
  });
});

describe('pending open requests (AC-25.5)', () => {
  const request = (directory: string): OpenRequest => ({ directory, view: null });

  it('delivers at once when idle', () => {
    const slot = latestRequest<OpenRequest>();
    const delivered: string[] = [];
    slot.offer(request('/a'), false, (r) => delivered.push(r.directory));
    slot.drain((r) => delivered.push(`drained ${r.directory}`));

    expect(delivered).toEqual(['/a']);
  });

  it('keeps only the latest request while busy and delivers it once when the switch ends', () => {
    const slot = latestRequest<OpenRequest>();
    const delivered: string[] = [];
    const deliver = (r: OpenRequest) => delivered.push(r.directory);
    slot.offer(request('/a'), true, deliver);
    slot.offer(request('/b'), true, deliver);
    slot.offer(request('/c'), true, deliver);

    expect(delivered).toEqual([]);
    slot.drain(deliver);
    slot.drain(deliver);
    expect(delivered).toEqual(['/c']);
  });

  it('drops a held request when a newer one is delivered directly', () => {
    const slot = latestRequest<OpenRequest>();
    const delivered: string[] = [];
    const deliver = (r: OpenRequest) => delivered.push(r.directory);
    slot.offer(request('/old'), true, deliver);
    slot.offer(request('/new'), false, deliver);
    slot.drain(deliver);

    expect(delivered).toEqual(['/new']);
  });
});

describe('open request payload in the renderer', () => {
  it('accepts a directory with an optional graph view and keeps the path unchanged', () => {
    const nfd = '/Users/me/Café notes';

    expect(openRequestOf({ directory: nfd, view: 'graph' })).toEqual({
      directory: nfd,
      view: 'graph',
    });
    expect(openRequestOf({ directory: '/a b', view: 'notes' })).toEqual({
      directory: '/a b',
      view: null,
    });
  });

  it('rejects anything without a directory string', () => {
    for (const value of [null, 'x', 42, {}, { directory: '' }, { directory: 7, view: 'graph' }]) {
      expect(openRequestOf(value)).toBeNull();
    }
  });

  it('reads the startup view from the page query', () => {
    expect(startupView('?view=graph')).toBe('graph');
    expect(startupView('?view=notes')).toBeNull();
    expect(startupView('')).toBeNull();
  });
});

function workspace(saved: GraphMode, view: 'graph' | null) {
  const opening = launchLayout({ ...DEFAULT_LAYOUT, graphMode: saved }, view);
  let layout: Layout = opening.layout;
  let storedMode = opening.storedMode;
  const stored: GraphMode[] = [];
  const commit = (next: Layout) => {
    layout = next;
    const persisted = storedLayout(layout, storedMode);
    storedMode = persisted.storedMode;
    stored.push(persisted.layout.graphMode);
  };
  commit(layout);
  return {
    stored,
    shown: () => layout.graphMode,
    openNote: () => commit(noteOpeningLayout(layout, storedMode)),
    pick: (graphMode: GraphMode) => commit({ ...layout, graphMode }),
    resize: () => commit({ ...layout, explorerWidth: layout.explorerWidth + 10 }),
    handOff: (requested: 'graph' | null) => {
      const next = requestedLayout(layout, storedMode, requested);
      if (next.layout !== layout) {
        storedMode = next.storedMode;
        commit(next.layout);
      }
    },
  };
}

describe('persisted mode around a one-shot Graph View (CP-B finding 1)', () => {
  it('cold start: shows Graph and keeps storing the saved mode', () => {
    for (const saved of ['notes', 'split'] as const) {
      const app = workspace(saved, 'graph');
      app.resize();

      expect(app.shown()).toBe('graph');
      expect(app.stored).toEqual([saved, saved]);
    }
  });

  it('opening a note during the one-shot returns to the saved Notes or Split mode', () => {
    for (const saved of ['notes', 'split'] as const) {
      const app = workspace(saved, 'graph');
      app.openNote();

      expect(app.shown()).toBe(saved);
      expect(app.stored).toEqual([saved, saved]);
    }
  });

  it('opening a note from a Graph mode the user chose still switches to Split and saves it', () => {
    const app = workspace('graph', null);
    app.openNote();

    expect(app.shown()).toBe('split');
    expect(app.stored).toEqual(['graph', 'split']);
  });

  it('leaves a mode that already shows notes unchanged', () => {
    const notes = { ...DEFAULT_LAYOUT, graphMode: 'notes' as const };

    expect(noteOpeningLayout(notes, null)).toBe(notes);
    expect(noteOpeningLayout(notes, 'split')).toBe(notes);
  });

  it('a hand-off with graph shows Graph without saving it, and a note brings back Notes', () => {
    const app = workspace('notes', null);
    app.handOff('graph');

    expect(app.shown()).toBe('graph');
    expect(app.stored).toEqual(['notes', 'notes']);
    app.handOff('graph');
    app.openNote();
    expect(app.shown()).toBe('notes');
    expect(app.stored).toEqual(['notes', 'notes', 'notes']);
  });

  it('a hand-off without a view, or onto a Graph the user chose, changes nothing', () => {
    const notes = workspace('notes', null);
    notes.handOff(null);
    expect(notes.shown()).toBe('notes');
    expect(notes.stored).toEqual(['notes']);

    const graph = workspace('graph', null);
    graph.handOff('graph');
    graph.openNote();
    expect(graph.stored).toEqual(['graph', 'split']);
  });

  it('picking Split or Notes during the one-shot saves that choice, from then on', () => {
    for (const picked of ['split', 'notes'] as const) {
      const app = workspace('notes', 'graph');
      app.pick(picked);
      app.pick('graph');

      expect(app.stored).toEqual(['notes', picked, 'graph']);
    }
  });

  it('clicking Graph during the one-shot saves nothing new', () => {
    const app = workspace('notes', 'graph');
    app.pick('graph');
    app.pick('graph');

    expect(app.shown()).toBe('graph');
    expect(app.stored).toEqual(['notes', 'notes', 'notes']);
  });

  it('keeps the requested layout and remembered mode when the view is already shown', () => {
    const shown = { ...DEFAULT_LAYOUT, graphMode: 'graph' as const };

    expect(requestedLayout(shown, 'notes', 'graph')).toEqual({
      layout: shown,
      storedMode: 'notes',
    });
    const split = { ...DEFAULT_LAYOUT, graphMode: 'split' as const, explorerWidth: 300 };
    expect(requestedLayout(split, null, 'graph')).toEqual({
      layout: { ...split, graphMode: 'graph' },
      storedMode: 'split',
    });
    expect(requestedLayout(split, null, null).layout).toBe(split);
  });
});

describe('startup view applied once (CP-B finding 5)', () => {
  it('removes only the view from the page address so a reload keeps the saved mode', () => {
    expect(withoutView('synora://app/desktop.html?view=graph')).toBe('synora://app/desktop.html');
    expect(withoutView('http://localhost:5173/desktop.html?a=1&view=graph#x')).toBe(
      'http://localhost:5173/desktop.html?a=1#x',
    );
    expect(withoutView('synora://app/desktop.html')).toBe('synora://app/desktop.html');
    expect(
      startupView(new URL(withoutView('synora://app/desktop.html?view=graph')).search),
    ).toBeNull();
  });
});
