import type cytoscape from 'cytoscape';
import { describe, expect, it } from 'vitest';
import {
  FIT_MAX_ZOOM,
  fitZoom,
  focusExtent,
  focusZoom,
  FOCUS,
  GRAPH_FONT,
  GRAPH_FONT_FACES,
  filteredOutIds,
  selectionRelations,
  tagRelationElements,
  GRAPH_PADDING,
  GRAPH_TOKENS,
  graphElements,
  graphStyle,
} from '../src/graph-style.js';
import type { SnapshotEdge, SnapshotNote } from '../src/snapshot.js';

const note = (id: string): SnapshotNote => ({
  id,
  title: `title ${id}`,
  path: id,
  aliases: [],
  tags: [],
  inDegree: 0,
  outDegree: 0,
  incoming: [],
  outgoing: [],
  links: [],
});
const edge = (source: string, target: string): SnapshotEdge => ({ source, target });

function edgeElements(elements: cytoscape.ElementDefinition[]) {
  return elements
    .filter((element) => element.data.source !== undefined)
    .map(
      ({ data, classes }) =>
        `${data.source} -> ${data.target}${classes ? ` (${String(classes)})` : ''}`,
    );
}

const colors = Object.fromEntries(
  Object.entries(GRAPH_TOKENS).map(([name, [, fallback]]) => [name, fallback]),
) as unknown as Parameters<typeof graphStyle>[0];
const style = (selector: string) =>
  (graphStyle(colors) as Array<{ selector: string; style: Record<string, unknown> }>).find(
    (rule) => rule.selector === selector,
  )?.style;

describe('graph elements', () => {
  it('draws a pair of opposite edges once, with arrows at both ends; one-way edges and loops stay as they are', () => {
    const elements = graphElements(['A', 'B', 'C', 'D'].map(note), [
      edge('A', 'B'),
      edge('B', 'A'),
      edge('B', 'C'),
      edge('C', 'C'),
      edge('D', 'B'),
      edge('B', 'D'),
    ]);

    expect(elements.slice(0, 4).map(({ data }) => data)).toEqual([
      { id: 'A', label: 'title A' },
      { id: 'B', label: 'title B' },
      { id: 'C', label: 'title C' },
      { id: 'D', label: 'title D' },
    ]);
    expect(edgeElements(elements)).toEqual([
      'A -> B (mutual)',
      'B -> C',
      'C -> C',
      'D -> B (mutual)',
    ]);
    expect(new Set(elements.map(({ data }) => data.id)).size).toBe(elements.length);
  });

  it('keeps every connected pair reachable in both directions it had', () => {
    const edges = [edge('x/a', 'b'), edge('b', 'x/a'), edge('b', 'c'), edge('c', 'x/a')];
    const drawn = graphElements(['x/a', 'b', 'c'].map(note), edges).filter(
      (element) => element.data.source !== undefined,
    );
    const directions = drawn.flatMap(({ data, classes }) =>
      classes === 'mutual'
        ? [`${data.source}>${data.target}`, `${data.target}>${data.source}`]
        : [`${data.source}>${data.target}`],
    );

    expect(directions.sort()).toEqual(edges.map((e) => `${e.source}>${e.target}`).sort());
  });

  it('does not confuse ids that contain separators', () => {
    const elements = graphElements(['a b', 'a', 'b c'].map(note), [
      edge('a b', 'c'),
      edge('a', 'b c'),
    ]);

    expect(edgeElements(elements)).toEqual(['a b -> c', 'a -> b c']);
  });
});

describe('graph style', () => {
  it('uses small nodes, thin edges, small arrows and small labels', () => {
    expect(style('node')).toMatchObject({
      width: 7,
      height: 7,
      'font-size': 7.5,
      'text-margin-y': 4,
    });
    expect(style('edge')).toMatchObject({
      width: 0.7,
      'arrow-scale': 0.5,
      'curve-style': 'straight',
    });
    expect(String(style('node')?.['font-family'])).toMatch(/^"IBM Plex Sans", /);
  });

  it('draws mutual edges with a source arrow and loops as curves', () => {
    expect(style('edge.mutual')).toMatchObject({ 'source-arrow-shape': 'triangle' });
    expect(style('edge:loop')).toMatchObject({ 'curve-style': 'bezier' });
  });

  it('draws regular nodes in periwinkle, unrelated ones muted, the selection in flat rose, no outline', () => {
    expect(style('node')).toMatchObject({ 'background-color': '#9b9bcb', color: '#9690a3' });
    expect(style('edge')).toMatchObject({ 'line-color': '#666175', width: 0.7 });
    expect(style('node.faded')).toEqual({ 'background-color': '#666175', color: '#827c8e' });
    expect(style('edge.faded')).toEqual({ opacity: 0.6 });
    expect(style('node.selected')).toMatchObject({ 'background-color': '#d5a1b8', width: 9 });
    expect(style('node.selected')).not.toHaveProperty('border-width');
    expect(style('edge.selected')).toMatchObject({ 'line-color': '#d5a1b8', width: 1.2 });
    expect(style('node.endpoint')).toMatchObject({ 'background-color': '#b5a5d6' });
    expect(JSON.stringify(graphStyle(colors))).not.toMatch(
      /border|shadow|underlay|overlay-opacity/,
    );
  });

  it('takes its colours from the design tokens of styles.css', async () => {
    const { readFile } = await import('node:fs/promises');
    const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');

    for (const [property, fallback] of Object.values(GRAPH_TOKENS)) {
      expect(css).toContain(`${property}: ${fallback};`);
    }
  });
});

describe('fit zoom', () => {
  it('zooms a small graph in at most 2.2 times, with a small margin', () => {
    expect(fitZoom(4)).toBe(FIT_MAX_ZOOM);
    expect(fitZoom(0.6)).toBe(0.6);
    expect(fitZoom(1.5)).toBe(1.5);
    expect(FIT_MAX_ZOOM).toBe(2.2);
    expect(GRAPH_PADDING).toBeLessThanOrEqual(24);
  });
});

describe('tag filter presentation (TG-7)', () => {
  it('fades notes outside the matching set and every edge touching one of them, including mutual edges and loops', () => {
    const elements = graphElements(['A', 'B', 'C', 'D'].map(note), [
      edge('A', 'B'),
      edge('B', 'A'),
      edge('B', 'C'),
      edge('C', 'C'),
      edge('A', 'A'),
      edge('D', 'A'),
    ]);
    const labelled = (ids: string[]) =>
      ids.map((id) => {
        const element = elements.find(({ data }) => data.id === id);
        return element?.data.source === undefined
          ? id
          : `${element.data.source}-${element.data.target}`;
      });

    expect(labelled(filteredOutIds(elements, new Set(['A', 'B'])))).toEqual([
      'C',
      'D',
      'B-C',
      'C-C',
      'D-A',
    ]);
    expect(filteredOutIds(elements, new Set(['A', 'B', 'C', 'D']))).toEqual([]);
    expect(filteredOutIds(elements, new Set())).toHaveLength(elements.length);
  });

  it('keeps every element: the filter only adds a class', () => {
    const elements = graphElements(['A', 'B'].map(note), [edge('A', 'B')]);
    const before = JSON.stringify(elements);

    filteredOutIds(elements, new Set(['A']));

    expect(JSON.stringify(elements)).toBe(before);
  });

  it('fades less than a selection would hide, and selection rules win over the filter', () => {
    const rules = (
      graphStyle(colors) as Array<{ selector: string; style: Record<string, unknown> }>
    ).map((rule) => rule.selector);
    const at = (selector: string) => rules.indexOf(selector);

    expect(style('.filtered-out')).toEqual({ opacity: 0.3 });
    expect(at('.filtered-out')).toBeGreaterThan(at('edge.faded'));
    for (const selector of [
      'node.rel-in',
      'edge.rel-out',
      'edge.rel-both',
      'node.endpoint',
      'node.selected',
      'edge.selected',
    ]) {
      expect(at(selector)).toBeGreaterThan(at('.filtered-out'));
      expect(style(selector)).toMatchObject({ opacity: 1 });
    }
  });
});

describe('focus on a selected node', () => {
  it('measures the box centred on the node that holds its whole neighbourhood', () => {
    expect(focusExtent({ x: 0, y: 0 }, { x1: -30, x2: 100, y1: -10, y2: 20 })).toEqual({
      width: 200,
      height: 40,
    });
    expect(focusExtent({ x: 5, y: 5 }, { x1: 0, x2: 10, y1: 0, y2: 10 })).toEqual({
      width: 10,
      height: 10,
    });
  });

  it('lets the neighbourhood fill the panel up to the margin; the tighter side decides', () => {
    expect(focusZoom({ width: 280, height: 100 }, { width: 500, height: 400 }, true)).toBeCloseTo(
      (500 - 2 * FOCUS.padding) / 280,
    );
    expect(focusZoom({ width: 100, height: 300 }, { width: 500, height: 400 }, true)).toBeCloseTo(
      (400 - 2 * FOCUS.padding) / 300,
    );
  });

  it('never zooms in beyond the limit for a small neighbourhood or out beyond it for a narrow panel', () => {
    expect(focusZoom({ width: 20, height: 20 }, { width: 800, height: 600 }, true)).toBe(
      FOCUS.maxZoom,
    );
    expect(focusZoom({ width: 600, height: 600 }, { width: 200, height: 200 }, true)).toBe(
      FOCUS.minZoom,
    );
  });

  it('gives a node without neighbours a moderate zoom, below the overview limit', () => {
    expect(focusZoom({ width: 8, height: 8 }, { width: 800, height: 600 }, false)).toBe(
      FOCUS.isolatedZoom,
    );
    expect(FOCUS.isolatedZoom).toBeLessThan(FIT_MAX_ZOOM);
    expect(FOCUS.minZoom).toBeLessThan(FOCUS.isolatedZoom);
    expect(FOCUS.isolatedZoom).toBeLessThan(FOCUS.maxZoom);
  });

  it('animates for a short, map-like moment', () => {
    expect(FOCUS.duration).toBeGreaterThanOrEqual(250);
    expect(FOCUS.duration).toBeLessThanOrEqual(500);
  });
});

describe('connections of the selected note', () => {
  it('colours incoming in soft blue, outgoing in sage and mutual in lavender, edges a little stronger', () => {
    expect(style('node.rel-in')).toMatchObject({ 'background-color': '#91b5dc' });
    expect(style('edge.rel-in')).toMatchObject({
      'line-color': '#91b5dc',
      'target-arrow-color': '#91b5dc',
      width: 1,
    });
    expect(style('node.rel-out')).toMatchObject({ 'background-color': '#91bdb0' });
    expect(style('edge.rel-out')).toMatchObject({ 'line-color': '#91bdb0' });
    expect(style('node.rel-both')).toMatchObject({ 'background-color': '#b5a5d6' });
    expect(style('edge.rel-both')).toMatchObject({
      'line-color': '#b5a5d6',
      'source-arrow-color': '#b5a5d6',
    });
  });

  it('classifies the edges and neighbours of the selected note by direction; a merged pair and a loop are mutual', () => {
    const elements = graphElements(['S', 'In', 'Out', 'Both', 'Far'].map(note), [
      edge('In', 'S'),
      edge('S', 'Out'),
      edge('S', 'Both'),
      edge('Both', 'S'),
      edge('S', 'S'),
      edge('In', 'Far'),
    ]);
    const byEnds = new Map(
      elements
        .filter(({ data }) => data.source !== undefined)
        .map(({ data }) => [`${data.source}>${data.target}`, data.id ?? '']),
    );
    const relations = selectionRelations(elements, 'S');

    expect(relations.get('In')).toBe('rel-in');
    expect(relations.get('Out')).toBe('rel-out');
    expect(relations.get('Both')).toBe('rel-both');
    expect(relations.get(byEnds.get('In>S') ?? '')).toBe('rel-in');
    expect(relations.get(byEnds.get('S>Out') ?? '')).toBe('rel-out');
    expect(relations.get(byEnds.get('S>Both') ?? '')).toBe('rel-both');
    expect(relations.get(byEnds.get('S>S') ?? '')).toBe('rel-both');
    expect(relations.has('S')).toBe(false);
    expect(relations.has('Far')).toBe(false);
    expect(relations.has(byEnds.get('In>Far') ?? '')).toBe(false);
  });

  it('does not change the elements it classifies', () => {
    const elements = graphElements(['A', 'B'].map(note), [edge('A', 'B')]);
    const before = JSON.stringify(elements);

    selectionRelations(elements, 'A');

    expect(JSON.stringify(elements)).toBe(before);
  });
});

describe('graph label font', () => {
  it('passes the font-family validation of the installed Cytoscape, so labels keep IBM Plex Sans', async () => {
    const { readFile } = await import('node:fs/promises');
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const source = await readFile(require.resolve('cytoscape'), 'utf8');
    const pattern = /fontFamily: \{\s*regex: '((?:[^'\\]|\\.)*)'/.exec(source)?.[1];

    expect(pattern).toBeDefined();
    const regex = new RegExp((pattern ?? '').replace(/\\\\/g, '\\'));
    expect(regex.test(GRAPH_FONT)).toBe(true);
    expect(regex.test("'IBM Plex Sans', sans-serif")).toBe(false);
    expect(GRAPH_FONT.startsWith('"IBM Plex Sans"')).toBe(true);
  });

  it('preloads exactly the faces the canvas draws with', () => {
    expect(GRAPH_FONT_FACES).toEqual(['400 12px "IBM Plex Sans"', '500 12px "IBM Plex Sans"']);
  });
});

describe('tag relation edges (EXT-06.6)', () => {
  it('are dashed, undirected (no arrowheads), muted amber and curved apart from wiki-link edges', () => {
    expect(style('edge.tag-relation')).toMatchObject({
      'line-style': 'dashed',
      'line-color': '#a8936c',
      'target-arrow-shape': 'none',
      'source-arrow-shape': 'none',
      'curve-style': 'unbundled-bezier',
    });
    const rules = (graphStyle(colors) as Array<{ selector: string }>).map((rule) => rule.selector);
    expect(rules.indexOf('edge.tag-relation')).toBeLessThan(rules.indexOf('edge.selected'));
  });

  it('become their own elements with the pair and the shared tags, apart from the wiki-link elements', () => {
    const elements = tagRelationElements([{ notes: ['A', 'B'], sharedTags: ['x', 'y'] }]);

    expect(elements).toEqual([
      {
        data: { id: 'tag:["A","B"]', source: 'A', target: 'B', sharedTags: ['x', 'y'] },
        classes: 'tag-relation',
      },
    ]);
    const links = graphElements(['A', 'B'].map(note), [edge('A', 'B')]);
    expect(new Set([...links, ...elements].map(({ data }) => data.id)).size).toBe(4);
    expect(selectionRelations(links, 'A').size).toBe(2);
  });
});
