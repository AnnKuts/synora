import {
  faChevronDown,
  faChevronRight,
  faCircle,
  faFileCirclePlus,
  faFileLines,
  faFolder,
  faFolderOpen,
  faFolderPlus,
} from '@fortawesome/free-solid-svg-icons';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { EntryKind } from '../new-entry.js';
import { ancestorFolders, buildTree, visibleRows } from '../notes-tree.js';
import type { SnapshotNote } from '../snapshot.js';
import { Icon } from './Icon.js';

export interface PendingEntry {
  kind: EntryKind;
  folder: string;
  error: string | null;
  busy: boolean;
  renaming?: string;
}

export type ExplorerTarget =
  { kind: 'root' } | { kind: 'folder'; path: string } | { kind: 'note'; id: string };

interface FileExplorerProps {
  onNewNote?: (() => void) | undefined;
  onNewFolder?: (() => void) | undefined;
  onContextMenu?: (target: ExplorerTarget, anchor: { x: number; y: number }) => void;
  notes: readonly SnapshotNote[];
  folders?: readonly string[];
  activeId: string | null;
  dirty: boolean;
  onOpen: (id: string) => void;
  selectedFolder?: string | null;
  onSelectFolder?: (path: string) => void;
  pending?: PendingEntry | null;
  onCreate?: (name: string) => void;
  onCancelCreate?: () => void;
}

function indentOf(depth: number) {
  return { paddingLeft: `calc(${depth} * var(--indent) + var(--space-2))` };
}

function EntryInput({
  entry,
  depth,
  onCreate,
  onCancel,
}: {
  entry: PendingEntry;
  depth: number;
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(() =>
    entry.renaming === undefined
      ? ''
      : entry.renaming.slice(entry.renaming.lastIndexOf('/') + 1).replace(/\.md$/, ''),
  );
  const label =
    entry.renaming !== undefined
      ? 'New name of the note'
      : entry.kind === 'note'
        ? 'New note name'
        : 'New folder name';
  return (
    <li role="none" className="tree-entry">
      <div className="tree-row editing" style={indentOf(depth)}>
        <span className="tree-chevron" />
        <Icon icon={entry.kind === 'note' ? faFileLines : faFolder} />
        <input
          className="tree-input"
          aria-label={label}
          aria-invalid={entry.error !== null}
          placeholder={entry.kind === 'note' ? 'Untitled' : 'Folder'}
          value={name}
          disabled={entry.busy}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          spellCheck={false}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onCreate(name);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onCancel();
            }
          }}
          onBlur={() => {
            if (!entry.busy && entry.error === null) {
              onCancel();
            }
          }}
        />
      </div>
      {entry.error !== null && (
        <p className="tree-error" role="alert" style={indentOf(depth)}>
          {entry.error}
        </p>
      )}
    </li>
  );
}

export function FileExplorer({
  notes,
  folders = [],
  activeId,
  dirty,
  onOpen,
  selectedFolder = null,
  onSelectFolder,
  pending = null,
  onCreate,
  onCancelCreate,
  onContextMenu,
  onNewNote,
  onNewFolder,
}: FileExplorerProps) {
  const menuFor =
    (target: ExplorerTarget) =>
    (event: {
      preventDefault(): void;
      stopPropagation(): void;
      clientX: number;
      clientY: number;
    }) => {
      if (onContextMenu === undefined) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onContextMenu(target, { x: event.clientX, y: event.clientY });
    };
  const tree = useMemo(() => buildTree(notes, folders), [notes, folders]);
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

  const pendingFolder = pending?.folder ?? null;
  useEffect(() => {
    if (pendingFolder === null || pendingFolder === '') {
      return;
    }
    const opened = [...ancestorFolders(`${pendingFolder}/x`)];
    setCollapsed((current) =>
      opened.some((path) => current.has(path))
        ? new Set([...current].filter((path) => !opened.includes(path)))
        : current,
    );
  }, [pendingFolder]);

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

  const creating = pending?.renaming === undefined ? pending : null;
  const entryRow = (depth: number, entry: PendingEntry | null = creating): ReactNode =>
    entry !== null && onCreate !== undefined && onCancelCreate !== undefined ? (
      <EntryInput
        key={`entry:${entry.kind}:${entry.folder}:${entry.renaming ?? ''}`}
        entry={entry}
        depth={depth}
        onCreate={onCreate}
        onCancel={onCancelCreate}
      />
    ) : null;

  const rows = visibleRows(tree, collapsed);
  return (
    <div className="files" aria-label="Notes" onContextMenu={menuFor({ kind: 'root' })}>
      {rows.length === 0 && pending === null ? (
        <div className="panel-empty">
          <p className="muted">No Markdown notes.</p>
          {onNewNote !== undefined && onNewFolder !== undefined && (
            <div className="empty-actions">
              <button type="button" className="button quiet" onClick={onNewNote}>
                <Icon icon={faFileCirclePlus} />
                <span>New note</span>
              </button>
              <button type="button" className="button quiet" onClick={onNewFolder}>
                <Icon icon={faFolderPlus} />
                <span>New folder</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="tree" role="tree">
          {creating?.folder === '' && entryRow(0)}
          {rows.map(({ node, depth }) => {
            if (node.kind === 'folder') {
              const open = !collapsed.has(node.path);
              const selected = node.path === selectedFolder;
              return (
                <li key={`folder:${node.path}`} role="none">
                  <button
                    type="button"
                    className={selected ? 'tree-row selected' : 'tree-row'}
                    style={indentOf(depth)}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-expanded={open}
                    aria-selected={selected ? true : undefined}
                    title={node.path}
                    onClick={() => {
                      toggle(node.path);
                      onSelectFolder?.(node.path);
                    }}
                    onContextMenu={menuFor({ kind: 'folder', path: node.path })}
                  >
                    <Icon icon={open ? faChevronDown : faChevronRight} className="tree-chevron" />
                    <Icon icon={open ? faFolderOpen : faFolder} />
                    <span className="tree-label">{node.name}</span>
                  </button>
                  {creating?.folder === node.path && open && (
                    <ul className="tree" role="group">
                      {entryRow(depth + 1)}
                    </ul>
                  )}
                </li>
              );
            }
            const isActive = node.id === activeId;
            if (pending?.renaming === node.id) {
              return entryRow(depth, pending);
            }
            return (
              <li key={`file:${node.id}`} role="none">
                <button
                  type="button"
                  ref={isActive ? active : undefined}
                  className={isActive ? 'tree-row active' : 'tree-row'}
                  style={indentOf(depth)}
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={isActive}
                  title={node.id}
                  onClick={() => onOpen(node.id)}
                  onContextMenu={menuFor({ kind: 'note', id: node.id })}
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
