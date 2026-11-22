import cytoscape, { type Core } from 'cytoscape';
import { useEffect, useRef } from 'react';
import type { SnapshotEdge, SnapshotNote } from '../snapshot.js';

interface GraphCanvasProps {
  notes: SnapshotNote[];
  edges: SnapshotEdge[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  fitRequest: number;
}

const PADDING = 48;

const GRAPH_STYLE: cytoscape.StylesheetJson = [
  {
    selector: 'node',
    style: {
      'background-color': '#7aa2d6',
      width: 12,
      height: 12,
      label: 'data(label)',
      color: '#c9ced6',
      'font-size': 10,
      'text-valign': 'bottom',
      'text-margin-y': 5,
      'text-wrap': 'ellipsis',
      'text-max-width': '140px',
    },
  },
  {
    selector: 'edge',
    style: {
      width: 1.2,
      'line-color': '#3d4450',
      'target-arrow-color': '#3d4450',
      'target-arrow-shape': 'triangle',
      'arrow-scale': 0.8,
      'curve-style': 'bezier',
    },
  },
  { selector: '.faded', style: { opacity: 0.18 } },
  {
    selector: 'edge.neighbour',
    style: { 'line-color': '#7aa2d6', 'target-arrow-color': '#7aa2d6' },
  },
  { selector: 'node.selected', style: { 'background-color': '#e4b363', width: 16, height: 16 } },
];

export function GraphCanvas({ notes, edges, selectedId, onSelect, fitRequest }: GraphCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const graph = useRef<Core | null>(null);

  useEffect(() => {
    if (container.current === null) {
      return undefined;
    }
    const cy = cytoscape({
      container: container.current,
      elements: [
        ...notes.map((note) => ({ data: { id: note.id, label: note.title } })),
        ...edges.map((edge, index) => ({
          data: { id: `edge-${index}`, source: edge.source, target: edge.target },
        })),
      ],
      style: GRAPH_STYLE,
      layout: { name: 'cose', animate: false, padding: PADDING },
      wheelSensitivity: 0.25,
    });
    cy.on('tap', 'node', (event) => onSelect(event.target.id() as string));
    cy.on('tap', (event) => {
      if (event.target === cy) onSelect(null);
    });
    graph.current = cy;
    return () => {
      cy.destroy();
      graph.current = null;
    };
  }, [notes, edges, onSelect]);

  useEffect(() => {
    const cy = graph.current;
    if (cy === null) {
      return;
    }
    cy.elements().removeClass('faded neighbour selected');
    if (selectedId === null) {
      return;
    }
    const node = cy.getElementById(selectedId);
    const neighbourhood = node.closedNeighborhood();
    cy.elements().not(neighbourhood).addClass('faded');
    neighbourhood.addClass('neighbour');
    node.addClass('selected');
  }, [selectedId]);

  useEffect(() => {
    if (fitRequest > 0) {
      graph.current?.fit(undefined, PADDING);
    }
  }, [fitRequest]);

  return <div className="graph-canvas" ref={container} />;
}
