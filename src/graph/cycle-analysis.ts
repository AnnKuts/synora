// Strongly connected components: R. Tarjan, "Depth-first search and linear graph algorithms", SIAM J.
// Comput. 1(2), 1972. Elementary circuits: D. B. Johnson, "Finding all the elementary circuits of a
// directed graph", SIAM J. Comput. 4(1), 1975. Both made iterative with explicit stacks.
import { compareNoteIds } from '../notes/note-id.js';
import type { NoteId } from '../types/index.js';

export type Adjacency = ReadonlyMap<NoteId, readonly NoteId[]>;

interface TarjanFrame {
  id: NoteId;
  next: number;
  readonly order: number;
  low: number;
}

interface CircuitFrame {
  id: NoteId;
  targets: readonly NoteId[];
  next: number;
  found: boolean;
}

export function stronglyConnectedComponents(adjacency: Adjacency): NoteId[][] {
  const order = new Map<NoteId, number>();
  const onStack = new Set<NoteId>();
  const stack: NoteId[] = [];
  const components: NoteId[][] = [];
  const enter = (id: NoteId, frames: TarjanFrame[]): void => {
    frames.push({ id, next: 0, order: order.size, low: order.size });
    order.set(id, order.size);
    stack.push(id);
    onStack.add(id);
  };
  for (const root of adjacency.keys()) {
    if (order.has(root)) {
      continue;
    }
    const frames: TarjanFrame[] = [];
    enter(root, frames);
    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const target = adjacency.get(frame.id)?.[frame.next++];
      const targetOrder = target === undefined ? undefined : order.get(target);
      if (target === undefined) {
        frames.pop();
        if (frame.low === frame.order) {
          const component: NoteId[] = [];
          for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
            onStack.delete(member);
            component.push(member);
            if (member === frame.id) {
              break;
            }
          }
          components.push(component.sort(compareNoteIds));
        }
        const parent = frames.at(-1);
        if (parent !== undefined) {
          parent.low = Math.min(parent.low, frame.low);
        }
      } else if (targetOrder === undefined) {
        enter(target, frames);
      } else if (onStack.has(target)) {
        frame.low = Math.min(frame.low, targetOrder);
      }
    }
  }
  return components.sort((a, b) => compareNoteIds(a[0] as NoteId, b[0] as NoteId));
}

export function* elementaryCycles(adjacency: Adjacency): Generator<NoteId[], void, undefined> {
  const pending: Array<{ members: NoteId[]; cyclic: boolean }> = [
    { members: [...adjacency.keys()], cyclic: false },
  ];
  for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
    if (item.cyclic) {
      const [start, ...rest] = item.members;
      if (start !== undefined) {
        yield* circuitsFrom(adjacency, start, new Set(item.members));
        pending.push({ members: rest, cyclic: false });
      }
      continue;
    }
    const restricted = restrict(adjacency, new Set(item.members));
    const cyclic = stronglyConnectedComponents(restricted).filter(
      (component) =>
        component.length > 1 ||
        (restricted.get(component[0] as NoteId) ?? []).includes(component[0] as NoteId),
    );
    for (const component of cyclic.reverse()) {
      pending.push({ members: component, cyclic: true });
    }
  }
}

function restrict(adjacency: Adjacency, members: ReadonlySet<NoteId>): Map<NoteId, NoteId[]> {
  return new Map(
    [...members].map((id) => [
      id,
      (adjacency.get(id) ?? []).filter((target) => members.has(target)),
    ]),
  );
}

function* circuitsFrom(
  adjacency: Adjacency,
  start: NoteId,
  within: ReadonlySet<NoteId>,
): Generator<NoteId[], void, undefined> {
  const blocked = new Set<NoteId>([start]);
  const blockedBy = new Map<NoteId, Set<NoteId>>();
  const path: NoteId[] = [start];
  const targetsOf = (id: NoteId): NoteId[] =>
    (adjacency.get(id) ?? []).filter((target) => within.has(target));
  const frames: CircuitFrame[] = [{ id: start, targets: targetsOf(start), next: 0, found: false }];
  for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
    const target = frame.targets[frame.next++];
    if (target === undefined) {
      frames.pop();
      path.pop();
      if (frame.found) {
        unblock(frame.id, blocked, blockedBy);
      } else {
        for (const next of frame.targets) {
          const waiting = blockedBy.get(next) ?? new Set<NoteId>();
          waiting.add(frame.id);
          blockedBy.set(next, waiting);
        }
      }
      const parent = frames.at(-1);
      if (parent !== undefined && frame.found) {
        parent.found = true;
      }
    } else if (target === start) {
      frame.found = true;
      yield [...path, start];
    } else if (!blocked.has(target)) {
      blocked.add(target);
      path.push(target);
      frames.push({ id: target, targets: targetsOf(target), next: 0, found: false });
    }
  }
}

function unblock(id: NoteId, blocked: Set<NoteId>, blockedBy: Map<NoteId, Set<NoteId>>): void {
  const pending = [id];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    if (!blocked.delete(current)) {
      continue;
    }
    pending.push(...(blockedBy.get(current) ?? []));
    blockedBy.delete(current);
  }
}
