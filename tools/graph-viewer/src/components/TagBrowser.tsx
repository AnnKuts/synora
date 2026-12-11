import {
  faArrowDownAZ,
  faArrowDownWideShort,
  faFileLines,
  faMagnifyingGlass,
  faTag,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { useState } from 'react';
import type { SnapshotNote } from '../snapshot.js';
import { searchTags, sortTags, type TagEntry, type TagSort } from '../tags.js';
import { Icon } from './Icon.js';

interface TagBrowserProps {
  entries: readonly TagEntry[];
  notesById: ReadonlyMap<string, SnapshotNote>;
  activeTag: string | null;
  activeNoteId: string | null;
  sort: TagSort;
  onSort: (sort: TagSort) => void;
  onTag: (tag: string | null) => void;
  onOpen: (id: string) => void;
}

export function TagBrowser({
  entries,
  notesById,
  activeTag,
  activeNoteId,
  sort,
  onSort,
  onTag,
  onOpen,
}: TagBrowserProps) {
  const [query, setQuery] = useState('');
  const listed = sortTags(searchTags(entries, query), sort);
  const active = entries.find((entry) => entry.tag === activeTag);

  if (entries.length === 0) {
    return <p className="muted panel-empty">This vault has no tags.</p>;
  }
  return (
    <div className="tag-browser">
      <div className="tag-tools">
        <label className="search-field">
          <Icon icon={faMagnifyingGlass} />
          <input
            type="search"
            placeholder="Search tags"
            aria-label="Search tags"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="segmented" role="group" aria-label="Sort tags">
          <button
            type="button"
            className="segment"
            aria-pressed={sort === 'name'}
            title="Sort tags by name"
            onClick={() => onSort('name')}
          >
            <Icon icon={faArrowDownAZ} />
            <span>Name</span>
          </button>
          <button
            type="button"
            className="segment"
            aria-pressed={sort === 'count'}
            title="Sort tags by number of notes"
            onClick={() => onSort('count')}
          >
            <Icon icon={faArrowDownWideShort} />
            <span>Count</span>
          </button>
        </div>
      </div>
      {listed.length === 0 ? (
        <p className="muted panel-empty">No tags match “{query.trim()}”.</p>
      ) : (
        <ul className="tag-list" aria-label="Tags">
          {listed.map(({ tag, noteIds }) => {
            const isActive = tag === activeTag;
            return (
              <li key={tag}>
                <button
                  type="button"
                  className={isActive ? 'tree-row active' : 'tree-row'}
                  aria-pressed={isActive}
                  title={isActive ? `Clear the tag filter ${tag}` : `Show notes tagged ${tag}`}
                  onClick={() => onTag(isActive ? null : tag)}
                >
                  <Icon icon={faTag} />
                  <span className="tree-label">{tag}</span>
                  <span className="tag-count">{noteIds.length}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {active !== undefined && (
        <section className="tag-notes" aria-label={`Notes tagged ${active.tag}`}>
          <header className="tag-notes-header">
            <Icon icon={faTag} />
            <span className="tree-label">{active.tag}</span>
            <span className="tag-count">{active.noteIds.length}</span>
            <button
              type="button"
              className="icon-button"
              aria-label="Clear the tag filter"
              title="Clear the tag filter"
              onClick={() => onTag(null)}
            >
              <Icon icon={faXmark} />
            </button>
          </header>
          <ul className="tag-list">
            {active.noteIds.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  className={id === activeNoteId ? 'tree-row active' : 'tree-row'}
                  aria-current={id === activeNoteId ? 'true' : undefined}
                  title={id}
                  onClick={() => onOpen(id)}
                >
                  <Icon icon={faFileLines} />
                  <span className="tree-label">{notesById.get(id)?.title ?? id}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
