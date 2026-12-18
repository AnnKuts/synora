export interface ExplorerShortcutInput {
  key: string;
  metaOrCtrl: boolean;
  shift: boolean;
  alt: boolean;
  defaultPrevented: boolean;
  isComposing: boolean;
  inTextField: boolean;
  hasTextSelection: boolean;
  blocked: boolean;
  canDuplicate: boolean;
  activeNoteId: string | null;
  selectedFolder: string | null;
  copiedNoteId: string | null;
}

export type ExplorerShortcutAction =
  | { kind: 'copy'; id: string }
  | { kind: 'paste'; id: string; folder: string }
  | { kind: 'duplicate'; id: string };

export function reconcileClipboard(
  copiedNoteId: string | null,
  noteIds: ReadonlyMap<string, unknown> | ReadonlySet<string>,
): string | null {
  return copiedNoteId !== null && noteIds.has(copiedNoteId) ? copiedNoteId : null;
}

export function renameClipboard(
  copiedNoteId: string | null,
  from: string,
  to: string,
): string | null {
  return copiedNoteId === from ? to : copiedNoteId;
}

export function resolveExplorerShortcut(
  input: ExplorerShortcutInput,
): ExplorerShortcutAction | null {
  if (
    input.defaultPrevented ||
    input.isComposing ||
    input.inTextField ||
    input.blocked ||
    !input.canDuplicate ||
    !input.metaOrCtrl ||
    input.shift ||
    input.alt
  ) {
    return null;
  }
  const key = input.key.toLowerCase();
  if (key === 'c') {
    if (input.hasTextSelection || input.selectedFolder !== null || input.activeNoteId === null) {
      return null;
    }
    return { kind: 'copy', id: input.activeNoteId };
  }
  if (key === 'v') {
    if (input.copiedNoteId === null) {
      return null;
    }
    return { kind: 'paste', id: input.copiedNoteId, folder: input.selectedFolder ?? '' };
  }
  if (key === 'd') {
    if (input.selectedFolder !== null || input.activeNoteId === null) {
      return null;
    }
    return { kind: 'duplicate', id: input.activeNoteId };
  }
  return null;
}
