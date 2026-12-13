import { afterEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { TagIndex } from '../../src/graph/tag-relations.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { BlockNode } from '../../src/markdown/ast.js';
import { LineCursor } from '../../src/markdown/line-cursor.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { LinkResolver } from '../../src/resolver/link-resolver.js';

afterEach(() => {
  vi.restoreAllMocks();
});

function note(name: string, content: string) {
  return parseNote({ relativePath: `${name}.md`, fileName: `${name}.md`, content });
}

function ring(size: number): KnowledgeGraph {
  return new KnowledgeGraph(
    Array.from({ length: size }, (_, i) =>
      note(`N${i}`, `---\ntags: [t${i % 7}]\n---\n[[N${(i + 1) % size}]]`),
    ),
  );
}

function textOnlyChange(graph: KnowledgeGraph): { targetKeys: number; tagSets: number } {
  const targetKey = vi.spyOn(LinkResolver.prototype, 'targetKey');
  const tagSet = vi.spyOn(TagIndex.prototype, 'set');
  const tagRemove = vi.spyOn(TagIndex.prototype, 'remove');
  graph.apply([note('N0', '---\ntags: [t0]\n---\n[[N1]] and more text')], []);
  const counts = {
    targetKeys: targetKey.mock.calls.length,
    tagSets: tagSet.mock.calls.length + tagRemove.mock.calls.length,
  };
  vi.restoreAllMocks();
  return counts;
}

describe('incremental update work does not grow with unrelated notes (AC-11.5, AC-11.8, design 4.5, 4.8)', () => {
  it('normalizes only the link keys of the changed note after a text-only change, in a vault of 300 or 3,000 notes', () => {
    const small = ring(300);
    const large = ring(3000);

    const smallWork = textOnlyChange(small);
    const largeWork = textOnlyChange(large);

    expect(smallWork.targetKeys).toBeLessThanOrEqual(4);
    expect(largeWork.targetKeys).toBe(smallWork.targetKeys);
    expect(large.links().filter(({ occurrence }) => occurrence.source === 'N0.md')).toHaveLength(1);
    expect(
      large.links().find(({ occurrence }) => occurrence.source === 'N0.md')?.link,
    ).toMatchObject({
      status: 'resolved',
      target: 'N1.md',
    });
  });

  it('updates the tag index only for the changed note: set and its internal remove, whatever the vault size', () => {
    const small = textOnlyChange(ring(300)).tagSets;

    expect(small).toBeLessThanOrEqual(2);
    expect(textOnlyChange(ring(3000)).tagSets).toBe(small);
  });
});

describe('parser work for documented bounds (design 4.2)', () => {
  function terminatorSearches(source: string): { searches: number; blocks: BlockNode[] } {
    const terminators = new Set(['>', '-->', '?>', ']]>']);
    const indexOf = vi.spyOn(String.prototype, 'indexOf');
    const lastIndexOf = vi.spyOn(String.prototype, 'lastIndexOf');
    const blocks = parseMarkdown(source).children;
    const searches = [...indexOf.mock.calls, ...lastIndexOf.mock.calls].filter(([needle]) =>
      terminators.has(String(needle)),
    ).length;
    vi.restoreAllMocks();
    return { searches, blocks };
  }

  it('looks for the end of an unclosed HTML construct once per kind, not once per "<"', () => {
    for (const unit of ['<', 'x <a ', '<!-- ', '<? ', '<![CDATA[ ']) {
      const small = terminatorSearches(`p ${unit.repeat(2000)}`);
      const large = terminatorSearches(`p ${unit.repeat(8000)}`);

      expect([unit, small.searches <= 5]).toEqual([unit, true]);
      expect([unit, large.searches]).toEqual([unit, small.searches]);
      expect(large.blocks.map((block) => block.type)).toEqual(['paragraph']);
    }
  });

  it('reads the tail of a thematic-break line once, not once per nested list level', () => {
    const charAt = (tail: number) => {
      const spy = vi.spyOn(LineCursor.prototype, 'charAt');
      const blocks = parseMarkdown(`${'- '.repeat(100)}${'* '.repeat(tail)}`).children;
      const calls = spy.mock.calls.length;
      vi.restoreAllMocks();
      let inner: BlockNode | undefined = blocks[0];
      let depth = 0;
      while (inner?.type === 'list') {
        depth += 1;
        inner = inner.children[0]?.children[0];
      }
      return { calls, depth, innermost: inner?.type };
    };

    const short = charAt(500);
    const long = charAt(1000);

    expect([short.depth, short.innermost]).toEqual([100, 'thematicBreak']);
    expect([long.depth, long.innermost]).toEqual([100, 'thematicBreak']);
    expect(long.calls - short.calls).toBeLessThan(10 * 1000);
  });
});
