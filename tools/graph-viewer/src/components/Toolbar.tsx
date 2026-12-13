import {
  faChevronDown,
  faCircleInfo,
  faCircleNodes,
  faFileLines,
  faTableColumns,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';
import logo from '../../../../assets/brand/logo.svg';
import type { GraphMode } from '../layout.js';
import { Icon } from './Icon.js';

interface ToolbarProps {
  graphMode: GraphMode;
  onGraphMode: (mode: GraphMode) => void;
  infoOpen: boolean;
  onToggleInfo: () => void;
  onBrandMenu?: ((anchor: { x: number; y: number }) => void) | undefined;
  brandMenuOpen?: boolean;
}

const GRAPH_MODES: Array<{ mode: GraphMode; icon: IconDefinition; label: string; hint: string }> = [
  { mode: 'notes', icon: faFileLines, label: 'Notes', hint: 'Show only the note' },
  {
    mode: 'split',
    icon: faTableColumns,
    label: 'Split',
    hint: 'Show the note and the graph side by side',
  },
  { mode: 'graph', icon: faCircleNodes, label: 'Graph', hint: 'Show only the graph' },
];

export function Toolbar({
  graphMode,
  onGraphMode,
  infoOpen,
  onToggleInfo,
  onBrandMenu,
  brandMenuOpen = false,
}: ToolbarProps) {
  const infoHint = infoOpen ? 'Hide the details panel' : 'Show the details panel';
  const brand = (
    <>
      <span className="brand-mark">
        <img src={logo} alt="" />
      </span>
      <span className="brand-name">synora</span>
    </>
  );
  return (
    <header className="toolbar">
      {onBrandMenu === undefined ? (
        <span className="brand">{brand}</span>
      ) : (
        <button
          type="button"
          className="brand brand-button"
          aria-haspopup="menu"
          aria-expanded={brandMenuOpen}
          title="Vault"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            onBrandMenu({ x: box.left, y: box.bottom + 4 });
          }}
        >
          {brand}
          <Icon icon={faChevronDown} className="brand-chevron" />
        </button>
      )}
      <div className="segmented toolbar-centre" role="group" aria-label="View">
        {GRAPH_MODES.map(({ mode, icon, label, hint }) => (
          <button
            key={mode}
            type="button"
            className="segment"
            aria-pressed={graphMode === mode}
            title={hint}
            onClick={() => onGraphMode(mode)}
          >
            <Icon icon={icon} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className="icon-button"
        aria-pressed={infoOpen}
        aria-label={infoHint}
        title={infoHint}
        onClick={onToggleInfo}
      >
        <Icon icon={faCircleInfo} />
      </button>
    </header>
  );
}
