import type { TagSort } from './tags.js';

export type GraphMode = 'notes' | 'split' | 'graph';
export type SidebarTab = 'files' | 'tags';

export interface Layout {
  explorerOpen: boolean;
  explorerWidth: number;
  infoOpen: boolean;
  detailsHeight: number;
  graphMode: GraphMode;
  graphWidth: number;
  sidebarTab: SidebarTab;
  tagSort: TagSort;
}

export interface Range {
  min: number;
  max: number;
}

export const EXPLORER_WIDTH: Range = { min: 180, max: 480 };
export const DETAILS_HEIGHT: Range = { min: 120, max: 640 };
export const GRAPH_WIDTH: Range = { min: 260, max: 1200 };
export const WORKSPACE_MIN_WIDTH = 360;
export const SIDEBAR_RAIL_WIDTH = 34;
export const LAYOUT_KEY = 'synora.layout.v4';

export const DEFAULT_LAYOUT: Layout = {
  explorerOpen: true,
  explorerWidth: 240,
  infoOpen: false,
  detailsHeight: 260,
  graphMode: 'split',
  graphWidth: 440,
  sidebarTab: 'files',
  tagSort: 'name',
};

const GRAPH_MODES: readonly GraphMode[] = ['notes', 'split', 'graph'];

function clamp(value: number, { min, max }: Range): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clickOpensNote(mode: GraphMode): boolean {
  return mode !== 'graph';
}

export function withExplorerWidth(layout: Layout, width: number): Layout {
  return { ...layout, explorerWidth: clamp(width, EXPLORER_WIDTH) };
}

export function withDetailsHeight(layout: Layout, height: number): Layout {
  return { ...layout, detailsHeight: clamp(height, DETAILS_HEIGHT) };
}

export function sideColumnShown(layout: Layout): boolean {
  return layout.graphMode === 'split' || (layout.graphMode === 'notes' && layout.infoOpen);
}

export function withGraphWidth(layout: Layout, width: number): Layout {
  return { ...layout, graphWidth: clamp(width, GRAPH_WIDTH) };
}

export function fittedWidths(
  layout: Layout,
  windowWidth: number,
): { explorer: number; side: number } {
  const panels: Array<[number, Range]> = [
    [sideColumnShown(layout) ? layout.graphWidth : 0, GRAPH_WIDTH],
    [layout.explorerOpen ? layout.explorerWidth : 0, EXPLORER_WIDTH],
  ];
  const centre = layout.graphMode === 'graph' ? GRAPH_WIDTH.min : WORKSPACE_MIN_WIDTH;
  let excess = panels.reduce((sum, [width]) => sum + width, centre) - windowWidth;
  const [side = 0, explorer = 0] = panels.map(([width, range]) => {
    const shrink = width > 0 && excess > 0 ? Math.min(excess, width - range.min) : 0;
    excess -= shrink;
    return width - shrink;
  });
  return { explorer: layout.explorerOpen ? explorer : SIDEBAR_RAIL_WIDTH, side };
}

export function parseLayout(stored: string | null): Layout {
  let value: unknown = null;
  try {
    value = stored === null ? null : JSON.parse(stored);
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_LAYOUT;
  }
  const record = value as Record<string, unknown>;
  const flag = (key: 'explorerOpen' | 'infoOpen') => {
    const field = record[key];
    return typeof field === 'boolean' ? field : DEFAULT_LAYOUT[key];
  };
  const size = (key: 'explorerWidth' | 'detailsHeight' | 'graphWidth', range: Range) => {
    const field = record[key];
    return typeof field === 'number' && Number.isFinite(field)
      ? clamp(field, range)
      : DEFAULT_LAYOUT[key];
  };
  const mode = GRAPH_MODES.find((candidate) => candidate === record['graphMode']);
  return {
    explorerOpen: flag('explorerOpen'),
    explorerWidth: size('explorerWidth', EXPLORER_WIDTH),
    infoOpen: flag('infoOpen'),
    detailsHeight: size('detailsHeight', DETAILS_HEIGHT),
    graphMode: mode ?? DEFAULT_LAYOUT.graphMode,
    graphWidth: size('graphWidth', GRAPH_WIDTH),
    sidebarTab: record['sidebarTab'] === 'tags' ? 'tags' : 'files',
    tagSort: record['tagSort'] === 'count' ? 'count' : 'name',
  };
}

export function loadLayout(): Layout {
  try {
    return parseLayout(window.localStorage.getItem(LAYOUT_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function storeLayout(layout: Layout): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    return;
  }
}

export interface LaunchLayout {
  layout: Layout;
  storedMode: GraphMode | null;
}

export function launchLayout(layout: Layout, view: 'graph' | null): LaunchLayout {
  return view === 'graph' && layout.graphMode !== 'graph'
    ? { layout: { ...layout, graphMode: 'graph' }, storedMode: layout.graphMode }
    : { layout, storedMode: null };
}

export function storedLayout(layout: Layout, storedMode: GraphMode | null): LaunchLayout {
  return storedMode === null || layout.graphMode !== 'graph'
    ? { layout, storedMode: null }
    : { layout: { ...layout, graphMode: storedMode }, storedMode };
}

export function noteOpeningLayout(layout: Layout, storedMode: GraphMode | null): Layout {
  if (clickOpensNote(layout.graphMode)) {
    return layout;
  }
  return {
    ...layout,
    graphMode: storedMode !== null && clickOpensNote(storedMode) ? storedMode : 'split',
  };
}

export function requestedLayout(
  layout: Layout,
  storedMode: GraphMode | null,
  view: 'graph' | null,
): LaunchLayout {
  const next = launchLayout(layout, view);
  return next.storedMode === null ? { layout, storedMode } : next;
}
