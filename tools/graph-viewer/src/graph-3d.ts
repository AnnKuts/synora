import type cytoscape from 'cytoscape';
import type { EdgeSelection } from './components/InfoPanel.js';
import { filteredOutIds, type GraphColors, selectionRelations } from './graph-style.js';

export type View = '2d' | '3d';

export interface Node3D {
  id: string;
  label: string;
  x?: number;
  y?: number;
  z?: number;
  fx?: number;
  fy?: number;
  fz?: number;
  frozen?: boolean;
}

export type LinkKind = 'link' | 'mutual' | 'tag';

export interface Link3D {
  id: string;
  element: string;
  source: string;
  target: string;
  kind: LinkKind;
  sharedTags?: string[];
}

export interface Graph3DData {
  nodes: Node3D[];
  links: Link3D[];
}

export interface Position3D {
  x: number;
  y: number;
  z: number;
}

export interface Graph3DMemory {
  positions: Map<string, Position3D>;
  camera: { position: Position3D; target: Position3D } | null;
}

export function emptyGraph3DMemory(): Graph3DMemory {
  return { positions: new Map(), camera: null };
}

export function pin(node: Node3D): void {
  if (node.x !== undefined && node.y !== undefined && node.z !== undefined) {
    Object.assign(node, { fx: node.x, fy: node.y, fz: node.z });
  }
  delete node.frozen;
}

export function unpin(node: Node3D): void {
  delete node.fx;
  delete node.fy;
  delete node.fz;
  delete node.frozen;
}

export function releaseFrozen(nodes: readonly Node3D[], except: string | null): number {
  let released = 0;
  for (const node of nodes) {
    if (node.frozen === true && node.id !== except) {
      unpin(node);
      released += 1;
    }
  }
  return released;
}

export function graph3DData(
  elements: readonly cytoscape.ElementDefinition[],
  tagElements: readonly cytoscape.ElementDefinition[],
  positions: ReadonlyMap<string, Position3D>,
  pinned: ReadonlySet<string> = new Set(),
): Graph3DData {
  const noteElements = elements.filter(({ data }) => data.source === undefined);
  const restored =
    noteElements.length > 0 && noteElements.every(({ data }) => positions.has(data.id ?? ''));
  const nodes = noteElements.map(({ data }): Node3D => {
    const id = data.id ?? '';
    const known = positions.get(id);
    const node: Node3D = { id, label: String(data['label'] ?? id) };
    if (known !== undefined) {
      Object.assign(node, known);
      if (pinned.has(id)) {
        pin(node);
      } else if (restored) {
        pin(node);
        node.frozen = true;
      }
    }
    return node;
  });
  const links: Link3D[] = [];
  for (const { data, classes } of elements) {
    if (data.source === undefined || data.target === undefined) {
      continue;
    }
    const element = data.id ?? '';
    const mutual = classes === 'mutual';
    links.push({
      id: element,
      element,
      source: data.source,
      target: data.target,
      kind: mutual ? 'mutual' : 'link',
    });
    if (mutual) {
      links.push({
        id: `${element}:reverse`,
        element,
        source: data.target,
        target: data.source,
        kind: 'mutual',
      });
    }
  }
  for (const { data } of tagElements) {
    const element = data.id ?? '';
    links.push({
      id: element,
      element,
      source: String(data.source),
      target: String(data.target),
      kind: 'tag',
      sharedTags: [...((data['sharedTags'] as string[] | undefined) ?? [])],
    });
  }
  return { nodes, links };
}

export function edgeSelectionOf(link: Link3D): EdgeSelection {
  const [from, to] = [endpointId(link.source), endpointId(link.target)];
  const [source, target] = link.id === link.element ? [from, to] : [to, from];
  return {
    source,
    target,
    mutual: link.kind === 'mutual',
    ...(link.kind === 'tag' ? { sharedTags: [...(link.sharedTags ?? [])] } : {}),
  };
}

export interface NodeLook {
  color: string;
  selected: boolean;
  labelled: boolean;
}

export interface SceneLooks {
  nodes: Map<string, NodeLook>;
  edges: Map<string, string>;
}

export interface SceneState {
  selectedId: string | null;
  selectedEdge: EdgeSelection | null;
  matching: ReadonlySet<string> | null;
}

export function withAlpha(color: string, alpha: number): string {
  if (alpha >= 1) {
    return color;
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  const parts = short?.slice(1).map((part) => part + part) ?? long?.slice(1);
  if (parts === undefined) {
    return color;
  }
  const [r, g, b] = parts.map((part) => Number.parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function splitAlpha(color: string): { color: string; alpha: number } {
  const match = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(color);
  if (match === null) {
    return { color, alpha: 1 };
  }
  const [, r, g, b, a] = match;
  return { color: `rgb(${r}, ${g}, ${b})`, alpha: Number(a) };
}

export function endpointId(end: unknown): string {
  return typeof end === 'object' && end !== null
    ? String((end as { id: unknown }).id)
    : String(end);
}

const FADED_EDGE_OPACITY = 0.6;
const FILTERED_OUT_OPACITY = 0.3;

export function sceneLooks(
  elements: readonly cytoscape.ElementDefinition[],
  tagElements: readonly cytoscape.ElementDefinition[],
  { selectedId, selectedEdge, matching }: SceneState,
  colors: GraphColors,
): SceneLooks {
  const all = [...elements, ...tagElements];
  const faded = new Set<string>();
  const endpoints = new Set<string>();
  const selected = new Set<string>();
  let relations = new Map<string, 'rel-in' | 'rel-out' | 'rel-both'>();
  if (selectedEdge !== null) {
    const { source, target, mutual, sharedTags } = selectedEdge;
    const tagged = sharedTags !== undefined;
    for (const { data } of tagged ? tagElements : elements) {
      if (data.source === undefined) {
        continue;
      }
      const [from, to] = [data.source, data.target];
      if (
        (from === source && to === target) ||
        ((mutual || tagged) && from === target && to === source)
      ) {
        selected.add(data.id ?? '');
        endpoints.add(from).add(String(to));
      }
    }
    for (const { data } of all) {
      const id = data.id ?? '';
      if (!selected.has(id) && !endpoints.has(id)) {
        faded.add(id);
      }
    }
  } else if (selectedId !== null) {
    relations = selectionRelations(elements, selectedId);
    selected.add(selectedId);
    for (const { data } of all) {
      const id = data.id ?? '';
      if (id !== selectedId && !relations.has(id)) {
        faded.add(id);
      }
    }
  }
  const filteredOut = new Set(matching === null ? [] : filteredOutIds(all, matching));
  const relationColour = {
    'rel-in': colors.incoming,
    'rel-out': colors.outgoing,
    'rel-both': colors.mutual,
  } as const;

  const nodes = new Map<string, NodeLook>();
  const edges = new Map<string, string>();
  for (const { data, classes } of all) {
    const id = data.id ?? '';
    const isNode = data.source === undefined;
    const tag = classes === 'tag-relation';
    let color = isNode ? colors.node : tag ? colors.tagRelation : colors.edge;
    let opacity = 1;
    if (faded.has(id)) {
      if (isNode) {
        color = colors.muted;
      } else {
        opacity = FADED_EDGE_OPACITY;
      }
    }
    if (filteredOut.has(id)) {
      opacity = FILTERED_OUT_OPACITY;
    }
    const relation = relations.get(id);
    if (relation !== undefined) {
      color = relationColour[relation];
      opacity = 1;
    }
    if (isNode && endpoints.has(id)) {
      color = colors.mutual;
      opacity = 1;
    }
    if (selected.has(id)) {
      color = colors.selected;
      opacity = 1;
    }
    if (isNode) {
      nodes.set(id, {
        color: withAlpha(color, opacity),
        selected: selected.has(id),
        labelled: selected.has(id) || relation !== undefined || endpoints.has(id),
      });
    } else {
      edges.set(id, withAlpha(color, opacity));
    }
  }
  return { nodes, edges };
}

export function linkStrengths(links: readonly Link3D[]): (link: Link3D) => number {
  const degree = new Map<string, number>();
  for (const { source, target, kind } of links) {
    if (kind !== 'tag') {
      degree.set(source, (degree.get(source) ?? 0) + 1);
      degree.set(target, (degree.get(target) ?? 0) + 1);
    }
  }
  return (link) =>
    link.kind === 'tag'
      ? 0
      : 1 /
        Math.max(
          1,
          Math.min(
            degree.get(endpointId(link.source)) ?? 1,
            degree.get(endpointId(link.target)) ?? 1,
          ),
        );
}

export function hoverLabel(title: string): string {
  return title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface OrbitSettings {
  rotateSpeed: number;
  enableDamping: boolean;
  dampingFactor: number;
  minPolarAngle: number;
  maxPolarAngle: number;
}

const POLE_MARGIN = 0.08;

export const ORBIT_SETTINGS: Readonly<OrbitSettings> = {
  rotateSpeed: 0.45,
  enableDamping: true,
  dampingFactor: 0.2,
  minPolarAngle: POLE_MARGIN,
  maxPolarAngle: Math.PI - POLE_MARGIN,
};

export function configureOrbit(controls: Partial<OrbitSettings>): void {
  Object.assign(controls, ORBIT_SETTINGS);
}

export function focusDistance(radius: number, fov: number, aspect: number): number {
  const minimum = 60;
  if (radius <= 0) {
    return minimum * 1.5;
  }
  const half = (fov * Math.PI) / 360;
  const narrowest = Math.min(half, Math.atan(Math.tan(half) * aspect));
  return Math.max(minimum, (radius * 1.25) / Math.sin(narrowest));
}

export function nearbyNodes(
  nodes: readonly { id: string; x?: number; y?: number; z?: number }[],
  camera: Position3D,
  range: number,
  limit: number,
): string[] {
  return nodes
    .flatMap(({ id, x, y, z }) => {
      if (x === undefined || y === undefined || z === undefined) {
        return [];
      }
      const distance = Math.hypot(x - camera.x, y - camera.y, z - camera.z);
      return distance <= range ? [{ id, distance }] : [];
    })
    .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map(({ id }) => id);
}

interface ProbeCanvas {
  width: number;
  height: number;
  getContext(kind: 'webgl2'): unknown;
}

interface ProbeContext {
  isContextLost?: () => boolean;
  getExtension?: (name: 'WEBGL_lose_context') => { loseContext(): void } | null;
}

function release(context: ProbeContext): void {
  try {
    context.getExtension?.('WEBGL_lose_context')?.loseContext();
  } catch {
    return;
  }
}

export function webglAvailable(
  createCanvas: () => ProbeCanvas = () => document.createElement('canvas'),
): boolean {
  let context: ProbeContext | null;
  try {
    const canvas = createCanvas();
    canvas.width = 1;
    canvas.height = 1;
    context = (canvas.getContext('webgl2') ?? null) as ProbeContext | null;
  } catch {
    return false;
  }
  if (context === null) {
    return false;
  }
  let lost: boolean;
  try {
    lost = context.isContextLost?.() === true;
  } catch {
    lost = true;
  }
  release(context);
  return !lost;
}

export function watchContextLoss(target: EventTarget, onLost: () => void): () => void {
  const lost = () => {
    target.removeEventListener('webglcontextlost', lost);
    onLost();
  };
  target.addEventListener('webglcontextlost', lost);
  return () => target.removeEventListener('webglcontextlost', lost);
}
