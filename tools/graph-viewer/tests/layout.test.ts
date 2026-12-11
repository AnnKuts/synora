import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  fittedWidths,
  type Layout,
  parseLayout,
  sideColumnShown,
  withDetailsHeight,
  withExplorerWidth,
  withGraphWidth,
} from '../src/layout.js';

describe('layout (U-5, U-6, D-1)', () => {
  it('clamps dragged sizes to the panel limits and rounds them', () => {
    expect(withExplorerWidth(DEFAULT_LAYOUT, 100).explorerWidth).toBe(180);
    expect(withExplorerWidth(DEFAULT_LAYOUT, 999).explorerWidth).toBe(480);
    expect(withExplorerWidth(DEFAULT_LAYOUT, 300.6).explorerWidth).toBe(301);
    expect(withGraphWidth(DEFAULT_LAYOUT, 10).graphWidth).toBe(260);
    expect(withGraphWidth(DEFAULT_LAYOUT, 5000).graphWidth).toBe(1200);
    expect(withDetailsHeight(DEFAULT_LAYOUT, 10).detailsHeight).toBe(120);
    expect(withDetailsHeight(DEFAULT_LAYOUT, 5000).detailsHeight).toBe(640);
  });

  it('shows the right column in Split mode, and in Notes mode only for the details panel', () => {
    expect(sideColumnShown(DEFAULT_LAYOUT)).toBe(true);
    expect(sideColumnShown({ ...DEFAULT_LAYOUT, infoOpen: false })).toBe(true);
    expect(sideColumnShown({ ...DEFAULT_LAYOUT, graphMode: 'notes' })).toBe(true);
    expect(sideColumnShown({ ...DEFAULT_LAYOUT, graphMode: 'notes', infoOpen: false })).toBe(false);
    expect(sideColumnShown({ ...DEFAULT_LAYOUT, graphMode: 'graph' })).toBe(false);
  });

  it('keeps the note at least 360 px wide: the right column shrinks first, then the explorer', () => {
    const wide: Layout = { ...DEFAULT_LAYOUT, explorerWidth: 400, graphWidth: 600 };

    expect(fittedWidths(wide, 2000)).toEqual({ explorer: 400, side: 600 });
    expect(fittedWidths(wide, 1200)).toEqual({ explorer: 400, side: 440 });
    expect(fittedWidths(wide, 900)).toEqual({ explorer: 280, side: 260 });
    expect(fittedWidths(wide, 500)).toEqual({ explorer: 180, side: 260 });
  });

  it('in Graph mode there is no right column and the graph keeps its minimum', () => {
    const layout: Layout = { ...DEFAULT_LAYOUT, graphMode: 'graph', explorerWidth: 400 };

    expect(fittedWidths(layout, 4000)).toEqual({ explorer: 400, side: 0 });
    expect(fittedWidths(layout, 500)).toEqual({ explorer: 240, side: 0 });
  });

  it('gives collapsed panels no width but remembers their width for reopening', () => {
    const collapsed: Layout = {
      ...DEFAULT_LAYOUT,
      explorerOpen: false,
      explorerWidth: 300,
      graphMode: 'notes',
      infoOpen: false,
    };

    expect(fittedWidths(collapsed, 1280)).toEqual({ explorer: 0, side: 0 });
    expect(fittedWidths({ ...collapsed, explorerOpen: true }, 1280).explorer).toBe(300);
  });

  it('restores a stored layout and falls back field by field to the defaults', () => {
    const stored: Layout = {
      explorerOpen: false,
      explorerWidth: 320,
      infoOpen: false,
      detailsHeight: 200,
      graphMode: 'graph',
      graphWidth: 500,
      sidebarTab: 'tags',
      tagSort: 'count',
    };

    expect(parseLayout(JSON.stringify(stored))).toEqual(stored);
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{not json')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('null')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('42')).toEqual(DEFAULT_LAYOUT);
    expect(
      parseLayout(
        JSON.stringify({
          explorerOpen: 'yes',
          explorerWidth: 5000,
          detailsHeight: null,
          graphMode: 'side',
          sidebarTab: 'folders',
          tagSort: 'size',
        }),
      ),
    ).toEqual({ ...DEFAULT_LAYOUT, explorerWidth: 480 });
  });
});
