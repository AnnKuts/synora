import MarkdownIt from 'markdown-it';
import markPlugin from 'markdown-it-mark';

export type FormattedNode =
  | { type: 'text'; value: string }
  | { type: 'slot'; index: number }
  | { type: 'strong' | 'em' | 's' | 'mark'; children: FormattedNode[] };

type Wrapper = Extract<FormattedNode, { children: FormattedNode[] }>['type'];

const WRAPPERS = new Set<string>(['strong', 'em', 's', 'mark']);
const SLOT_BASE = 0xe000;
const SLOT_LIMIT = 0xf8ff;

const markdown = new MarkdownIt('zero', { html: false, linkify: false, typographer: false })
  .enable(['emphasis', 'strikethrough'])
  .use(markPlugin);

export function isSlotCharacter(char: string): boolean {
  const code = char.charCodeAt(0);
  return code >= SLOT_BASE && code <= SLOT_LIMIT;
}

export function slotCharacter(index: number): string | null {
  const code = SLOT_BASE + index;
  return code > SLOT_LIMIT ? null : String.fromCharCode(code);
}

function splitSlots(value: string, into: FormattedNode[]): void {
  let text = '';
  for (const char of value) {
    if (char.length === 1 && isSlotCharacter(char)) {
      if (text !== '') {
        into.push({ type: 'text', value: text });
        text = '';
      }
      into.push({ type: 'slot', index: char.charCodeAt(0) - SLOT_BASE });
    } else {
      text += char;
    }
  }
  if (text !== '') {
    into.push({ type: 'text', value: text });
  }
}

export function formatInline(run: string): FormattedNode[] {
  const root: FormattedNode[] = [];
  const stack: Array<{ type: Wrapper; children: FormattedNode[] }> = [];
  const current = () => stack.at(-1)?.children ?? root;
  const tokens = markdown.parseInline(run, {})[0]?.children ?? [];
  for (const token of tokens) {
    if (token.nesting === 1 && WRAPPERS.has(token.tag)) {
      stack.push({ type: token.tag as Wrapper, children: [] });
    } else if (token.nesting === -1 && WRAPPERS.has(token.tag)) {
      const done = stack.pop();
      if (done !== undefined) {
        current().push(done);
      }
    } else {
      splitSlots(token.content, current());
    }
  }
  for (let open = stack.pop(); open !== undefined; open = stack.pop()) {
    current().push(open);
  }
  return root;
}
