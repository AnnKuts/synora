import type { NoteId } from '../types/index.js';

export type Adjacency = ReadonlyMap<NoteId, readonly NoteId[]>;

interface TarjanFrame {
  id: NoteId;
  next: number;
}

interface CircuitFrame {
  id: NoteId;
  targets: readonly NoteId[];
  next: number;
  found: boolean;
}

export function stronglyConnectedComponents(adjacency: Adjacency): NoteId[][] {
  const index = new Map<NoteId, number>();
  const low = new Map<NoteId, number>();
  const onStack = new Set<NoteId>();
  const stack: NoteId[] = [];
  const components: NoteId[][] = [];
  const enter = (id: NoteId, frames: TarjanFrame[]): void => {
    index.set(id, index.size);
    low.set(id, index.get(id) as number);
    stack.push(id);
    onStack.add(id);
    frames.push({ id, next: 0 });
  };
  for (const root of adjacency.keys()) {
    if (index.has(root)) {
      continue;
    }
    const frames: TarjanFrame[] = [];
    enter(root, frames);
    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const target = adjacency.get(frame.id)?.[frame.next++];
      if (target === undefined) {
        frames.pop();
        const ownLow = low.get(frame.id) as number;
        if (ownLow === index.get(frame.id)) {
          const component: NoteId[] = [];
          for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
            onStack.delete(member);
            component.push(member);
            if (member === frame.id) {
              break;
            }
          }
          components.push(component.sort(byCodeUnits));
        }
        const parent = frames.at(-1);
        if (parent !== undefined) {
          low.set(parent.id, Math.min(low.get(parent.id) as number, ownLow));
        }
      } else if (!index.has(target)) {
        enter(target, frames);
      } else if (onStack.has(target)) {
        low.set(frame.id, Math.min(low.get(frame.id) as number, index.get(target) as number));
      }
    }
  }
  return components.sort((a, b) => byCodeUnits(a[0] as NoteId, b[0] as NoteId));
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

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
