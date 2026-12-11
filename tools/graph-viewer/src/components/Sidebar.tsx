import { faFolderTree, faTags } from '@fortawesome/free-solid-svg-icons';
import type { ReactNode } from 'react';
import type { SidebarTab } from '../layout.js';
import { Icon } from './Icon.js';

interface SidebarProps {
  vaultName: string;
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  files: ReactNode;
  tags: ReactNode;
}

export function Sidebar({ vaultName, tab, onTab, files, tags }: SidebarProps) {
  return (
    <nav className="explorer" aria-label="Sidebar">
      <h2 className="panel-title" title={vaultName}>
        {vaultName}
      </h2>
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
