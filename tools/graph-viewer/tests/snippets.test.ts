import { describe, expect, it } from 'vitest';
import { parseNote } from '../../../src/knowledge/knowledge-parser.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import {
  abbreviationBefore,
  hasFrontmatter,
  insideCode,
  refusal,
  slashOpensMenu,
} from '../src/snippets/context.js';
import { SNIPPETS, type Snippet, snippetByAbbreviation } from '../src/snippets/definitions.js';
import { filterSnippets } from '../src/snippets/menu.js';
import {
  applyEdit,
  currentStop,
  nextStop,
  previousStop,
  startSession,
  textEdit,
} from '../src/snippets/session.js';
import { expandTemplate } from '../src/snippets/template.js';

const snippet = (abbreviation: string): Snippet => {
  const found = snippetByAbbreviation(abbreviation);
  if (found === undefined) throw new Error(abbreviation);
  return found;
};

describe('snippet definitions (x7)', () => {
  it('has exactly the eighteen agreed snippets with distinct abbreviations (D-116)', () => {
    expect(SNIPPETS.map((s) => s.abbreviation)).toEqual([
      ';note',
      ';meta',
      ';link',
      ';todo',
      ';code',
      ';callout',
      ';table',
      ';img',
      ';url',
      ';alias',
      ';anchor',
      ';mark',
      ';comment',
      ';hidden',
      ';quote',
      ';hr',
      ';ol',
      ';h',
    ]);
    expect(new Set(SNIPPETS.map((s) => s.abbreviation)).size).toBe(18);
    expect(new Set(SNIPPETS.map((s) => s.id)).size).toBe(18);
  });

  it('hints at quoting in the aliases and tags stops of the frontmatter snippets', () => {
    for (const abbreviation of [';note', ';meta']) {
      expect(snippet(abbreviation).hints?.[3]).toMatch(/Quote numbers.*"67"/);
      expect(snippet(abbreviation).hints?.[2]).toBe(snippet(abbreviation).hints?.[3]);
    }
  });
});

describe('template expansion', () => {
  it('turns ;note into the frontmatter and heading with ordered stops and a final position', () => {
    const { text, stops } = expandTemplate(snippet(';note').body);
    const at = (index: number) => {
      const stop = stops.find((s) => s.index === index);
      return stop === undefined ? null : text.slice(stop.start, stop.end);
    };

    expect(text).toBe('---\ntitle: "Note title"\naliases: []\ntags: []\n---\n\n# Note title\n\n');
    expect(stops.map((s) => s.index)).toEqual([1, 2, 3, 4, 0]);
    expect([at(1), at(2), at(3), at(4), at(0)]).toEqual(['Note title', '', '', 'Note title', '']);
    expect(
      text.slice(stops[1]?.start, stops[1]?.start === undefined ? 0 : stops[1].start + 1),
    ).toBe(']');
    expect(stops.at(-1)?.start).toBe(text.length);
  });

  it('adds a final position at the end when the body has none and keeps a lone $', () => {
    expect(expandTemplate('cost $ ${1:x}')).toEqual({
      text: 'cost $ x',
      stops: [
        { index: 1, start: 7, end: 8 },
        { index: 0, start: 8, end: 8 },
      ],
    });
  });

  it('never produces CR characters', () => {
    for (const { body } of SNIPPETS) {
      expect(expandTemplate(body).text).not.toContain('\r');
    }
  });
});

describe('contexts', () => {
  it('finds an abbreviation at the line start or after whitespace, not inside a word', () => {
    expect(abbreviationBefore(';link', 5)).toEqual({ abbreviation: ';link', start: 0, end: 5 });
    expect(abbreviationBefore('see ;link', 9)).toEqual({ abbreviation: ';link', start: 4, end: 9 });
    expect(abbreviationBefore('a\n\t;todo', 8)).toEqual({
      abbreviation: ';todo',
      start: 3,
      end: 8,
    });
    expect(abbreviationBefore('foo;link', 8)).toBeNull();
    expect(abbreviationBefore('see ;link more', 9)).toEqual({
      abbreviation: ';link',
      start: 4,
      end: 9,
    });
    expect(abbreviationBefore('see ;link more', 14)).toBeNull();
  });

  it('opens the menu for a slash at the line start or after whitespace, outside code', () => {
    expect(slashOpensMenu('/', 1)).toBe(true);
    expect(slashOpensMenu('text /', 6)).toBe(true);
    expect(slashOpensMenu('a\n/', 3)).toBe(true);
    expect(slashOpensMenu('a/', 2)).toBe(false);
    expect(slashOpensMenu('see `x /', 8)).toBe(false);
    expect(slashOpensMenu('```\n/', 5)).toBe(false);
    expect(slashOpensMenu('```\ncode\n```\n/', 14)).toBe(true);
  });

  it('knows fenced blocks, including fence kind and length, and inline code', () => {
    expect(insideCode('~~~\n```\nx', 9)).toBe(true);
    expect(insideCode('````\n```\nx', 10)).toBe(true);
    expect(insideCode('````\n````\nx', 11)).toBe(false);
    expect(insideCode('a `b` c', 7)).toBe(false);
    expect(insideCode('a `b', 4)).toBe(true);
  });

  it('detects frontmatter only as a --- line at the very start', () => {
    expect(hasFrontmatter('---\ntitle: a\n---\n')).toBe(true);
    expect(hasFrontmatter('--- \r\n')).toBe(true);
    expect(hasFrontmatter('\n---\n')).toBe(false);
    expect(hasFrontmatter('text\n---\n')).toBe(false);
  });

  it('allows ;note only in an otherwise empty note', () => {
    expect(refusal(snippet(';note'), ';note', 0, 5)).toBeNull();
    expect(refusal(snippet(';note'), '  \n;note\n', 3, 8)).toBeNull();
    expect(refusal(snippet(';note'), 'text\n;note', 5, 10)).toBe('Only for an empty note.');
  });

  it('allows ;meta only at offset 0 of a note without frontmatter, never a second block', () => {
    expect(refusal(snippet(';meta'), ';meta\n# Body', 0, 5)).toBeNull();
    expect(refusal(snippet(';meta'), '# Body\n;meta', 7, 12)).toBe(
      'Only at the very start of the note.',
    );
    expect(refusal(snippet(';meta'), ';meta---\na: 1\n---\n', 0, 5)).toBe(
      'The note already has frontmatter.',
    );
  });

  it('allows line snippets only at a line start, inline ones anywhere, nothing inside code', () => {
    expect(refusal(snippet(';todo'), 'a\n;todo', 2, 7)).toBeNull();
    expect(refusal(snippet(';todo'), 'a ;todo', 2, 7)).toBe('Only at the start of a line.');
    expect(refusal(snippet(';link'), 'a ;link', 2, 7)).toBeNull();
    expect(refusal(snippet(';link'), '```\n;link', 4, 9)).toBe(
      'Snippets are not inserted inside code.',
    );
  });
});

describe('tab-stop session', () => {
  const { text, stops } = expandTemplate('A ${1:one} B ${2:two} C$0');
  const offset = 10;

  it('moves forward and back and ends on the final position', () => {
    const session = startSession(stops, offset);
    expect(currentStop(session)).toEqual({ index: 1, start: 12, end: 15 });

    const second = nextStop(session);
    expect(second.stop).toEqual({ index: 2, start: 18, end: 21 });
    expect(previousStop(second.session ?? session).stop).toEqual({ index: 1, start: 12, end: 15 });

    const last = nextStop(second.session ?? session);
    expect(last.session).toBeNull();
    expect(last.stop).toEqual({ index: 0, start: offset + text.length, end: offset + text.length });
  });

  it('shifts the later stops when the current stop grows or shrinks', () => {
    const session = startSession(stops, offset);
    const longer = applyEdit(session, { start: 12, end: 15, inserted: 5 });
    expect(longer?.stops.map((s) => [s.start, s.end])).toEqual([
      [12, 17],
      [20, 23],
      [offset + text.length + 2, offset + text.length + 2],
    ]);
    const shorter = applyEdit(longer ?? session, { start: 12, end: 17, inserted: 1 });
    expect(shorter?.stops[1]).toEqual({ index: 2, start: 16, end: 19 });
  });

  it('grows an empty stop when typing at its position', () => {
    const empty = startSession(expandTemplate('tags: [${1}]$0').stops, 0);
    expect(applyEdit(empty, { start: 7, end: 7, inserted: 3 })?.stops[0]).toEqual({
      index: 1,
      start: 7,
      end: 10,
    });
  });

  it('ends the session on an edit outside the current stop', () => {
    const session = startSession(stops, offset);
    expect(applyEdit(session, { start: 0, end: 0, inserted: 1 })).toBeNull();
    expect(applyEdit(session, { start: 14, end: 19, inserted: 0 })).toBeNull();
  });

  it('computes the single edited range between two texts', () => {
    expect(textEdit('abcdef', 'abXYef')).toEqual({ start: 2, end: 4, inserted: 2 });
    expect(textEdit('aaa', 'aaaa')).toEqual({ start: 3, end: 3, inserted: 1 });
    expect(textEdit('abc', 'ac')).toEqual({ start: 1, end: 2, inserted: 0 });
  });
});

describe('menu filtering', () => {
  it('filters by name, description or abbreviation, ignoring case and a leading ; or /', () => {
    expect(filterSnippets(SNIPPETS, 'CODE').map((s) => s.id)).toEqual(['code']);
    expect(filterSnippets(SNIPPETS, ';tod').map((s) => s.id)).toEqual(['todo']);
    expect(filterSnippets(SNIPPETS, 'frontmatter').map((s) => s.id)).toEqual(['note', 'meta']);
    expect(filterSnippets(SNIPPETS, '')).toHaveLength(18);
    expect(filterSnippets(SNIPPETS, 'zzz')).toEqual([]);
  });
});

describe('expanded snippets against the engine parser', () => {
  const note = (content: string) => parseNote({ relativePath: 'N.md', fileName: 'N.md', content });

  it(';note and ;meta give valid frontmatter: title kept, empty lists, no diagnostics', () => {
    for (const abbreviation of [';note', ';meta']) {
      const parsed = note(expandTemplate(snippet(abbreviation).body).text + 'Body');
      expect(parsed).toMatchObject({ title: 'Note title', aliases: [], tags: [], diagnostics: [] });
    }
  });

  it('filled stops with quoted items stay valid; an unquoted number makes the engine ignore the list', () => {
    const filled = '---\ntitle: "A"\naliases: ["B"]\ntags: ["draft", "67"]\n---\n';
    const bare = '---\ntitle: "A"\naliases: []\ntags: [draft, 67]\n---\n';

    expect(note(filled)).toMatchObject({ aliases: ['B'], tags: ['draft', '67'], diagnostics: [] });
    expect(note(bare).tags).toEqual([]);
    expect(note(bare).diagnostics.map((d) => d.kind)).toEqual(['invalid-field-type']);
  });

  it(';link gives one wiki link, ;callout a callout, ;code a fenced block, ;todo two list items', () => {
    const body = (abbreviation: string) => expandTemplate(snippet(abbreviation).body).text;

    expect(note(`See ${body(';link')}`).wikiLinks.map((l) => l.raw)).toEqual(['[[Note]]']);
    expect(parseMarkdown(body(';callout')).children[0]).toMatchObject({
      type: 'callout',
      calloutType: 'note',
    });
    expect(parseMarkdown(body(';code')).children[0]).toMatchObject({
      type: 'codeBlock',
      fenced: true,
      value: 'code\n',
    });
    const list = parseMarkdown(body(';todo')).children[0];
    expect(list).toMatchObject({ type: 'list', ordered: false });
    expect(list?.type === 'list' ? list.children : []).toHaveLength(2);
  });
});
