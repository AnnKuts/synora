import { GraphAnalysis } from '../graph/graph-analysis.js';
import { buildGraph } from '../graph/graph-builder.js';
import type { GraphModel } from '../graph/graph-model.js';
import { TagIndex } from '../graph/tag-relations.js';
import type { KnowledgeNote } from '../knowledge/types.js';
import { type LinkResolution, LinkResolver } from '../resolver/link-resolver.js';
import type { NoteId } from '../types/index.js';

export type LinkId = string;

export function linkId(source: NoteId, index: number): LinkId {
  return JSON.stringify([source, index]);
}

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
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
  private readonly resolutions = new Map<LinkId, LinkResolution>();
  private readonly linksBySource = new Map<NoteId, LinkId[]>();
  private readonly linksByTarget = new Map<string, Set<LinkId>>();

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
      const link = linkId(source, links.length);
      links.push(link);
      this.record(link, resolution);
    }
  }

  notes(): KnowledgeNote[] {
    return this.graph
      .getNoteIds()
      .sort(byCodeUnits)
      .map((id) => this.requireNote(id));
  }

  links(): LinkResolution[] {
    return this.graph
      .getNoteIds()
      .sort(byCodeUnits)
      .flatMap((id) => (this.linksBySource.get(id) ?? []).map((link) => this.requireLink(link)));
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
    const ordered = [...changed].sort((a, b) => byCodeUnits(a.relativePath, b.relativePath));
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
    const dependents = new Set<LinkId>();
    for (const key of changedNames) {
      for (const link of this.linksByTarget.get(key) ?? []) {
        if (!changedSources.has(this.requireLink(link).occurrence.source)) {
          dependents.add(link);
        }
      }
    }
    for (const link of dependents) {
      this.reresolve(link);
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
    const links = note.wikiLinks.map((occurrence, index) => {
      const link = linkId(note.relativePath, index);
      const resolution = this.resolver.resolve(occurrence);
      this.record(link, resolution);
      if (resolution.link.status === 'resolved') {
        this.graph.addEdge(resolution.link.source, resolution.link.target);
      }
      return link;
    });
    this.linksBySource.set(note.relativePath, links);
  }

  private removeLinksOf(source: NoteId): void {
    for (const link of this.linksBySource.get(source) ?? []) {
      const resolution = this.requireLink(link);
      if (resolution.link.status === 'resolved') {
        this.graph.removeEdge(resolution.link.source, resolution.link.target);
      }
      removeFrom(this.linksByTarget, this.resolver.targetKey(resolution.occurrence), link);
      this.resolutions.delete(link);
    }
    this.linksBySource.delete(source);
  }

  private reresolve(link: LinkId): void {
    const previous = this.requireLink(link);
    const resolution = this.resolver.resolve(previous.occurrence);
    if (previous.link.status === 'resolved') {
      this.graph.removeEdge(previous.link.source, previous.link.target);
    }
    if (resolution.link.status === 'resolved') {
      this.graph.addEdge(resolution.link.source, resolution.link.target);
    }
    this.resolutions.set(link, resolution);
  }

  private record(link: LinkId, resolution: LinkResolution): void {
    this.resolutions.set(link, resolution);
    addTo(this.linksByTarget, this.resolver.targetKey(resolution.occurrence), link);
  }

  private requireLink(link: LinkId): LinkResolution {
    const resolution = this.resolutions.get(link);
    if (resolution === undefined) {
      throw new Error(`Unknown link ${link}`);
    }
    return resolution;
  }

  private requireNote(id: NoteId): KnowledgeNote {
    const note = this.graph.getNote(id);
    if (note === undefined) {
      throw new Error(`Unknown note ${id}`);
    }
    return note;
  }
}
