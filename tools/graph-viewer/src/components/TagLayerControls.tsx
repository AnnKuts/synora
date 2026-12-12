import { faTags } from '@fortawesome/free-solid-svg-icons';
import type { SnapshotTagRelations } from '../snapshot.js';
import { Icon } from './Icon.js';

export const TAG_THRESHOLDS = [1, 2, 3] as const;
export type TagThreshold = (typeof TAG_THRESHOLDS)[number];

interface TagLayerControlsProps {
  enabled: boolean;
  onToggle: () => void;
  threshold: TagThreshold;
  onThreshold: (threshold: TagThreshold) => void;
  data: SnapshotTagRelations;
  shown: number;
}

/** Toggle for the tag-relation layer, its shared-tag threshold and the notice when the drawing limit was hit. */
export function TagLayerControls({
  enabled,
  onToggle,
  threshold,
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
          <span className="segmented" role="group" aria-label="Least shared tags">
            {TAG_THRESHOLDS.map((value) => (
              <button
                key={value}
                type="button"
                className="segment"
                aria-pressed={threshold === value}
                title={`Relations with at least ${value} shared ${value === 1 ? 'tag' : 'tags'}`}
                onClick={() => onThreshold(value)}
              >
                ≥{value}
              </button>
            ))}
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
