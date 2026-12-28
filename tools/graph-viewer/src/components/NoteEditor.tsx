import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type Format, formatEdit, formatForShortcut } from '../editor/format.js';
import { caretOffset } from '../snippets/caret.js';
import {
  continuation,
  expandableAbbreviation,
  refusal,
  slashOpensMenu,
} from '../snippets/context.js';
import { SNIPPETS, type Snippet, snippetByAbbreviation } from '../snippets/definitions.js';
import { replaceText } from '../snippets/insert-text.js';
import { type MenuPosition, menuPlacement } from '../snippets/menu.js';
import {
  applyEdit,
  currentStop,
  nextStop,
  previousStop,
  type SnippetSession,
  startSession,
  textEdit,
} from '../snippets/session.js';
import type { TabStop } from '../snippets/template.js';
import { expandTemplate, indentExpansion } from '../snippets/template.js';
import { FormatBar } from './FormatBar.js';
import { SnippetMenu } from './SnippetMenu.js';

const MENU_WIDTH = 320;
const MENU_HEIGHT = 320;
const MENU_GAP = 4;
const BAR_WIDTH = 330;
const BAR_HEIGHT = 32;
const LINE_HEIGHT = 20;

interface NoteEditorProps {
  value: string;
  readOnly: boolean;
  label: string;
  onChange: (text: string) => void;
}

interface OpenMenu {
  start: number;
  end: number;
  slash: boolean;
  position: MenuPosition;
}

interface ActiveSession {
  session: SnippetSession;
  hints: Record<number, string>;
}

export function NoteEditor({ value, readOnly, label, onChange }: NoteEditorProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    textarea.current?.focus();
  }, []);
  const previous = useRef(value);
  const [active, setActive] = useState<ActiveSession | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [bar, setBar] = useState<{ top: number; left: number } | null>(null);
  const trackSelection = () => {
    const element = textarea.current;
    if (element === null || element.selectionStart === element.selectionEnd) {
      setBar(null);
      return;
    }
    const caret = caretOffset(element, element.selectionStart);
    const above = caret.top - LINE_HEIGHT - BAR_HEIGHT - 4;
    const below = Math.min(caret.top + 4, element.clientHeight - BAR_HEIGHT);
    setBar({
      top: Math.max(0, above >= 0 ? above : below),
      left: Math.max(0, Math.min(caret.left, element.clientWidth - BAR_WIDTH)),
    });
  };

  useEffect(() => {
    if (value !== previous.current) {
      setActive(null);
      previous.current = value;
    }
  }, [value]);

  const select = (stop: TabStop) => textarea.current?.setSelectionRange(stop.start, stop.end);

  const insert = (snippet: Snippet, start: number, end: number) => {
    const element = textarea.current;
    if (element === null) {
      return;
    }
    const { text, stops } = indentExpansion(
      expandTemplate(snippet.body),
      continuation(snippet, element.value, start, end),
    );
    setActive(null);
    replaceText(element, start, end, text);
    const session = startSession(stops, start);
    if (session.stops.length > 1) {
      setActive({ session, hints: snippet.hints ?? {} });
      select(currentStop(session));
    } else {
      select(currentStop(session));
    }
  };

  const placeMenu = (element: HTMLTextAreaElement, end: number): MenuPosition => {
    const placement = menuPlacement({
      caret: caretOffset(element, end),
      viewport: { width: element.clientWidth, height: element.clientHeight },
      menu: { width: MENU_WIDTH, height: MENU_HEIGHT },
      gap: MENU_GAP,
    });
    const frameHeight = frame.current?.clientHeight ?? element.clientHeight;
    const below = frameHeight - element.offsetTop - element.clientHeight;
    return {
      ...placement,
      left: placement.left + element.offsetLeft,
      ...(placement.top === undefined ? {} : { top: placement.top + element.offsetTop }),
      ...(placement.bottom === undefined ? {} : { bottom: placement.bottom + below }),
    };
  };

  const openMenu = (start: number, end: number, slash: boolean) => {
    const element = textarea.current;
    if (element === null) {
      return;
    }
    setMenu({ start, end, slash, position: placeMenu(element, end) });
  };

  const menuOpen = menu !== null;
  useEffect(() => {
    const element = textarea.current;
    if (!menuOpen || element === null) {
      return;
    }
    const replace = () =>
      setMenu((current) =>
        current === null ? null : { ...current, position: placeMenu(element, current.end) },
      );
    const observer = new ResizeObserver(replace);
    observer.observe(element);
    if (frame.current !== null) {
      observer.observe(frame.current);
    }
    window.addEventListener('resize', replace);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', replace);
    };
  }, [menuOpen]);

  const applyFormat = (format: Format) => {
    const element = textarea.current;
    if (element === null || readOnly) {
      return;
    }
    const edit = formatEdit(element.value, element.selectionStart, element.selectionEnd, format);
    setActive(null);
    replaceText(element, edit.start, edit.end, edit.text);
    element.setSelectionRange(edit.selectionStart, edit.selectionEnd);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const element = event.currentTarget;
    if (readOnly || event.nativeEvent.isComposing) {
      return;
    }
    const format = formatForShortcut(event);
    if (format !== null) {
      event.preventDefault();
      applyFormat(format);
      return;
    }
    const { selectionStart, selectionEnd } = element;
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      openMenu(selectionStart, selectionEnd, false);
      return;
    }
    if (event.key === 'Escape' && active !== null) {
      event.preventDefault();
      setActive(null);
      return;
    }
    if (event.key !== 'Tab' || event.altKey || event.metaKey || event.ctrlKey) {
      return;
    }
    if (active !== null) {
      event.preventDefault();
      if (event.shiftKey) {
        const moved = previousStop(active.session);
        setActive({ ...active, session: moved.session });
        select(moved.stop);
      } else {
        const moved = nextStop(active.session);
        setActive(moved.session === null ? null : { ...active, session: moved.session });
        select(moved.stop);
      }
      return;
    }
    if (event.shiftKey || selectionStart !== selectionEnd) {
      return;
    }
    const found = expandableAbbreviation(element.value, selectionStart);
    const snippet = found === null ? undefined : snippetByAbbreviation(found.abbreviation);
    if (found === null || snippet === undefined) {
      return;
    }
    if (refusal(snippet, element.value, found.start, found.end) === null) {
      event.preventDefault();
      insert(snippet, found.start, found.end);
    }
  };

  const change = (text: string) => {
    const before = previous.current;
    previous.current = text;
    if (active !== null) {
      const session = applyEdit(active.session, textEdit(before, text));
      setActive(session === null ? null : { ...active, session });
    }
    onChange(text);
    const element = textarea.current;
    if (
      element !== null &&
      text.length === before.length + 1 &&
      slashOpensMenu(text, element.selectionStart)
    ) {
      openMenu(element.selectionStart - 1, element.selectionStart, true);
    }
  };

  const closeMenu = () => {
    setMenu(null);
    textarea.current?.focus();
  };

  const cancelMenu = () => {
    const element = textarea.current;
    const opened = menu;
    setMenu(null);
    if (element === null || opened === null) {
      return;
    }
    if (opened.slash && element.value.slice(opened.start, opened.end) === '/') {
      replaceText(element, opened.start, opened.end, '');
      element.setSelectionRange(opened.start, opened.start);
    } else {
      element.focus();
    }
  };

  const hint = active === null ? undefined : active.hints[currentStop(active.session).index];
  return (
    <div className="note-editor-frame" ref={frame}>
      {bar !== null && !readOnly && menu === null && (
        <FormatBar
          position={bar}
          disabled={readOnly}
          onFormat={(format) => {
            applyFormat(format);
            trackSelection();
          }}
        />
      )}
      <textarea
        onSelect={trackSelection}
        onScroll={() => setBar(null)}
        className="note-editor"
        value={value}
        onChange={(event) => change(event.target.value)}
        readOnly={readOnly}
        spellCheck={false}
        aria-label={label}
        ref={textarea}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (menu === null && event.relatedTarget !== null) {
            setActive(null);
          }
        }}
      />
      {menu !== null && (
        <SnippetMenu
          snippets={SNIPPETS}
          refusalOf={(snippet) =>
            refusal(snippet, textarea.current?.value ?? value, menu.start, menu.end)
          }
          position={menu.position}
          onPick={(snippet) => {
            const { start, end } = menu;
            setMenu(null);
            insert(snippet, start, end);
          }}
          onClose={closeMenu}
          onCancel={cancelMenu}
        />
      )}
      {hint !== undefined && <p className="snippet-hint">{hint}</p>}
    </div>
  );
}
