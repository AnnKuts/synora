import type { KnowledgeNote, WikiLinkOccurrence } from '../knowledge/types.js';
import { type LinkResolution, LinkResolver } from '../resolver/link-resolver.js';
import type { ScannedFile } from '../scanner/markdown-scanner.js';
import type { LinkInfo, NoteId } from '../types/index.js';
import { RenameError } from './errors.js';

export interface RewrittenLink {
  source: NoteId;
  before: string;
  after: string;
}

export interface RenameRequest {
  notes: readonly KnowledgeNote[];
  renamed: ScannedFile;
  sources: readonly ScannedFile[];
  to: NoteId;
  parse: (file: ScannedFile) => KnowledgeNote;
}

export interface RenamePlan {
  files: ScannedFile[];
  rewritten: RewrittenLink[];
}

const MARKDOWN_EXTENSION = /\.md$/;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const INLINE_SYNTAX = /[\\`[\]|#<]/g;

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function bySource(resolutions: readonly LinkResolution[]): Map<NoteId, LinkResolution[]> {
  const grouped = new Map<NoteId, LinkResolution[]>();
  for (const resolution of resolutions) {
    const source = resolution.occurrence.source;
    grouped.set(source, [...(grouped.get(source) ?? []), resolution]);
  }
  return grouped;
}

// End of the target inside a link's raw text: the first unescaped "#", "|" or "]" after "[[".
function targetEnd(raw: string): number {
  let index = 2;
  while (index < raw.length) {
    const char = raw.charAt(index);
    if (char === '\\' && ASCII_PUNCTUATION.test(raw.charAt(index + 1))) {
      index += 2;
    } else if (char === '#' || char === '|' || char === ']') {
      return index;
    } else {
      index += 1;
    }
  }
  return index;
}

function describe(link: LinkInfo): string {
  switch (link.status) {
    case 'resolved':
      return `resolved to ${link.target}`;
    case 'ambiguous':
      return `ambiguous between ${link.candidates.join(', ')}`;
    case 'unresolved':
      return 'unresolved';
  }
}

export class NoteRename {
  private readonly from: NoteId;
  private readonly before: Map<NoteId, LinkResolution[]>;
  private readonly chosen = new Map<string, string>();

  constructor(private readonly request: RenameRequest) {
    this.from = request.renamed.relativePath;
    this.before = bySource(new LinkResolver(request.notes).resolveAll());
  }

  plan(): RenamePlan {
    const { notes, renamed, sources, parse } = this.request;
    const current = new Map(notes.map((note) => [note.relativePath, note]));
    const stale = [renamed, ...sources]
      .filter(
        (file) => JSON.stringify(parse(file)) !== JSON.stringify(current.get(file.relativePath)),
      )
      .map((file) => file.relativePath);
    if (stale.length > 0) {
      throw new RenameError('stale-note', stale);
    }
    const target = this.movedFile(renamed, renamed.content);
    const provisional = new LinkResolver(
      notes.map((note) => (note.relativePath === this.from ? parse(target) : note)),
    );
    const rewritten: RewrittenLink[] = [];
    const files = [renamed, ...sources].map((file) =>
      this.movedFile(file, this.rewrite(file, provisional, rewritten)),
    );
    this.verify(files);
    return { files, rewritten };
  }

  private moved(id: NoteId): NoteId {
    return id === this.from ? this.request.to : id;
  }

  private movedFile(file: ScannedFile, content: string): ScannedFile {
    const relativePath = this.moved(file.relativePath);
    return { relativePath, fileName: fileNameOf(relativePath), content };
  }

  private rewrite(
    file: ScannedFile,
    provisional: LinkResolver,
    rewritten: RewrittenLink[],
  ): string {
    const resolutions = this.before.get(file.relativePath) ?? [];
    let content = file.content;
    const edits: RewrittenLink[] = [];
    for (let index = resolutions.length - 1; index >= 0; index--) {
      const resolution = resolutions[index];
      if (resolution?.link.status !== 'resolved' || resolution.link.target !== this.from) {
        continue;
      }
      const { occurrence } = resolution;
      const target = this.chooseTarget(provisional, occurrence);
      if (target === null) {
        throw new RenameError('unaddressable', [`${file.relativePath}: ${occurrence.raw}`]);
      }
      this.chosen.set(JSON.stringify([file.relativePath, index]), target);
      if (target !== occurrence.target) {
        const after = `[[${target.replace(INLINE_SYNTAX, '\\$&')}${occurrence.raw.slice(targetEnd(occurrence.raw))}`;
        const { start, end } = occurrence.span;
        content = content.slice(0, start) + after + content.slice(end);
        edits.unshift({ source: this.moved(file.relativePath), before: occurrence.raw, after });
      }
    }
    rewritten.push(...edits);
    return content;
  }

  // Keep the written target if it now resolves to the new path; otherwise the new file name for a
  // bare name, then the new path. The first option that resolves to exactly the renamed note wins.
  private chooseTarget(provisional: LinkResolver, occurrence: WikiLinkOccurrence): string | null {
    const to = this.request.to;
    const path = to.replace(MARKDOWN_EXTENSION, '');
    const name = fileNameOf(path);
    const options = occurrence.target.includes('/')
      ? [occurrence.target, path]
      : [occurrence.target, name, path];
    return (
      options.find((target) => {
        const { link } = provisional.resolve({ ...occurrence, target });
        return link.status === 'resolved' && link.target === to;
      }) ?? null
    );
  }

  private verify(files: readonly ScannedFile[]): void {
    const { notes, parse, to } = this.request;
    const changed = new Map(files.map((file) => [file.relativePath, parse(file)]));
    const after = bySource(
      new LinkResolver(
        notes.map((note) => changed.get(this.moved(note.relativePath)) ?? note),
      ).resolveAll(),
    );
    const unrepresentable: string[] = [];
    const changedMeaning: string[] = [];
    for (const note of notes) {
      const source = this.moved(note.relativePath);
      const old = this.before.get(note.relativePath) ?? [];
      const next = after.get(source) ?? [];
      if (old.length !== next.length) {
        unrepresentable.push(`${source}: ${old.length} links would become ${next.length}`);
        continue;
      }
      old.forEach((resolution, index) => {
        const newResolution = next[index] as LinkResolution;
        const target = this.chosen.get(JSON.stringify([note.relativePath, index]));
        const { occurrence } = resolution;
        if (
          newResolution.occurrence.target !== (target ?? occurrence.target) ||
          newResolution.occurrence.heading !== occurrence.heading ||
          newResolution.occurrence.label !== occurrence.label
        ) {
          unrepresentable.push(`${source}: ${occurrence.raw} -> ${newResolution.occurrence.raw}`);
        } else if (
          target === undefined
            ? !this.sameMeaning(resolution.link, newResolution.link)
            : newResolution.link.status !== 'resolved' || newResolution.link.target !== to
        ) {
          changedMeaning.push(
            `${source}: ${occurrence.raw} ${describe(resolution.link)} -> ${describe(newResolution.link)}`,
          );
        }
      });
    }
    if (unrepresentable.length > 0) {
      throw new RenameError('unrepresentable', unrepresentable);
    }
    if (changedMeaning.length > 0) {
      throw new RenameError('meaning-changed', changedMeaning);
    }
  }

  private sameMeaning(before: LinkInfo, after: LinkInfo): boolean {
    if (before.status === 'resolved' && after.status === 'resolved') {
      return this.moved(before.target) === after.target;
    }
    if (before.status === 'ambiguous' && after.status === 'ambiguous') {
      const moved = before.candidates.map((candidate) => this.moved(candidate)).sort();
      return JSON.stringify(moved) === JSON.stringify(after.candidates);
    }
    return before.status === after.status;
  }
}
