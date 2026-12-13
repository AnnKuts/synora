import { compareNoteIds } from '../notes/note-id.js';
import { GraphAnalysis } from '../graph/graph-analysis.js';
import { buildGraph } from '../graph/graph-builder.js';
import type { GraphModel } from '../graph/graph-model.js';
import { TagIndex } from '../graph/tag-relations.js';
import type { KnowledgeNote } from '../knowledge/types.js';
import { type LinkResolution, LinkResolver } from '../resolver/link-resolver.js';
import type { NoteId } from '../types/index.js';

interface LinkEntry {
  resolution: LinkResolution;
  readonly targetKey: string;
}

function addTo<K, V>(index: Map<K, Set<V>>, key: K, value: V): void {
  const values = index.get(key);
  if (values === undefined) {
    index.set(key, new Set([value]));
  } else {
    values.add(value);
  }
}

function removeFrom<K, V>(index: Map<K, Set<V>>, key: K, value: V): void {
  const values = index.get(key);
  values?.delete(value);
  if (values?.size === 0) {
    index.delete(key);
  }
}

export class KnowledgeGraph {
  readonly graph: GraphModel<KnowledgeNote>;
  readonly analysis: GraphAnalysis;
  readonly tags = new TagIndex();
  private readonly resolver: LinkResolver;
  private readonly linksBySource = new Map<NoteId, LinkEntry[]>();
  private readonly linksByTarget = new Map<string, Set<LinkEntry>>();

  constructor(notes: readonly KnowledgeNote[]) {
    this.resolver = new LinkResolver(notes);
    const resolutions = this.resolver.resolveAll();
    this.graph = buildGraph(notes, resolutions);
    this.analysis = new GraphAnalysis(this.graph);
    for (const note of notes) {
      this.tags.set(note.relativePath, note.tags);
    }
    for (const resolution of resolutions) {
      const source = resolution.occurrence.source;
      let links = this.linksBySource.get(source);
      if (links === undefined) {
        links = [];
        this.linksBySource.set(source, links);
      }
      links.push(this.record(resolution));
    }
  }

  notes(): KnowledgeNote[] {
    return this.graph
      .getNoteIds()
      .sort(compareNoteIds)
      .map((id) => this.requireNote(id));
  }

  links(): LinkResolution[] {
    return this.graph
      .getNoteIds()
      .sort(compareNoteIds)
      .flatMap((id) => (this.linksBySource.get(id) ?? []).map((entry) => entry.resolution));
  }

  apply(changed: readonly KnowledgeNote[], deleted: readonly NoteId[]): void {
    const changedNames = new Set<string>();
    const changedSources = new Set(changed.map((note) => note.relativePath));
    for (const id of deleted) {
      const note = this.graph.getNote(id);
      if (note === undefined) {
        continue;
      }
      this.removeLinksOf(id);
      this.resolver.removeNote(note);
      this.graph.removeNote(id);
      this.tags.remove(id);
      this.collectNames(changedNames, note, undefined);
    }
    const ordered = [...changed].sort((a, b) => compareNoteIds(a.relativePath, b.relativePath));
    for (const note of ordered) {
      const previous = this.graph.getNote(note.relativePath);
      if (previous === undefined) {
        this.graph.addNote(note.relativePath, note);
      } else {
        this.removeLinksOf(note.relativePath);
        this.resolver.removeNote(previous);
        this.graph.replaceNote(note.relativePath, note);
      }
      this.resolver.addNote(note);
      this.tags.set(note.relativePath, note.tags);
      this.collectNames(changedNames, previous, note);
    }
    for (const note of ordered) {
      this.addLinksOf(note);
    }
    const dependents = new Set<LinkEntry>();
    for (const key of changedNames) {
      for (const entry of this.linksByTarget.get(key) ?? []) {
        if (!changedSources.has(entry.resolution.occurrence.source)) {
          dependents.add(entry);
        }
      }
    }
    for (const entry of dependents) {
      this.reresolve(entry);
    }
  }

  private nameKeys(note: KnowledgeNote | undefined): Map<string, string> {
    const names = note === undefined ? [] : this.resolver.names(note);
    return new Map(names.map(([tier, key]) => [JSON.stringify([tier, key]), key]));
  }

  private collectNames(
    changedNames: Set<string>,
    previous: KnowledgeNote | undefined,
    next: KnowledgeNote | undefined,
  ): void {
    const before = this.nameKeys(previous);
    const after = this.nameKeys(next);
    for (const [name, key] of before) {
      if (!after.has(name)) {
        changedNames.add(key);
      }
    }
    for (const [name, key] of after) {
      if (!before.has(name)) {
        changedNames.add(key);
      }
    }
  }

  private addLinksOf(note: KnowledgeNote): void {
    const links = note.wikiLinks.map((occurrence) => {
      const resolution = this.resolver.resolve(occurrence);
      if (resolution.link.status === 'resolved') {
        this.graph.addEdge(resolution.link.source, resolution.link.target);
      }
      return this.record(resolution);
    });
    this.linksBySource.set(note.relativePath, links);
  }

  private removeLinksOf(source: NoteId): void {
    for (const entry of this.linksBySource.get(source) ?? []) {
      const { link } = entry.resolution;
      if (link.status === 'resolved') {
        this.graph.removeEdge(link.source, link.target);
      }
      removeFrom(this.linksByTarget, entry.targetKey, entry);
    }
    this.linksBySource.delete(source);
  }

  private reresolve(entry: LinkEntry): void {
    const previous = entry.resolution;
    const resolution = this.resolver.resolve(previous.occurrence);
    if (previous.link.status === 'resolved') {
      this.graph.removeEdge(previous.link.source, previous.link.target);
    }
    if (resolution.link.status === 'resolved') {
      this.graph.addEdge(resolution.link.source, resolution.link.target);
    }
    entry.resolution = resolution;
  }

  private record(resolution: LinkResolution): LinkEntry {
    const entry = { resolution, targetKey: this.resolver.targetKey(resolution.occurrence) };
    addTo(this.linksByTarget, entry.targetKey, entry);
    return entry;
  }

  private requireNote(id: NoteId): KnowledgeNote {
    const note = this.graph.getNote(id);
    if (note === undefined) {
      throw new Error(`Unknown note ${id}`);
    }
    return note;
  }
}
