import { faMinus, faPlus, faTags } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useRef, useState } from 'react';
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
  defaultThresholdOpen?: boolean;
}

export function clampedThreshold(choice: number, max: number): number {
  return Math.max(1, Math.min(choice, Math.max(1, max)));
}

const THRESHOLD_HINT =
  'Minimum shared-tag threshold: draw a relation only when both notes share at least this many tags';

export function TagLayerControls({
  enabled,
  onToggle,
  threshold,
  max,
  onThreshold,
  data,
  shown,
  defaultThresholdOpen = false,
}: TagLayerControlsProps) {
  const [open, setOpen] = useState(defaultThresholdOpen);
  const anchor = useRef<HTMLSpanElement>(null);
  const showThreshold = enabled && open;

  useEffect(() => {
    if (!showThreshold) {
      return undefined;
    }
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !anchor.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [showThreshold]);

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
        {enabled && (
          <span className={data.truncated ? 'tag-layer-count limited' : 'tag-layer-count'}>
            {shown.toLocaleString('en')}
          </span>
        )}
      </button>
      {enabled && (
        <span className="graph-popover-anchor" ref={anchor}>
          <button
            type="button"
            className="segment tag-threshold-button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={`Minimum shared tags: ${threshold}`}
            title={THRESHOLD_HINT}
            onClick={() => setOpen((current) => !current)}
          >
            ≥{threshold}
          </button>
          {showThreshold && (
            <span className="graph-popover" role="dialog" aria-label="Minimum shared tags">
              <span className="graph-popover-label">Minimum shared tags</span>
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
                  title={
                    threshold >= max
                      ? `No two notes share more than ${max} ${max === 1 ? 'tag' : 'tags'}`
                      : undefined
                  }
                  disabled={threshold >= max}
                  onClick={() => onThreshold(threshold + 1)}
                >
                  <Icon icon={faPlus} />
                </button>
              </span>
              {data.truncated && (
                <span className="tag-layer-limit" role="status">
                  First {data.limit.toLocaleString('en')} relations only;{' '}
                  {shown.toLocaleString('en')} shown
                </span>
              )}
            </span>
          )}
        </span>
      )}
    </>
  );
}
