import type { View } from '../graph-3d.js';

interface GraphViewToggleProps {
  view: View;
  onView: (view: View) => void;
  unavailable: string | null;
}

const VIEWS: readonly { view: View; label: string; hint: string }[] = [
  { view: '2d', label: '2D', hint: 'Show the graph in 2D' },
  {
    view: '3d',
    label: '3D',
    hint: 'Show the graph in 3D: drag to rotate, scroll to zoom, right-drag to pan',
  },
];

export function GraphViewToggle({ view, onView, unavailable }: GraphViewToggleProps) {
  return (
    <span className="segmented graph-view-toggle" role="group" aria-label="Graph view">
      {VIEWS.map(({ view: value, label, hint }) => {
        const reason = value === '3d' ? unavailable : null;
        return (
          <button
            key={value}
            type="button"
            className="segment"
            aria-pressed={view === value}
            disabled={reason !== null}
            title={reason ?? hint}
            onClick={() => onView(value)}
          >
            {label}
          </button>
        );
      })}
    </span>
  );
}
