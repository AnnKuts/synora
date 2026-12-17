import {
  faFileCirclePlus,
  faFolderTree,
  faSquareCaretLeft,
  faSquareCaretRight,
  faTags,
} from '@fortawesome/free-solid-svg-icons';
import type { ReactNode } from 'react';
import type { SidebarTab } from '../layout.js';
import { Icon } from './Icon.js';

interface SidebarProps {
  vaultName: string;
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  files: ReactNode;
  tags: ReactNode;
  onCollapse: () => void;
  onNewNote?: (() => void) | undefined;
  onVaultMenu?: ((anchor: { x: number; y: number }) => void) | undefined;
}

export function Sidebar({
  vaultName,
  tab,
  onTab,
  files,
  tags,
  onCollapse,
  onNewNote,
  onVaultMenu,
}: SidebarProps) {
  return (
    <nav className="explorer" aria-label="Sidebar">
      <div className="sidebar-header">
        <h2
          className="panel-title"
          title={vaultName}
          onContextMenu={
            onVaultMenu === undefined
              ? undefined
              : (event) => {
                  event.preventDefault();
                  onVaultMenu({ x: event.clientX, y: event.clientY });
                }
          }
        >
          {vaultName}
        </h2>
        {onNewNote && (
          <button
            type="button"
            className="icon-button quiet"
            title="New note in vault root"
            aria-label="New note in vault root"
            onClick={onNewNote}
          >
            <Icon icon={faFileCirclePlus} />
          </button>
        )}
        <button
          type="button"
          className="icon-button quiet"
          aria-label="Collapse the sidebar"
          aria-expanded={true}
          title="Collapse the sidebar"
          onClick={onCollapse}
        >
          <Icon icon={faSquareCaretLeft} />
        </button>
      </div>
      <div className="sidebar-tabs segmented" role="tablist" aria-label="Sidebar">
        <button
          type="button"
          className="segment"
          role="tab"
          aria-selected={tab === 'files'}
          onClick={() => onTab('files')}
        >
          <Icon icon={faFolderTree} />
          <span>Files</span>
        </button>
        <button
          type="button"
          className="segment"
          role="tab"
          aria-selected={tab === 'tags'}
          onClick={() => onTab('tags')}
        >
          <Icon icon={faTags} />
          <span>Tags</span>
        </button>
      </div>
      <div className="sidebar-body" role="tabpanel">
        {tab === 'files' ? files : tags}
      </div>
    </nav>
  );
}

export function SidebarRail({ onExpand }: { onExpand: () => void }) {
  return (
    <nav className="sidebar-rail" aria-label="Sidebar">
      <button
        type="button"
        className="icon-button quiet"
        aria-label="Expand the sidebar"
        aria-expanded={false}
        title="Expand the sidebar"
        onClick={onExpand}
      >
        <Icon icon={faSquareCaretRight} />
      </button>
    </nav>
  );
}
