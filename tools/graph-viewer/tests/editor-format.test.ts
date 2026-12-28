import { describe, expect, it } from 'vitest';
import { type Format, formatEdit, formatForShortcut, toggleTaskAt } from '../src/editor/format.js';

function apply(text: string, start: number, end: number, format: Format) {
  const edit = formatEdit(text, start, end, format);
  const result = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  return {
    result,
    selected: result.slice(edit.selectionStart, edit.selectionEnd),
    caret: edit.selectionStart,
  };
}

describe('inline formatting of the selection', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(apply('a word b', 2, 6, 'bold')).toEqual({
      result: 'a **word** b',
      selected: 'word',
      caret: 4,
    });
    expect(apply('a word b', 2, 6, 'italic').result).toBe('a _word_ b');
    expect(apply('a word b', 2, 6, 'strike').result).toBe('a ~~word~~ b');
    expect(apply('a word b', 2, 6, 'highlight').result).toBe('a ==word== b');
    expect(apply('a word b', 2, 6, 'code').result).toBe('a `word` b');
  });

  it('removes the markers again, around or inside the selection', () => {
    expect(apply('a **word** b', 4, 8, 'bold')).toEqual({
      result: 'a word b',
      selected: 'word',
      caret: 2,
    });
    expect(apply('a **word** b', 2, 10, 'bold')).toEqual({
      result: 'a word b',
      selected: 'word',
      caret: 2,
    });
  });

  it('puts the caret between new markers when nothing is selected', () => {
    expect(apply('ab', 1, 1, 'bold')).toEqual({ result: 'a****b', selected: '', caret: 3 });
  });

  it('leaves wiki links, tags and frontmatter in the selection untouched', () => {
    const text = '---\ntags: [x]\n---\nsee [[Note|label]] #tag';
    const start = text.indexOf('[[');
    expect(apply(text, start, text.length, 'bold').result).toBe(
      '---\ntags: [x]\n---\nsee **[[Note|label]] #tag**',
    );
  });
});

describe('line formatting of the lines in the selection', () => {
  it('adds a prefix to each non-empty line and numbers a numbered list', () => {
    expect(apply('one\ntwo\n\nthree', 0, 14, 'bullet').result).toBe('- one\n- two\n\n- three');
    expect(apply('one\ntwo', 0, 7, 'numbered').result).toBe('1. one\n2. two');
    expect(apply('one\ntwo', 0, 7, 'task').result).toBe('- [ ] one\n- [ ] two');
    expect(apply('one', 1, 1, 'quote').result).toBe('> one');
    expect(apply('Title', 0, 0, 'heading').result).toBe('# Title');
  });

  it('removes the prefix when every line has it, and replaces another list prefix', () => {
    expect(apply('- one\n- two', 0, 11, 'bullet').result).toBe('one\ntwo');
    expect(apply('# Title', 3, 3, 'heading').result).toBe('Title');
    expect(apply('- one', 0, 5, 'numbered').result).toBe('1. one');
    expect(apply('- [ ] one', 0, 9, 'bullet').result).toBe('- one');
  });

  it('changes only the lines the selection touches', () => {
    expect(apply('a\nb\nc', 2, 3, 'quote').result).toBe('a\n> b\nc');
  });

  it('keeps the caret on the same character of a single line', () => {
    const { result, caret } = apply('hello', 2, 2, 'bullet');
    expect([result, caret]).toEqual(['- hello', 4]);
  });

  it('fences the selected lines as a code block', () => {
    expect(apply('a\nx = 1\nb', 2, 7, 'codeBlock').result).toBe('a\n```\nx = 1\n```\nb');
    expect(apply('', 0, 0, 'codeBlock').result).toBe('```\n```');
  });
});

describe('shortcuts and checkboxes', () => {
  const key = (k: string, shift = false) => ({
    key: k,
    metaKey: true,
    ctrlKey: false,
    shiftKey: shift,
    altKey: false,
  });

  it('maps the documented shortcuts and ignores the save and snippet keys', () => {
    expect(formatForShortcut(key('b'))).toBe('bold');
    expect(formatForShortcut(key('i'))).toBe('italic');
    expect(formatForShortcut(key('e'))).toBe('code');
    expect(formatForShortcut(key('X', true))).toBe('strike');
    expect(formatForShortcut(key('H', true))).toBe('highlight');
    expect(formatForShortcut(key('*', true))).toBe('bullet');
    expect(formatForShortcut(key('s'))).toBeNull();
    expect(formatForShortcut(key('P', true))).toBeNull();
    expect(formatForShortcut({ ...key('b'), metaKey: false })).toBeNull();
  });

  it('toggles exactly one checkbox character at the task span and nothing else (MD-04b.2)', () => {
    const text = 'x\n- [ ] one\n  * [x] two\n- not a task\n> 1. [X] q\r\n';
    expect(toggleTaskAt(text, { start: 4, end: 7 })).toBe(
      'x\n- [x] one\n  * [x] two\n- not a task\n> 1. [X] q\r\n',
    );
    expect(toggleTaskAt(text, { start: 16, end: 19 })).toBe(
      'x\n- [ ] one\n  * [ ] two\n- not a task\n> 1. [X] q\r\n',
    );
    expect(toggleTaskAt(text, { start: 42, end: 45 })).toBe(
      'x\n- [ ] one\n  * [x] two\n- not a task\n> 1. [ ] q\r\n',
    );
    expect(toggleTaskAt(text, { start: 26, end: 29 })).toBeNull();
    expect(toggleTaskAt(text, { start: 3, end: 6 })).toBeNull();
    expect(toggleTaskAt(text, { start: 4, end: 8 })).toBeNull();
    expect(toggleTaskAt('[y]', { start: 0, end: 3 })).toBeNull();
  });
});
