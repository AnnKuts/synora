import { describe, expect, it } from 'vitest';
import {
  edgeSelectionOf,
  emptyGraph3DMemory,
  endpointId,
  focusDistance,
  graph3DData,
  hoverLabel,
  linkStrengths,
  nearbyNodes,
  pin,
  releaseFrozen,
  unpin,
  sceneLooks,
  splitAlpha,
  watchContextLoss,
  webglAvailable,
  withAlpha,
} from '../src/graph-3d.js';
import {
  filteredOutIds,
  GRAPH_TOKENS,
  type GraphColors,
  graphElements,
  selectionRelations,
  tagRelationElements,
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
const colors = Object.fromEntries(
  Object.entries(GRAPH_TOKENS).map(([name, [, fallback]]) => [name, fallback]),
) as unknown as GraphColors;

const notes = ['A', 'B', 'C', 'D'].map(note);
const edges = [edge('A', 'B'), edge('B', 'A'), edge('B', 'C'), edge('C', 'C')];
const elements = graphElements(notes, edges);
const tagElements = tagRelationElements([{ notes: ['A', 'D'], sharedTags: ['maths', 'proof'] }]);
const none = { selectedId: null, selectedEdge: null, matching: null };

describe('3D view data (x9.2)', () => {
  it('has the same notes, merged wiki links and tag relations as the 2D elements', () => {
    const { nodes, links } = graph3DData(elements, tagElements, new Map());

    expect(nodes.map(({ id, label }) => `${id}:${label}`)).toEqual([
      'A:title A',
      'B:title B',
      'C:title C',
      'D:title D',
    ]);
    const twoD = [...elements, ...tagElements].filter(
      (element) => element.data.source !== undefined,
    );
    expect(new Set(links.map((link) => link.element))).toEqual(
      new Set(twoD.map((element) => element.data.id)),
    );
    expect(links.map(({ source, target, kind }) => `${source}->${target} ${kind}`)).toEqual([
      'A->B mutual',
      'B->A mutual',
      'B->C link',
      'C->C link',
      'A->D tag',
    ]);
    expect(links.at(-1)?.sharedTags).toEqual(['maths', 'proof']);
  });

  it('draws a mutual pair as two opposite lines of one element, so each end gets an arrowhead', () => {
    const { links } = graph3DData(elements, tagElements, new Map());
    const pair = links.filter((link) => link.kind === 'mutual');

    expect(pair).toHaveLength(2);
    expect(pair[0]?.element).toBe(pair[1]?.element);
    expect(pair[0]?.id).not.toBe(pair[1]?.id);
  });

  it('pins every note at its remembered position when all are known, and only seeds them otherwise', () => {
    const all = new Map(['A', 'B', 'C', 'D'].map((id, i) => [id, { x: i, y: i * 2, z: -i }]));
    const pinned = graph3DData(elements, tagElements, all).nodes;
    const partial = graph3DData(
      elements,
      tagElements,
      new Map([['A', { x: 5, y: 6, z: 7 }]]),
    ).nodes;

    expect(pinned[1]).toMatchObject({ x: 1, y: 2, z: -1, fx: 1, fy: 2, fz: -1 });
    expect(partial[0]).toMatchObject({ x: 5, y: 6, z: 7 });
    expect(partial[0]?.fx).toBeUndefined();
    expect(partial[1]?.x).toBeUndefined();
    expect(emptyGraph3DMemory()).toEqual({ positions: new Map(), camera: null });
  });

  it('turns the tag layer off without changing the wiki-link data', () => {
    const on = graph3DData(elements, tagElements, new Map());
    const off = graph3DData(elements, [], new Map());

    expect(off.links).toEqual(on.links.filter((link) => link.kind !== 'tag'));
    expect(off.nodes).toEqual(on.nodes);
  });
});

describe('3D pins and dragging (x9d)', () => {
  const all = new Map(['A', 'B', 'C', 'D'].map((id, i) => [id, { x: i, y: i, z: i }]));

  it('pins only the pinned notes while the layout is still being found', () => {
    const nodes = graph3DData(
      elements,
      [],
      new Map([
        ['A', { x: 1, y: 2, z: 3 }],
        ['B', { x: 4, y: 5, z: 6 }],
      ]),
      new Set(['B', 'C']),
    ).nodes;

    expect(nodes[0]?.fx).toBeUndefined();
    expect(nodes[1]).toMatchObject({ fx: 4, fy: 5, fz: 6 });
    expect(nodes[1]?.frozen).toBeUndefined();
    expect(nodes[2]?.fx).toBeUndefined();
  });

  it('freezes a fully restored layout, keeping user pins apart from the frozen notes', () => {
    const nodes = graph3DData(elements, [], all, new Set(['C'])).nodes;

    expect(nodes.every((node) => node.fx !== undefined)).toBe(true);
    expect(nodes.filter((node) => node.frozen).map((node) => node.id)).toEqual(['A', 'B', 'D']);
  });

  it('a drag releases the frozen notes to the physics, but not the dragged note or user pins', () => {
    const nodes = graph3DData(elements, [], all, new Set(['C'])).nodes;

    expect(releaseFrozen(nodes, 'A')).toBe(2);
    expect(nodes.map((node) => node.fx !== undefined)).toEqual([true, false, true, false]);
    expect(releaseFrozen(nodes, null)).toBe(1);
  });

  it('pins a note where it was dropped and unpins it again', () => {
    const node = { id: 'X', label: 'X', x: 7, y: 8, z: 9, frozen: true };

    pin(node);
    expect(node).toEqual({ id: 'X', label: 'X', x: 7, y: 8, z: 9, fx: 7, fy: 8, fz: 9 });
    unpin(node);
    expect(node).toEqual({ id: 'X', label: 'X', x: 7, y: 8, z: 9 });
  });

  it('does not pin a note that has no position yet', () => {
    const node = { id: 'Y', label: 'Y' };

    pin(node);
    expect(node).toEqual({ id: 'Y', label: 'Y' });
  });
});

describe('3D selection (x9.4, x9.5)', () => {
  it('reports clicked lines in the same shape as the 2D canvas, also after the renderer replaced ids by nodes', () => {
    const { links } = graph3DData(elements, tagElements, new Map());
    const [forward, reverse, plain, , tag] = links;
    const asNodes = { ...plain!, source: { id: 'B' } as never, target: { id: 'C' } as never };

    expect(edgeSelectionOf(forward!)).toEqual({ source: 'A', target: 'B', mutual: true });
    expect(edgeSelectionOf(reverse!)).toEqual({ source: 'A', target: 'B', mutual: true });
    expect(edgeSelectionOf(asNodes)).toEqual({ source: 'B', target: 'C', mutual: false });
    expect(edgeSelectionOf(tag!)).toEqual({
      source: 'A',
      target: 'D',
      mutual: false,
      sharedTags: ['maths', 'proof'],
    });
    expect(endpointId({ id: 'X' })).toBe('X');
    expect(endpointId('Y')).toBe('Y');
  });

  it('uses the default colours without a selection: tag relations amber, wiki links grey', () => {
    const looks = sceneLooks(elements, tagElements, none, colors);
    const { links } = graph3DData(elements, tagElements, new Map());

    expect([...looks.nodes.values()].every((look) => look.color === colors.node)).toBe(true);
    expect(looks.edges.get(links.at(-1)!.element)).toBe(colors.tagRelation);
    expect(looks.edges.get(links[2]!.element)).toBe(colors.edge);
    expect([...looks.nodes.values()].some((look) => look.labelled)).toBe(false);
  });

  it('colours the selected note and its neighbours like the 2D relation classes and labels them', () => {
    const looks = sceneLooks(elements, tagElements, { ...none, selectedId: 'B' }, colors);
    const relations = selectionRelations(elements, 'B');
    const expected = {
      'rel-in': colors.incoming,
      'rel-out': colors.outgoing,
      'rel-both': colors.mutual,
    };

    expect(looks.nodes.get('B')).toEqual({
      color: colors.selected,
      selected: true,
      labelled: true,
    });
    for (const [id, relation] of relations) {
      const look = looks.nodes.get(id)?.color ?? looks.edges.get(id);
      expect(look).toBe(expected[relation]);
    }
    expect(looks.nodes.get('A')?.color).toBe(colors.mutual);
    expect(looks.nodes.get('C')?.color).toBe(colors.outgoing);
    expect(looks.nodes.get('D')).toEqual({ color: colors.muted, selected: false, labelled: false });
    const fromC = sceneLooks(elements, tagElements, { ...none, selectedId: 'C' }, colors);
    expect(fromC.nodes.get('B')?.color).toBe(colors.incoming);
    expect(fromC.edges.get(elements.find((e) => e.data.source === 'C')!.data.id!)).toBe(
      colors.mutual,
    );
    expect(looks.edges.get(tagElements[0]!.data.id!)).toBe(withAlpha(colors.tagRelation, 0.6));
  });

  it('highlights a selected tag relation and its endpoints and fades the rest', () => {
    const looks = sceneLooks(
      elements,
      tagElements,
      { ...none, selectedEdge: { source: 'D', target: 'A', mutual: false, sharedTags: ['maths'] } },
      colors,
    );

    expect(looks.edges.get(tagElements[0]!.data.id!)).toBe(colors.selected);
    expect(looks.nodes.get('A')).toEqual({ color: colors.mutual, selected: false, labelled: true });
    expect(looks.nodes.get('D')?.color).toBe(colors.mutual);
    expect(looks.nodes.get('B')?.color).toBe(colors.muted);
    expect([...looks.edges.entries()].filter(([, c]) => c === colors.selected)).toHaveLength(1);
  });

  it('a selected wiki link never selects the tag relation of the same pair', () => {
    const looks = sceneLooks(
      elements,
      tagElements,
      { ...none, selectedEdge: { source: 'B', target: 'C', mutual: false } },
      colors,
    );

    expect(looks.edges.get(tagElements[0]!.data.id!)).toBe(withAlpha(colors.tagRelation, 0.6));
    expect([...looks.edges.values()].filter((c) => c === colors.selected)).toHaveLength(1);
  });
});

describe('3D tag filter (x9.6)', () => {
  it('fades the same notes and lines as the 2D filter, tag relations included', () => {
    const matching = new Set(['A', 'B']);
    const looks = sceneLooks(elements, tagElements, { ...none, matching }, colors);
    const faded = new Set(filteredOutIds([...elements, ...tagElements], matching));

    for (const [id, look] of looks.nodes) {
      expect(look.color).toBe(faded.has(id) ? withAlpha(colors.node, 0.3) : colors.node);
    }
    expect(looks.edges.get(tagElements[0]!.data.id!)).toBe(withAlpha(colors.tagRelation, 0.3));
    expect(faded.has('C')).toBe(true);
  });

  it('keeps a filtered-out neighbour of the selection fully visible, as the 2D cascade does', () => {
    const looks = sceneLooks(
      elements,
      tagElements,
      { ...none, selectedId: 'B', matching: new Set(['B']) },
      colors,
    );

    expect(looks.nodes.get('C')?.color).toBe(colors.outgoing);
    expect(looks.nodes.get('D')?.color).toBe(withAlpha(colors.muted, 0.3));
  });
});

describe('3D helpers', () => {
  it('keeps tag relations out of the link force, like the 2D layout', () => {
    const { links } = graph3DData(elements, tagElements, new Map());
    const strength = linkStrengths(links);

    expect(strength(links.at(-1)!)).toBe(0);
    expect(strength(links[2]!)).toBeCloseTo(1 / 3);
    expect(strength(links[0]!)).toBeCloseTo(1 / 2);
  });

  it('converts colours with alpha both ways and leaves other notations alone', () => {
    expect(withAlpha('#a8936c', 0.6)).toBe('rgba(168, 147, 108, 0.6)');
    expect(withAlpha('#abc', 0.3)).toBe('rgba(170, 187, 204, 0.3)');
    expect(withAlpha('#a8936c', 1)).toBe('#a8936c');
    expect(withAlpha('red', 0.5)).toBe('red');
    expect(splitAlpha('rgba(168, 147, 108, 0.6)')).toEqual({
      color: 'rgb(168, 147, 108)',
      alpha: 0.6,
    });
    expect(splitAlpha('#a8936c')).toEqual({ color: '#a8936c', alpha: 1 });
  });

  it('escapes note titles for the HTML hover label', () => {
    expect(hoverLabel(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });

  it('frames a larger neighbourhood from farther away, and a lone note from a fixed distance', () => {
    const near = focusDistance(20, 50, 1.5);
    const far = focusDistance(200, 50, 1.5);

    expect(far).toBeGreaterThan(near);
    expect(focusDistance(200, 50, 0.5)).toBeGreaterThan(far);
    expect(focusDistance(0, 50, 1)).toBe(90);
    expect(focusDistance(1, 50, 1)).toBe(60);
  });

  it('labels at most the given number of notes near the camera, nearest first', () => {
    const nodes = [
      { id: 'far', x: 500, y: 0, z: 0 },
      { id: 'b', x: 10, y: 0, z: 0 },
      { id: 'a', x: 0, y: 5, z: 0 },
      { id: 'unplaced' },
      { id: 'c', x: 0, y: 0, z: 20 },
    ];

    expect(nearbyNodes(nodes, { x: 0, y: 0, z: 0 }, 90, 2)).toEqual(['a', 'b']);
    expect(nearbyNodes(nodes, { x: 0, y: 0, z: 0 }, 90, 24)).toEqual(['a', 'b', 'c']);
  });

  describe('WebGL 2 probe (D-120)', () => {
    const probe = (
      contexts: Record<string, unknown>,
      options: { lost?: boolean; release?: 'missing' | 'throws' } = {},
    ) => {
      const requested: string[] = [];
      const released: string[] = [];
      const canvas = { width: 300, height: 150, requested };
      const context = {
        isContextLost: () => options.lost === true,
        getExtension: (name: string) => {
          if (options.release === 'missing') {
            return null;
          }
          return {
            loseContext: () => {
              if (options.release === 'throws') {
                throw new Error('lose failed');
              }
              released.push(name);
            },
          };
        },
      };
      const available = webglAvailable(() => ({
        get width() {
          return canvas.width;
        },
        set width(value: number) {
          canvas.width = value;
        },
        get height() {
          return canvas.height;
        },
        set height(value: number) {
          canvas.height = value;
        },
        getContext: (kind: string) => {
          requested.push(kind);
          return kind in contexts ? context : null;
        },
      }));
      return { available, requested, released, size: [canvas.width, canvas.height] };
    };

    it('offers 3D with WebGL 2 and releases the probe context on a 1×1 canvas', () => {
      expect(probe({ webgl2: true })).toEqual({
        available: true,
        requested: ['webgl2'],
        released: ['WEBGL_lose_context'],
        size: [1, 1],
      });
    });

    it('does not offer 3D with WebGL 1 only or without any context', () => {
      expect(probe({ webgl: true })).toEqual({
        available: false,
        requested: ['webgl2'],
        released: [],
        size: [1, 1],
      });
      expect(probe({}).available).toBe(false);
    });

    it('treats a context that is already lost as unavailable and still releases it', () => {
      expect(probe({ webgl2: true }, { lost: true })).toMatchObject({
        available: false,
        released: ['WEBGL_lose_context'],
      });
    });

    it('keeps a working context available when releasing it is impossible', () => {
      expect(probe({ webgl2: true }, { release: 'missing' })).toMatchObject({
        available: true,
        released: [],
      });
      expect(probe({ webgl2: true }, { release: 'throws' })).toMatchObject({
        available: true,
        released: [],
      });
    });

    it('treats a throwing canvas, context or loss check as unavailable', () => {
      expect(
        webglAvailable(() => {
          throw new Error('no canvas');
        }),
      ).toBe(false);
      expect(
        webglAvailable(() => ({
          width: 0,
          height: 0,
          getContext: () => {
            throw new Error('context creation failed');
          },
        })),
      ).toBe(false);
      const released: boolean[] = [];
      expect(
        webglAvailable(() => ({
          width: 0,
          height: 0,
          getContext: () => ({
            isContextLost: () => {
              throw new Error('broken');
            },
            getExtension: () => ({ loseContext: () => released.push(true) }),
          }),
        })),
      ).toBe(false);
      expect(released).toEqual([true]);
    });
  });

  it('reports one context loss once and stops listening after it or on dispose', () => {
    const canvas = new EventTarget();
    let losses = 0;
    watchContextLoss(canvas, () => {
      losses += 1;
    });
    canvas.dispatchEvent(new Event('webglcontextlost'));
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(losses).toBe(1);

    const other = new EventTarget();
    let late = 0;
    const dispose = watchContextLoss(other, () => {
      late += 1;
    });
    other.dispatchEvent(new Event('webglcontextrestored'));
    dispose();
    other.dispatchEvent(new Event('webglcontextlost'));
    expect(late).toBe(0);
  });
});
