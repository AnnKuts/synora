import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { Snippet } from '../snippets/definitions.js';
import { filterSnippets, firstEnabled, type MenuPosition, moveActive } from '../snippets/menu.js';
import { Icon } from './Icon.js';

export interface MenuEntry {
  snippet: Snippet;
  refusal: string | null;
}

interface SnippetMenuProps {
  snippets: readonly Snippet[];
  refusalOf: (snippet: Snippet) => string | null;
  position: MenuPosition;
  onPick: (snippet: Snippet) => void;
  onClose: () => void;
  onCancel?: () => void;
}

export function SnippetMenu({
  snippets,
  refusalOf,
  position,
  onPick,
  onClose,
  onCancel,
}: SnippetMenuProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const entries: MenuEntry[] = filterSnippets(snippets, query).map((snippet) => ({
    snippet,
    refusal: refusalOf(snippet),
  }));
  const disabled = entries.map((entry) => entry.refusal !== null);
  const selected = Math.min(active ?? firstEnabled(disabled), Math.max(entries.length - 1, 0));
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  const choose = (index: number) => {
    setActive(index);
    setNotice(null);
  };
  const pick = (entry: MenuEntry | undefined) => {
    if (entry === undefined) {
      return;
    }
    if (entry.refusal === null) {
      onPick(entry.snippet);
    } else {
      setNotice(entry.refusal);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Home':
      case 'End':
      case 'PageDown':
      case 'PageUp':
        event.preventDefault();
        choose(moveActive(disabled, selected, event.key));
        break;
      case 'Enter':
        event.preventDefault();
        pick(entries[selected]);
        break;
      case 'Tab':
        event.preventDefault();
        if (event.shiftKey) {
          onClose();
        } else {
          pick(entries[selected]);
        }
        break;
      case 'Escape':
        event.preventDefault();
        (onCancel ?? onClose)();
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
            setActive(null);
            setNotice(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={onClose}
        />
      </label>
      {entries.length === 0 ? (
        <p className="muted snippet-empty">No snippets match.</p>
      ) : (
        <ul id="snippet-list" className="snippet-list" role="listbox" ref={list}>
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
              onMouseEnter={() => choose(index)}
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
      {notice !== null && (
        <p className="snippet-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
