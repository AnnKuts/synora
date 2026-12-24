import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';
import { DEFAULT_LAYOUT, type GraphMode, launchLayout, storedLayout } from '../src/layout.js';
import type { NoteSource } from '../src/note-source.js';
import {
  latestRequest,
  type OpenRequest,
  openRequestOf,
  startupView,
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
