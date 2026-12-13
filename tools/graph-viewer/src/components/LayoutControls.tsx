import { faRotateLeft, faThumbtackSlash } from '@fortawesome/free-solid-svg-icons';
import type { View } from '../graph-3d.js';
import { Icon } from './Icon.js';

interface LayoutControlsProps {
  view: View;
  pinnedTitle: string | null;
  onUnpin: () => void;
  onReset: () => void;
}

export function LayoutControls({ view, pinnedTitle, onUnpin, onReset }: LayoutControlsProps) {
  const unpinHint =
    pinnedTitle === null ? 'Select a pinned note to unpin it' : `Unpin ${pinnedTitle}`;
  const resetHint =
    view === '3d'
      ? 'Reset the 3D layout: unpin every note and arrange the graph again'
      : 'Reset the 2D layout: arrange the graph again';
  return (
    <>
      {view === '3d' && (
        <button
          type="button"
          className="icon-button"
          aria-label={unpinHint}
          title={unpinHint}
          disabled={pinnedTitle === null}
          onClick={onUnpin}
        >
          <Icon icon={faThumbtackSlash} />
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label={resetHint}
        title={resetHint}
        onClick={onReset}
      >
        <Icon icon={faRotateLeft} />
      </button>
    </>
  );
}
