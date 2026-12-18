import { editableText, type NoteContent, type NoteReadResult } from './note-source.js';

export type ConflictChoice = 'overwrite' | 'reload';

export type Conflict =
  | { kind: 'changed'; disk: NoteContent; confirming: ConflictChoice | null }
  | { kind: 'missing'; disk: null; confirming: null };

export type Panel =
  | { kind: 'empty' }
  | { kind: 'loading'; id: string }
  | { kind: 'failed'; id: string; message: string }
  | { kind: 'viewing'; note: NoteContent }
  | {
      kind: 'editing';
      note: NoteContent;
      text: string;
      saving: boolean;
      error: string | null;
      conflict?: Conflict;
    };

export type Navigation = { kind: 'open'; id: string | null } | { kind: 'back' } | { kind: 'view' };

export interface NoteSession {
  selectedId: string | null;
  history: string[];
  panel: Panel;
  pending: Navigation | null;
}

export type NoteAction =
  | { type: 'navigate'; navigation: Navigation }
  | { type: 'loaded'; id: string; result: NoteReadResult }
  | { type: 'edit' }
  | { type: 'created'; note: NoteContent }
  | { type: 'refreshed'; note: NoteContent }
  | { type: 'renamed'; from: string; note: NoteContent }
  | { type: 'removed'; ids: readonly string[] }
  | { type: 'change'; text: string }
  | { type: 'saveStarted' }
  | { type: 'saved'; note: NoteContent; view?: boolean }
  | { type: 'saveFailed'; message: string; baseline?: string | undefined }
  | { type: 'discard' }
  | { type: 'keepEditing' }
  | { type: 'diskChanged'; id: string; note: NoteContent | null }
  | { type: 'confirm'; choice: ConflictChoice | null }
  | { type: 'reload' };

export const INITIAL_SESSION: NoteSession = {
  selectedId: null,
  history: [],
  panel: { kind: 'empty' },
  pending: null,
};

export function isDirty(panel: Panel): boolean {
  return panel.kind === 'editing' && panel.text !== editableText(panel.note);
}

function editingOf(note: NoteContent): Panel {
  return { kind: 'editing', note, text: editableText(note), saving: false, error: null };
}

function onDisk(session: NoteSession, id: string, disk: NoteContent | null): NoteSession {
  const { panel } = session;
  if (session.selectedId !== id || (panel.kind !== 'viewing' && panel.kind !== 'editing')) {
    return session;
  }
  if (disk === null) {
    return panel.kind === 'editing' && isDirty(panel)
      ? {
          ...session,
          panel: { ...panel, conflict: { kind: 'missing', disk: null, confirming: null } },
        }
      : noteSession(session, { type: 'removed', ids: [id] });
  }
  if (disk.baseline === panel.note.baseline) {
    return session;
  }
  if (panel.kind === 'viewing') {
    return { ...session, panel: { kind: 'viewing', note: disk } };
  }
  return isDirty(panel)
    ? { ...session, panel: { ...panel, conflict: { kind: 'changed', disk, confirming: null } } }
    : { ...session, panel: editingOf(disk) };
}

function open(id: string | null, history: string[]): NoteSession {
  return {
    selectedId: id,
    history,
    panel: id === null ? { kind: 'empty' } : { kind: 'loading', id },
    pending: null,
  };
}

function apply(session: NoteSession, navigation: Navigation): NoteSession {
  const { selectedId, history, panel } = session;
  switch (navigation.kind) {
    case 'view':
      return {
        ...session,
        panel: panel.kind === 'editing' ? { kind: 'viewing', note: panel.note } : panel,
        pending: null,
      };
    case 'back': {
      const previous = history.at(-1);
      if (previous !== undefined) {
        return open(previous, history.slice(0, -1));
      }
      return selectedId === null ? { ...session, pending: null } : open(null, []);
    }
    case 'open':
      if (navigation.id === selectedId) {
        return { ...session, pending: null };
      }
      return open(navigation.id, selectedId === null ? history : [...history, selectedId]);
    default: {
      const unexpected: never = navigation;
      return unexpected;
    }
  }
}

export function noteSession(session: NoteSession, action: NoteAction): NoteSession {
  const { panel } = session;
  switch (action.type) {
    case 'navigate':
      return isDirty(panel)
        ? { ...session, pending: action.navigation }
        : apply(session, action.navigation);
    case 'loaded':
      if (panel.kind !== 'loading' || panel.id !== action.id) {
        return session;
      }
      return {
        ...session,
        panel: action.result.ok
          ? { kind: 'viewing', note: action.result.note }
          : { kind: 'failed', id: action.id, message: action.result.message },
      };
    case 'edit':
      if (panel.kind !== 'viewing' || panel.note.readOnly !== null) {
        return session;
      }
      return {
        ...session,
        panel: {
          kind: 'editing',
          note: panel.note,
          text: editableText(panel.note),
          saving: false,
          error: null,
        },
      };
    case 'created': {
      const navigation: Navigation = { kind: 'open', id: action.note.id };
      if (isDirty(panel)) {
        return { ...session, pending: navigation };
      }
      const { selectedId, history } = session;
      return {
        selectedId: action.note.id,
        history: selectedId === null ? history : [...history, selectedId],
        panel:
          action.note.readOnly === null
            ? editingOf(action.note)
            : { kind: 'viewing', note: action.note },
        pending: null,
      };
    }
    case 'removed': {
      const gone = new Set(action.ids);
      const history = session.history.filter((id) => !gone.has(id));
      const pending =
        session.pending?.kind === 'open' &&
        session.pending.id !== null &&
        gone.has(session.pending.id)
          ? null
          : session.pending;
      return session.selectedId !== null && gone.has(session.selectedId)
        ? { selectedId: null, history, panel: { kind: 'empty' }, pending: null }
        : { ...session, history, pending };
    }
    case 'renamed': {
      const moved = (id: string) => (id === action.from ? action.note.id : id);
      const pending =
        session.pending?.kind === 'open' && session.pending.id !== null
          ? { ...session.pending, id: moved(session.pending.id) }
          : session.pending;
      const history = session.history.map(moved);
      if (session.selectedId !== action.from) {
        return { ...session, history, pending };
      }
      return {
        selectedId: action.note.id,
        history,
        pending,
        panel:
          panel.kind === 'editing' && !isDirty(panel)
            ? { ...panel, note: action.note, text: editableText(action.note) }
            : { kind: 'viewing', note: action.note },
      };
    }
    case 'refreshed':
      return panel.kind === 'viewing' && panel.note.id === action.note.id
        ? { ...session, panel: { kind: 'viewing', note: action.note } }
        : session;
    case 'change':
      return panel.kind === 'editing'
        ? { ...session, panel: { ...panel, text: action.text } }
        : session;
    case 'saveStarted':
      return panel.kind === 'editing'
        ? { ...session, panel: { ...panel, saving: true, error: null } }
        : session;
    case 'saved': {
      if (panel.kind !== 'editing') {
        return session;
      }
      if (session.pending !== null) {
        return apply({ ...session, panel: editingOf(action.note) }, session.pending);
      }
      return {
        ...session,
        panel:
          action.view === true ? { kind: 'viewing', note: action.note } : editingOf(action.note),
      };
    }
    case 'saveFailed':
      if (panel.kind !== 'editing') {
        return session;
      }
      return {
        ...session,
        panel: {
          ...panel,
          note:
            action.baseline === undefined
              ? panel.note
              : { ...panel.note, baseline: action.baseline },
          saving: false,
          error: action.message,
        },
        pending: null,
      };
    case 'discard':
      return session.pending === null ? session : apply(session, session.pending);
    case 'diskChanged':
      return onDisk(session, action.id, action.note);
    case 'confirm':
      return panel.kind === 'editing' && panel.conflict?.kind === 'changed'
        ? {
            ...session,
            panel: { ...panel, conflict: { ...panel.conflict, confirming: action.choice } },
          }
        : session;
    case 'reload':
      return panel.kind === 'editing' &&
        panel.conflict?.kind === 'changed' &&
        panel.conflict.confirming === 'reload'
        ? { ...session, panel: editingOf(panel.conflict.disk) }
        : session;
    case 'keepEditing':
      return { ...session, pending: null };
    default: {
      const unexpected: never = action;
      return unexpected;
    }
  }
}
