import {
  faCircleInfo,
  faCircleNodes,
  faFileLines,
  faFolderTree,
  faTableColumns,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';
import logo from '../../../../assets/brand/logo.svg';
import type { GraphMode } from '../layout.js';
import { Icon } from './Icon.js';

interface ToolbarProps {
  explorerOpen: boolean;
  onToggleExplorer: () => void;
  graphMode: GraphMode;
  onGraphMode: (mode: GraphMode) => void;
  infoOpen: boolean;
  onToggleInfo: () => void;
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
  explorerOpen,
  onToggleExplorer,
  graphMode,
  onGraphMode,
  infoOpen,
  onToggleInfo,
}: ToolbarProps) {
  const explorerHint = explorerOpen ? 'Hide the file explorer' : 'Show the file explorer';
  const infoHint = infoOpen ? 'Hide the details panel' : 'Show the details panel';
  return (
    <header className="toolbar">
      <button
        type="button"
        className="icon-button"
        aria-pressed={explorerOpen}
        aria-label={explorerHint}
        title={explorerHint}
        onClick={onToggleExplorer}
      >
        <Icon icon={faFolderTree} />
      </button>
      <span className="brand">
        <span className="brand-mark">
          <img src={logo} alt="" />
        </span>
        <span className="brand-name">synora</span>
      </span>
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
