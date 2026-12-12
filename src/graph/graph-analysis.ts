import { compareNoteIds } from '../notes/note-id.js';
import type { NoteId } from '../types/index.js';
import { elementaryCycles, stronglyConnectedComponents } from './cycle-analysis.js';
import { type PageRankOptions, type PageRankResult, pageRank } from './page-rank.js';
import { UnknownNoteError } from './errors.js';
import type { GraphModel } from './graph-model.js';

interface DfsFrame {
  id: NoteId;
  targets: NoteId[];
  next: number;
}

export class GraphAnalysis {
  constructor(private readonly graph: GraphModel<unknown>) {}

  findShortestPath(from: NoteId, to: NoteId): NoteId[] | null {
    if (!this.graph.hasNote(from)) {
      throw new UnknownNoteError(from);
    }
    if (!this.graph.hasNote(to)) {
      throw new UnknownNoteError(to);
    }
    if (from === to) {
      return [from];
    }
    const previous = new Map<NoteId, NoteId>([[from, from]]);
    const queue: NoteId[] = [from];
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head] as NoteId;
      for (const target of this.graph.getOutgoing(current)) {
        if (previous.has(target)) {
          continue;
        }
        previous.set(target, current);
        if (target === to) {
          return this.tracePath(previous, from, to);
        }
        queue.push(target);
      }
    }
    return null;
  }

  getIsolatedNotes(): NoteId[] {
    return this.orderedIds().filter((id) => {
      const { inDegree, outDegree } = this.graph.getDegree(id);
      return inDegree === 0 && outDegree === 0;
    });
  }

  getWeaklyConnectedComponents(): NoteId[][] {
    const ids = this.orderedIds();
    const componentOf = new Map<NoteId, number>();
    let componentCount = 0;
    for (const start of ids) {
      if (componentOf.has(start)) {
        continue;
      }
      const component = componentCount++;
      componentOf.set(start, component);
      const queue: NoteId[] = [start];
      for (let head = 0; head < queue.length; head++) {
        const current = queue[head] as NoteId;
        const neighbours = [...this.graph.getOutgoing(current), ...this.graph.getIncoming(current)];
        for (const neighbour of neighbours) {
          if (!componentOf.has(neighbour)) {
            componentOf.set(neighbour, component);
            queue.push(neighbour);
          }
        }
      }
    }
    const components: NoteId[][] = Array.from({ length: componentCount }, () => []);
    for (const id of ids) {
      components[componentOf.get(id) as number]?.push(id);
    }
    return components;
  }

  findCycle(): NoteId[] | null {
    const finished = new Set<NoteId>();
    for (const root of this.graph.getNoteIds()) {
      if (finished.has(root)) {
        continue;
      }
      const cycle = this.searchCycleFrom(root, finished);
      if (cycle !== null) {
        return cycle;
      }
    }
    return null;
  }

  getStronglyConnectedComponents(): NoteId[][] {
    return stronglyConnectedComponents(this.adjacency());
  }

  iterateElementaryCycles(): Generator<NoteId[], void, undefined> {
    return elementaryCycles(this.adjacency());
  }

  getPageRank(options?: PageRankOptions): PageRankResult {
    return pageRank(this.adjacency(), options);
  }

  private adjacency(): Map<NoteId, NoteId[]> {
    return new Map(
      [...this.graph.getNoteIds()]
        .sort(compareNoteIds)
        .map((id) => [id, this.graph.getOutgoing(id).sort(compareNoteIds)]),
    );
  }

  private orderedIds(): NoteId[] {
    return this.graph.getNoteIds().sort(compareNoteIds);
  }

  private searchCycleFrom(root: NoteId, finished: Set<NoteId>): NoteId[] | null {
    const path: NoteId[] = [];
    const positionOnPath = new Map<NoteId, number>();
    const stack: DfsFrame[] = [];
    const enter = (id: NoteId): void => {
      positionOnPath.set(id, path.length);
      path.push(id);
      stack.push({ id, targets: this.graph.getOutgoing(id), next: 0 });
    };
    enter(root);
    let frame = stack.at(-1);
    while (frame !== undefined) {
      const target = frame.targets[frame.next++];
      if (target === undefined) {
        finished.add(frame.id);
        positionOnPath.delete(frame.id);
        path.pop();
        stack.pop();
      } else {
        const position = positionOnPath.get(target);
        if (position !== undefined) {
          return [...path.slice(position), target];
        }
        if (!finished.has(target)) {
          enter(target);
        }
      }
      frame = stack.at(-1);
    }
    return null;
  }

  private tracePath(previous: Map<NoteId, NoteId>, from: NoteId, to: NoteId): NoteId[] {
    const path: NoteId[] = [to];
    let current = to;
    while (current !== from) {
      current = previous.get(current) as NoteId;
      path.push(current);
    }
    return path.reverse();
  }
}
