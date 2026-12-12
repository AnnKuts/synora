import cytoscape, { type Core } from 'cytoscape';
import { type MutableRefObject, useEffect, useMemo, useRef } from 'react';
import {
  FOCUS,
  filteredOutIds,
  fitZoom,
  focusExtent,
  focusZoom,
  GRAPH_PADDING,
  graphElements,
  graphStyle,
  LAYOUT_OPTIONS,
  readColors,
  RELATIONS,
  selectionRelations,
  tagRelationElements,
} from '../graph-style.js';
import type { TagRelation } from '../../../../src/index.js';
import type { SnapshotEdge, SnapshotNote } from '../snapshot.js';
import type { EdgeSelection } from './InfoPanel.js';

export interface GraphMemory {
  positions: Map<string, cytoscape.Position>;
  viewport: { zoom: number; pan: cytoscape.Position } | null;
}

interface GraphCanvasProps {
  notes: SnapshotNote[];
  edges: SnapshotEdge[];
  selectedId: string | null;
  selectedEdge: EdgeSelection | null;
  matching: ReadonlySet<string> | null;
  /** Tag relations to draw; empty while the layer is off. */
  tagRelations: readonly TagRelation[];
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onClear: () => void;
  onSelectEdge: (edge: EdgeSelection) => void;
  fitRequest: number;
  memory: MutableRefObject<GraphMemory>;
  onLayoutChange?: () => void;
  resetRequest?: number;
}

const fitted = new WeakMap<Core, string>();

function viewportKey(cy: Core): string {
  const { x, y } = cy.pan();
  return `${cy.zoom()}:${x}:${y}`;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Moves the camera to the node with its neighbours in view; positions and layout stay as they are. */
const focusedOn = new WeakMap<Core, { id: string; key: string | null }>();

/**
 * Moves the camera to the node with its neighbours in view; positions and layout stay as they are. The canvas
 * size is refreshed first: the panel may have just changed (Graph -> Split on a node click), and centring on the
 * old size would leave the node off-centre in the narrower panel.
 */
function focus(cy: Core, node: cytoscape.NodeSingular, animate = true): void {
  cy.resize();
  const links = node.connectedEdges().not('.tag-relation');
  const neighbourhood = node.union(links).union(links.connectedNodes());
  const extent = focusExtent(node.position(), neighbourhood.boundingBox({}));
  const zoom = focusZoom(
    extent,
    { width: cy.width(), height: cy.height() },
    neighbourhood.length > 1,
  );
  cy.stop(true);
  focusedOn.set(cy, { id: node.id(), key: null });
  cy.animate(
    { zoom, center: { eles: node } },
    {
      duration: animate && !prefersReducedMotion() ? FOCUS.duration : 0,
      easing: 'ease-in-out-cubic',
      complete: () => focusedOn.set(cy, { id: node.id(), key: viewportKey(cy) }),
    },
  );
}

function fit(cy: Core): void {
  cy.stop(true);
  focusedOn.delete(cy);
  cy.fit(undefined, GRAPH_PADDING);
  const zoom = fitZoom(cy.zoom());
  if (zoom !== cy.zoom()) {
    cy.zoom(zoom);
    cy.center();
  }
  fitted.set(cy, viewportKey(cy));
}

/**
 * After the panel changes size: refit an untouched overview, or centre the focused note again while the user has not
 * moved or zoomed the graph since the focus.
 */
function refitAfterResize(cy: Core): void {
  const key = viewportKey(cy);
  const untouched = fitted.get(cy) === key;
  const focusTarget = focusedOn.get(cy);
  cy.resize();
  if (untouched) {
    fit(cy);
  } else if (focusTarget !== undefined && (focusTarget.key === null || focusTarget.key === key)) {
    const node = cy.getElementById(focusTarget.id);
    if (node.nonempty()) {
      focus(cy, node, focusTarget.key === null);
    }
  }
}

function rememberLayout(cy: Core, memory: MutableRefObject<GraphMemory>): void {
  memory.current = {
    positions: new Map(cy.nodes().map((node) => [node.id(), { ...node.position() }])),
    viewport: memory.current.viewport,
  };
}

function runLayout(
  cy: Core,
  memory: MutableRefObject<GraphMemory>,
  changed: MutableRefObject<(() => void) | undefined>,
): void {
  cy.stop(true);
  const layout = cy.layout(LAYOUT_OPTIONS);
  layout.one('layoutstop', () => {
    fit(cy);
    rememberLayout(cy, memory);
    changed.current?.();
  });
  layout.run();
}

export function GraphCanvas({
  notes,
  edges,
  selectedId,
  selectedEdge,
  matching,
  tagRelations,
  onSelect,
  onOpen,
  onClear,
  onSelectEdge,
  fitRequest,
  memory,
  onLayoutChange,
  resetRequest = 0,
}: GraphCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const graph = useRef<Core | null>(null);
  const focused = useRef<string | null>(null);
  const elements = useMemo(() => graphElements(notes, edges), [notes, edges]);
  const layoutChanged = useRef(onLayoutChange);
  layoutChanged.current = onLayoutChange;

  useEffect(() => {
    if (container.current === null) {
      return undefined;
    }
    const { positions: known, viewport } = memory.current;
    const keep = notes.length > 0 && notes.every((note) => known.has(note.id));
    const cy = cytoscape({
      container: container.current,
      elements,
      style: graphStyle(readColors(container.current)),
      layout: { name: 'preset', positions: keep ? Object.fromEntries(known) : {}, fit: false },
      wheelSensitivity: 0.25,
    });
    if (!keep) {
      runLayout(cy, memory, layoutChanged);
    } else if (viewport === null) {
      fit(cy);
    } else {
      cy.viewport(viewport);
    }
    cy.on('dragfree', 'node', () => {
      rememberLayout(cy, memory);
      layoutChanged.current?.();
    });
    cy.on('tap', 'node', (event) => onSelect(event.target.id() as string));
    cy.on('dbltap', 'node', (event) => onOpen(event.target.id() as string));
    cy.on('tap', (event) => {
      if (event.target === cy) {
        onClear();
      }
    });
    cy.on('tap', 'edge', (event) => {
      const edge = event.target as cytoscape.EdgeSingular;
      const tagged = edge.hasClass('tag-relation');
      onSelectEdge({
        source: edge.data('source') as string,
        target: edge.data('target') as string,
        mutual: edge.hasClass('mutual'),
        ...(tagged ? { sharedTags: edge.data('sharedTags') as string[] } : {}),
      });
    });
    graph.current = cy;
    const resize = new ResizeObserver(() => refitAfterResize(cy));
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      memory.current = {
        positions: new Map(cy.nodes().map((node) => [node.id(), { ...node.position() }])),
        viewport: { zoom: cy.zoom(), pan: { ...cy.pan() } },
      };
      cy.destroy();
      graph.current = null;
    };
  }, [elements, notes, onSelect, onOpen, onClear, onSelectEdge, memory]);

  useEffect(() => {
    const cy = graph.current;
    if (cy === null) {
      return;
    }
    cy.batch(() => {
      cy.edges('.tag-relation').remove();
      cy.add(tagRelationElements(tagRelations));
    });
  }, [elements, tagRelations]);

  useEffect(() => {
    const cy = graph.current;
    if (cy === null) {
      return;
    }
    cy.elements().removeClass(['faded', 'endpoint', 'selected', ...RELATIONS].join(' '));
    if (selectedEdge !== null) {
      const { source, target, mutual, sharedTags } = selectedEdge;
      const tagged = sharedTags !== undefined;
      const edge = cy
        .edges(tagged ? '.tag-relation' : ':not(.tag-relation)')
        .filter((candidate) => {
          const [from, to] = [candidate.data('source'), candidate.data('target')];
          return (
            (from === source && to === target) ||
            ((mutual || tagged) && from === target && to === source)
          );
        });
      cy.elements().not(edge.union(edge.connectedNodes())).addClass('faded');
      edge.connectedNodes().addClass('endpoint');
      edge.addClass('selected');
      return;
    }
    if (selectedId === null) {
      focused.current = null;
      return;
    }
    const node = cy.getElementById(selectedId);
    const relations = selectionRelations(elements, selectedId);
    for (const [id, relation] of relations) {
      cy.getElementById(id).addClass(relation);
    }
    cy.elements()
      .filter((element) => element.id() !== selectedId && !relations.has(element.id()))
      .addClass('faded');
    if (selectedId !== focused.current && node.nonempty()) {
      focus(cy, node);
    }
    focused.current = selectedId;
    node.addClass('selected');
  }, [selectedId, selectedEdge, elements, tagRelations]);

  useEffect(() => {
    const cy = graph.current;
    if (cy === null) {
      return;
    }
    cy.batch(() => {
      cy.elements().removeClass('filtered-out');
      if (matching !== null) {
        for (const id of filteredOutIds(elements, matching)) {
          cy.getElementById(id).addClass('filtered-out');
        }
        cy.edges('.tag-relation')
          .filter(
            (edge) => !matching.has(edge.data('source')) || !matching.has(edge.data('target')),
          )
          .addClass('filtered-out');
      }
    });
  }, [elements, matching, tagRelations]);

  useEffect(() => {
    const cy = graph.current;
    if (fitRequest > 0 && cy !== null) {
      fit(cy);
    }
  }, [fitRequest]);

  const handledReset = useRef(resetRequest);
  useEffect(() => {
    const cy = graph.current;
    if (resetRequest === handledReset.current || cy === null) {
      return;
    }
    handledReset.current = resetRequest;
    memory.current = { positions: new Map(), viewport: null };
    runLayout(cy, memory, layoutChanged);
  }, [resetRequest, memory]);

  return <div className="graph-canvas" ref={container} />;
}
