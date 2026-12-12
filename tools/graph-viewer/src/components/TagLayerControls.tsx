import { faMinus, faPlus, faTags } from '@fortawesome/free-solid-svg-icons';
import type { SnapshotTagRelations } from '../snapshot.js';
import { Icon } from './Icon.js';

interface TagLayerControlsProps {
  enabled: boolean;
  onToggle: () => void;
  threshold: number;
  max: number;
  onThreshold: (threshold: number) => void;
  data: SnapshotTagRelations;
  shown: number;
}

const THRESHOLD_HINT =
  'Minimum shared-tag threshold: draw a relation only when both notes share at least this many tags';

/** Toggle for the tag-relation layer, its shared-tag threshold and the notice when the drawing limit was hit. */
export function TagLayerControls({
  enabled,
  onToggle,
  threshold,
  max,
  onThreshold,
  data,
  shown,
}: TagLayerControlsProps) {
  const hint = enabled
    ? 'Hide relations through shared tags'
    : 'Show relations through shared tags';
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-pressed={enabled}
        aria-label={hint}
        title={hint}
        onClick={onToggle}
      >
        <Icon icon={faTags} />
      </button>
      {enabled && (
        <span className="tag-layer">
          <span
            className="segmented tag-threshold"
            role="group"
            aria-label="Minimum shared tags"
            title={THRESHOLD_HINT}
          >
            <button
              type="button"
              className="segment"
              aria-label="Fewer shared tags"
              disabled={threshold <= 1}
              onClick={() => onThreshold(threshold - 1)}
            >
              <Icon icon={faMinus} />
            </button>
            <output className="tag-threshold-value" aria-live="polite">
              ≥{threshold}
            </output>
            <button
              type="button"
              className="segment"
              aria-label="More shared tags"
              disabled={threshold >= max}
              onClick={() => onThreshold(threshold + 1)}
            >
              <Icon icon={faPlus} />
            </button>
          </span>
          {data.truncated && (
            <span className="tag-layer-limit" role="status">
              First {data.limit.toLocaleString('en')} relations only; {shown.toLocaleString('en')}{' '}
              shown
            </span>
          )}
        </span>
      )}
    </>
  );
}
