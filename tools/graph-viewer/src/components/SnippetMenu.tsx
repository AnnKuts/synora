import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons';
import { type KeyboardEvent, useState } from 'react';
import type { Snippet } from '../snippets/definitions.js';
import { filterSnippets } from '../snippets/menu.js';
import { Icon } from './Icon.js';

export interface MenuEntry {
  snippet: Snippet;
  refusal: string | null;
}

interface SnippetMenuProps {
  snippets: readonly Snippet[];
  refusalOf: (snippet: Snippet) => string | null;
  position: { top: number; left: number };
  onPick: (snippet: Snippet) => void;
  onClose: () => void;
}

export function SnippetMenu({ snippets, refusalOf, position, onPick, onClose }: SnippetMenuProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const entries: MenuEntry[] = filterSnippets(snippets, query).map((snippet) => ({
    snippet,
    refusal: refusalOf(snippet),
  }));
  const selected = Math.min(active, Math.max(entries.length - 1, 0));
  const pick = (entry: MenuEntry | undefined) => {
    if (entry !== undefined && entry.refusal === null) {
      onPick(entry.snippet);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((selected + 1) % Math.max(entries.length, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((selected - 1 + entries.length) % Math.max(entries.length, 1));
        break;
      case 'Enter':
        event.preventDefault();
        pick(entries[selected]);
        break;
      case 'Escape':
      case 'Tab':
        event.preventDefault();
        onClose();
        break;
      default:
        break;
    }
  };
  return (
    <div className="snippet-menu" style={position} role="dialog" aria-label="Insert a snippet">
      <label className="search-field">
        <Icon icon={faMagnifyingGlass} />
        <input
          type="search"
          placeholder="Search snippets"
          aria-label="Search snippets"
          aria-controls="snippet-list"
          aria-activedescendant={entries.length > 0 ? `snippet-${selected}` : undefined}
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          onBlur={onClose}
        />
      </label>
      {entries.length === 0 ? (
        <p className="muted snippet-empty">No snippets match.</p>
      ) : (
        <ul id="snippet-list" className="snippet-list" role="listbox">
          {entries.map((entry, index) => (
            <li
              key={entry.snippet.id}
              id={`snippet-${index}`}
              role="option"
              aria-selected={index === selected}
              aria-disabled={entry.refusal !== null}
              className={index === selected ? 'snippet-item active' : 'snippet-item'}
              title={entry.refusal ?? entry.snippet.description}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(entry);
              }}
              onMouseEnter={() => setActive(index)}
            >
              <Icon icon={entry.snippet.icon} />
              <span className="snippet-text">
                <span className="snippet-name">{entry.snippet.name}</span>
                <span className="snippet-description">
                  {entry.refusal ?? entry.snippet.description}
                </span>
              </span>
              <span className="snippet-abbreviation">{entry.snippet.abbreviation}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
