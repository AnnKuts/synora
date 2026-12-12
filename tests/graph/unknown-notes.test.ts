import { describe, expect, it } from 'vitest';
import { GraphAnalysis } from '../../src/graph/graph-analysis.js';
import { UnknownNoteError } from '../../src/graph/errors.js';
import { GraphModel } from '../../src/graph/graph-model.js';

function analysis(): GraphAnalysis {
  const graph = new GraphModel<null>();
  graph.addNote('A.md', null);
  return new GraphAnalysis(graph);
}

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (caught) {
    return caught;
  }
  return null;
}

describe('findShortestPath names the unknown note (AC-07.*; README error rule)', () => {
  it('names the start note when both notes are unknown', () => {
    expect(errorOf(() => analysis().findShortestPath('Start.md', 'End.md'))).toEqual(
      new UnknownNoteError('Start.md'),
    );
  });

  it('names the one note that is unknown', () => {
    expect(errorOf(() => analysis().findShortestPath('Start.md', 'A.md'))).toEqual(
      new UnknownNoteError('Start.md'),
    );
    expect(errorOf(() => analysis().findShortestPath('A.md', 'End.md'))).toEqual(
      new UnknownNoteError('End.md'),
    );
  });
});
