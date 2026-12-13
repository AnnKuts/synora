export type InsertionKind = 'undoable' | 'fallback';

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
