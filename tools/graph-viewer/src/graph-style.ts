import type cytoscape from 'cytoscape';
import type { SnapshotEdge, SnapshotNote } from './snapshot.js';

export interface GraphColors {
  node: string;
  label: string;
  edge: string;
  muted: string;
  mutedLabel: string;
  selected: string;
  incoming: string;
  outgoing: string;
  mutual: string;
  tagRelation: string;
  text: string;
}

/** CSS custom properties of styles.css that the canvas reads; the values are used when no stylesheet is loaded. */
export const GRAPH_TOKENS: Record<keyof GraphColors, [string, string]> = {
  node: ['--accent-2', '#9b9bcb'],
  label: ['--muted', '#9690a3'],
  edge: ['--graph-edge', '#666175'],
  muted: ['--graph-muted', '#666175'],
  mutedLabel: ['--graph-label', '#827c8e'],
  selected: ['--rose', '#d5a1b8'],
  incoming: ['--incoming', '#91b5dc'],
  outgoing: ['--outgoing', '#91bdb0'],
  mutual: ['--accent', '#b5a5d6'],
  tagRelation: ['--tag-relation', '#a8936c'],
  text: ['--text', '#e0dce9'],
};

export function readColors(element: Element): GraphColors {
  const style = getComputedStyle(element);
  const entries = Object.entries(GRAPH_TOKENS).map(([name, [property, fallback]]) => [
    name,
    style.getPropertyValue(property).trim() || fallback,
  ]);
  return Object.fromEntries(entries) as unknown as GraphColors;
}

/** Cytoscape elements for drawn tag relations: undirected, so source and target are only the pair's order. */
export function tagRelationElements(
  relations: readonly { notes: readonly [string, string]; sharedTags: readonly string[] }[],
): cytoscape.ElementDefinition[] {
  return relations.map(({ notes: [a, b], sharedTags }) => ({
    data: {
      id: `tag:${JSON.stringify([a, b])}`,
      source: a,
      target: b,
      sharedTags: [...sharedTags],
    },
    classes: 'tag-relation',
  }));
}

/** How an element relates to the selected note: it links to it, it is linked from it, or both. */
export type Relation = 'rel-in' | 'rel-out' | 'rel-both';

export const RELATIONS: readonly Relation[] = ['rel-in', 'rel-out', 'rel-both'];

/**
 * Relation classes for the edges touching the selected note and for its neighbours. A merged pair of opposite
 * edges (class `mutual`) and a self-loop are `rel-both`; nothing else is classified.
 */
export function selectionRelations(
  elements: readonly cytoscape.ElementDefinition[],
  selectedId: string,
): Map<string, Relation> {
  const relations = new Map<string, Relation>();
  for (const { data, classes } of elements) {
    const { id, source, target } = data;
    if (source === undefined || target === undefined || id === undefined) {
      continue;
    }
    if (source !== selectedId && target !== selectedId) {
      continue;
    }
    const relation: Relation =
      classes === 'mutual' || source === target
        ? 'rel-both'
        : target === selectedId
          ? 'rel-in'
          : 'rel-out';
    relations.set(id, relation);
    const other = source === selectedId ? target : source;
    if (other !== selectedId) {
      const known = relations.get(other);
      relations.set(other, known === undefined || known === relation ? relation : 'rel-both');
    }
  }
  return relations;
}

/**
 * The canvas draws labels itself, so it is given the interface font family by name. Cytoscape validates
 * `font-family` with `^([\w- "]+(?:\s*,\s*[\w- "]+)*)$`: double quotes are accepted, single quotes are not
 * (an invalid value is dropped with a warning and the default font is used).
 */
export const GRAPH_FONT = '"IBM Plex Sans", -apple-system, "Segoe UI", Roboto, sans-serif';

/** Faces the canvas uses (labels 400, the selected label 500), loaded before the first render. */
export const GRAPH_FONT_FACES = ['400 12px "IBM Plex Sans"', '500 12px "IBM Plex Sans"'] as const;

export const GRAPH_PADDING = 16;
/** Fitting a small graph may zoom in up to this factor; nodes and labels stay in proportion. */
export const FIT_MAX_ZOOM = 2.2;

export const LAYOUT_OPTIONS = {
  name: 'cose',
  animate: false,
  fit: false,
  padding: GRAPH_PADDING,
  nodeDimensionsIncludeLabels: true,
  nodeRepulsion: () => 9000,
  idealEdgeLength: () => 70,
  nodeOverlap: 12,
  componentSpacing: 40,
  gravity: 0.6,
} as const;

/** One element per note; a pair of opposite edges becomes one edge with an arrow at both ends. */
export function graphElements(
  notes: readonly SnapshotNote[],
  edges: readonly SnapshotEdge[],
): cytoscape.ElementDefinition[] {
  const key = (source: string, target: string) => JSON.stringify([source, target]);
  const all = new Set(edges.map((edge) => key(edge.source, edge.target)));
  const drawn = new Set<string>();
  const elements: cytoscape.ElementDefinition[] = notes.map((note) => ({
    data: { id: note.id, label: note.title },
  }));
  for (const { source, target } of edges) {
    const mutual = source !== target && all.has(key(target, source));
    if (mutual && drawn.has(key(target, source))) {
      continue;
    }
    drawn.add(key(source, target));
    elements.push({
      data: { id: `edge-${drawn.size}`, source, target },
      classes: mutual ? 'mutual' : '',
    });
  }
  return elements;
}

export function graphStyle(colors: GraphColors): cytoscape.StylesheetJson {
  return [
    {
      selector: 'node',
      style: {
        'background-color': colors.node,
        width: 7,
        height: 7,
        label: 'data(label)',
        color: colors.label,
        'font-family': GRAPH_FONT,
        'font-size': 7.5,
        'min-zoomed-font-size': 4,
        'text-valign': 'bottom',
        'text-margin-y': 4,
        'text-wrap': 'ellipsis',
        'text-max-width': '110px',
      },
    },
    {
      selector: 'edge',
      style: {
        width: 0.7,
        'line-color': colors.edge,
        'target-arrow-color': colors.edge,
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.5,
        'curve-style': 'straight',
      },
    },
    {
      selector: 'edge.mutual',
      style: { 'source-arrow-shape': 'triangle', 'source-arrow-color': colors.edge },
    },
    {
      selector: 'edge:loop',
      style: { 'curve-style': 'bezier', 'control-point-step-size': 22, 'loop-sweep': '-50deg' },
    },
    {
      selector: 'edge.tag-relation',
      style: {
        width: 0.8,
        'line-color': colors.tagRelation,
        'line-style': 'dashed',
        'line-dash-pattern': [4, 3],
        'target-arrow-shape': 'none',
        'source-arrow-shape': 'none',
        'curve-style': 'unbundled-bezier',
        'control-point-distances': [14],
        'control-point-weights': [0.5],
      },
    },
    {
      selector: 'node.faded',
      style: { 'background-color': colors.muted, color: colors.mutedLabel },
    },
    { selector: 'edge.faded', style: { opacity: 0.6 } },
    { selector: '.filtered-out', style: { opacity: 0.3 } },
    ...(
      [
        ['rel-in', colors.incoming],
        ['rel-out', colors.outgoing],
        ['rel-both', colors.mutual],
      ] as const
    ).flatMap(([relation, colour]) => [
      {
        selector: `node.${relation}`,
        style: { 'background-color': colour, color: colors.text, opacity: 1 },
      },
      {
        selector: `edge.${relation}`,
        style: {
          opacity: 1,
          width: 1,
          'line-color': colour,
          'target-arrow-color': colour,
          'source-arrow-color': colour,
          'arrow-scale': 0.6,
        },
      },
    ]),
    {
      selector: 'node.endpoint',
      style: { 'background-color': colors.mutual, color: colors.text, opacity: 1 },
    },
    {
      selector: 'edge.selected',
      style: {
        opacity: 1,
        width: 1.2,
        'line-color': colors.selected,
        'target-arrow-color': colors.selected,
        'source-arrow-color': colors.selected,
        'arrow-scale': 0.65,
      },
    },
    {
      selector: 'node.selected',
      style: {
        'background-color': colors.selected,
        width: 9,
        height: 9,
        color: colors.text,
        'font-weight': 500,
        opacity: 1,
      },
    },
  ];
}

/** Elements a tag filter fades: notes outside the matching set and every edge that touches one of them. */
export function filteredOutIds(
  elements: readonly cytoscape.ElementDefinition[],
  matching: ReadonlySet<string>,
): string[] {
  return elements
    .filter(({ data }) =>
      data.source === undefined
        ? !matching.has(data.id ?? '')
        : !matching.has(data.source) || !matching.has(data.target),
    )
    .map(({ data }) => data.id ?? '');
}

export const FOCUS = {
  padding: 20,
  minZoom: 1.2,
  maxZoom: 3,
  isolatedZoom: 1.8,
  duration: 380,
} as const;

interface Size {
  width: number;
  height: number;
}

/** Size of the box centred on the node that still contains its whole neighbourhood (labels included). */
export function focusExtent(
  centre: { x: number; y: number },
  box: { x1: number; x2: number; y1: number; y2: number },
): Size {
  return {
    width: 2 * Math.max(centre.x - box.x1, box.x2 - centre.x),
    height: 2 * Math.max(centre.y - box.y1, box.y2 - centre.y),
  };
}

/**
 * Zoom for focusing a node: its neighbourhood fills the panel up to a margin, within limits; a node without
 * neighbours gets a moderate fixed zoom instead of filling the panel.
 */
export function focusZoom(extent: Size, viewport: Size, hasNeighbours: boolean): number {
  if (!hasNeighbours) {
    return FOCUS.isolatedZoom;
  }
  const zoom = Math.min(
    (viewport.width - 2 * FOCUS.padding) / Math.max(extent.width, 1),
    (viewport.height - 2 * FOCUS.padding) / Math.max(extent.height, 1),
  );
  return Math.min(FOCUS.maxZoom, Math.max(FOCUS.minZoom, zoom));
}

export function fitZoom(zoom: number): number {
  return Math.min(zoom, FIT_MAX_ZOOM);
}
