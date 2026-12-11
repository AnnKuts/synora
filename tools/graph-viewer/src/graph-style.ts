import type cytoscape from 'cytoscape';
import type { SnapshotEdge, SnapshotNote } from './snapshot.js';

export interface GraphColors {
  node: string;
  label: string;
  edge: string;
  accent: string;
  selected: string;
  text: string;
}

/** CSS custom properties of styles.css that the canvas reads; the values are used when no stylesheet is loaded. */
export const GRAPH_TOKENS: Record<keyof GraphColors, [string, string]> = {
  node: ['--graph-node', '#6f7682'],
  label: ['--muted', '#8a909b'],
  edge: ['--graph-edge', '#4b5361'],
  accent: ['--accent', '#7aa2d6'],
  selected: ['--warning', '#e4b363'],
  text: ['--text', '#d5d9e0'],
};

export const GRAPH_PADDING = 20;
/** Fitting a small graph may zoom in up to this factor; nodes and labels stay in proportion. */
export const FIT_MAX_ZOOM = 2;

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
        'font-size': 7,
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
        'arrow-scale': 0.55,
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
    { selector: '.faded', style: { opacity: 0.25 } },
    { selector: '.filtered-out', style: { opacity: 0.15 } },
    {
      selector: 'node.neighbour',
      style: { 'background-color': colors.accent, color: colors.text, opacity: 1 },
    },
    {
      selector: 'edge.neighbour',
      style: {
        opacity: 1,
        width: 1,
        'line-color': colors.accent,
        'target-arrow-color': colors.accent,
        'source-arrow-color': colors.accent,
      },
    },
    {
      selector: 'edge.selected',
      style: {
        opacity: 1,
        width: 1.4,
        'line-color': colors.selected,
        'target-arrow-color': colors.selected,
        'source-arrow-color': colors.selected,
      },
    },
    {
      selector: 'node.selected',
      style: {
        'background-color': colors.selected,
        width: 10,
        height: 10,
        'font-weight': 600,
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
  padding: 24,
  minZoom: 0.8,
  maxZoom: 2.6,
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
