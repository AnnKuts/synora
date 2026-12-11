import {
  faChevronDown,
  faChevronRight,
  faCircle,
  faFileLines,
  faFolder,
  faFolderOpen,
} from '@fortawesome/free-solid-svg-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ancestorFolders, buildTree, visibleRows } from '../notes-tree.js';
import type { SnapshotNote } from '../snapshot.js';
import { Icon } from './Icon.js';

interface FileExplorerProps {
  notes: readonly SnapshotNote[];
  activeId: string | null;
  dirty: boolean;
  onOpen: (id: string) => void;
}

export function FileExplorer({ notes, activeId, dirty, onOpen }: FileExplorerProps) {
  const tree = useMemo(() => buildTree(notes), [notes]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const active = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (activeId === null) {
      return;
    }
    const ancestors = ancestorFolders(activeId);
    setCollapsed((current) =>
      ancestors.some((path) => current.has(path))
        ? new Set([...current].filter((path) => !ancestors.includes(path)))
        : current,
    );
  }, [activeId]);

  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, collapsed]);

  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(path)) {
        next.add(path);
      }
      return next;
    });

  return (
    <div className="files" aria-label="Notes">
      {notes.length === 0 ? (
        <p className="muted panel-empty">No Markdown notes.</p>
      ) : (
        <ul className="tree" role="tree">
          {visibleRows(tree, collapsed).map(({ node, depth }) => {
            const indent = { paddingLeft: `calc(${depth} * var(--indent) + var(--space-2))` };
            if (node.kind === 'folder') {
              const open = !collapsed.has(node.path);
              return (
                <li key={`folder:${node.path}`} role="none">
                  <button
                    type="button"
                    className="tree-row"
                    style={indent}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-expanded={open}
                    title={node.path}
                    onClick={() => toggle(node.path)}
                  >
                    <Icon icon={open ? faChevronDown : faChevronRight} className="tree-chevron" />
                    <Icon icon={open ? faFolderOpen : faFolder} />
                    <span className="tree-label">{node.name}</span>
                  </button>
                </li>
              );
            }
            const isActive = node.id === activeId;
            return (
              <li key={`file:${node.id}`} role="none">
                <button
                  type="button"
                  ref={isActive ? active : undefined}
                  className={isActive ? 'tree-row active' : 'tree-row'}
                  style={indent}
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={isActive}
                  title={node.id}
                  onClick={() => onOpen(node.id)}
                >
                  <span className="tree-chevron" />
                  <Icon icon={faFileLines} />
                  <span className="tree-label">{node.name}</span>
                  {isActive && dirty && (
                    <span className="dirty-mark" title="Unsaved changes">
                      <Icon icon={faCircle} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
