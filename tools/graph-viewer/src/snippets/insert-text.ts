export type InsertionKind = 'undoable' | 'fallback';

/**
 * Replaces [start, end) of the textarea with `text` as one native editing step.
 *
 * `document.execCommand('insertText')` is deprecated, but Chromium (Electron 45) still implements it and it is the
 * only way to change a textarea from script while keeping the browser's undo / redo history. If it is missing or
 * refuses, `setRangeText` is used instead: the text and the input event are the same, but that change is not
 * recorded in the undo history, so the caller is told which path was taken.
 */
export function replaceText(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number,
  text: string,
): InsertionKind {
  textarea.focus();
  textarea.setSelectionRange(start, end);
  const done =
    typeof document.execCommand === 'function' && document.execCommand('insertText', false, text);
  if (done && textarea.value.slice(start, start + text.length) === text) {
    return 'undoable';
  }
  textarea.setRangeText(text, start, end, 'end');
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  return 'fallback';
}
