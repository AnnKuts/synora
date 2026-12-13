// PageRank by power iteration with uniform redistribution of dangling rank: S. Brin, L. Page, "The
// anatomy of a large-scale hypertextual web search engine", 1998.
import type { NoteId } from '../types/index.js';
import type { Adjacency } from './cycle-analysis.js';

export interface PageRankOptions {
  damping?: number;
  tolerance?: number;
  maxIterations?: number;
}

export interface NoteRank {
  noteId: NoteId;
  rank: number;
}

export interface PageRankResult {
  ranks: NoteRank[];
  iterations: number;
  converged: boolean;
}

export const PAGE_RANK_DEFAULTS = { damping: 0.85, tolerance: 1e-10, maxIterations: 100 } as const;

export function pageRank(adjacency: Adjacency, options: PageRankOptions = {}): PageRankResult {
  const { damping, tolerance, maxIterations } = { ...PAGE_RANK_DEFAULTS, ...options };
  if (!(damping >= 0 && damping <= 1)) {
    throw new RangeError(`PageRank damping must be between 0 and 1, got ${damping}`);
  }
  if (!(tolerance > 0 && Number.isFinite(tolerance))) {
    throw new RangeError(`PageRank tolerance must be a positive number, got ${tolerance}`);
  }
  if (!(Number.isInteger(maxIterations) && maxIterations >= 1)) {
    throw new RangeError(`PageRank maxIterations must be a positive integer, got ${maxIterations}`);
  }
  const ids = [...adjacency.keys()];
  const count = ids.length;
  if (count === 0) {
    return { ranks: [], iterations: 0, converged: true };
  }
  const position = new Map(ids.map((id, index) => [id, index]));
  const targets = ids.map((id) =>
    (adjacency.get(id) ?? []).map((target) => position.get(target) as number),
  );
  let ranks = new Array<number>(count).fill(1 / count);
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const dangling = ranks.reduce(
      (sum, rank, index) => (targets[index]?.length === 0 ? sum + rank : sum),
      0,
    );
    const next = new Array<number>(count).fill((1 - damping + damping * dangling) / count);
    for (const [index, out] of targets.entries()) {
      if (out.length === 0) {
        continue;
      }
      const share = (damping * (ranks[index] as number)) / out.length;
      for (const target of out) {
        next[target] = (next[target] as number) + share;
      }
    }
    const change = next.reduce(
      (sum, rank, index) => sum + Math.abs(rank - (ranks[index] as number)),
      0,
    );
    ranks = next;
    if (change < tolerance) {
      return { ranks: ranksOf(ids, ranks), iterations: iteration, converged: true };
    }
  }
  return { ranks: ranksOf(ids, ranks), iterations: maxIterations, converged: false };
}

function ranksOf(ids: readonly NoteId[], ranks: readonly number[]): NoteRank[] {
  return ids.map((noteId, index) => ({ noteId, rank: ranks[index] as number }));
}
