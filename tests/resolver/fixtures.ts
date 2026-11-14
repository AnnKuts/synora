import type { KnowledgeNote, WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { LinkResolution, LookupTier } from '../../src/resolver/link-resolver.js';
import type { NoteId } from '../../src/types/index.js';

export interface LinkSpec {
  target: string;
  heading?: string;
  label?: string;
}

export interface NoteSpec {
  title?: string | undefined;
  aliases?: string[];
  links?: Array<string | LinkSpec>;
}

export function note(relativePath: string, spec: NoteSpec = {}): KnowledgeNote {
  const fileName = relativePath.split('/').at(-1) as string;
  let offset = 0;
  const wikiLinks = (spec.links ?? []).map((link): WikiLinkOccurrence => {
    const { target, heading, label } = typeof link === 'string' ? { target: link } : link;
    const raw = `[[${target}${heading === undefined ? '' : `#${heading}`}${label === undefined ? '' : `|${label}`}]]`;
    const start = offset;
    offset += raw.length + 1;
    return {
      source: relativePath,
      raw,
      target,
      heading: heading ?? null,
      label: label ?? null,
      span: { start, end: start + raw.length },
    };
  });
  return {
    relativePath,
    fileName,
    title: spec.title ?? fileName.replace(/\.md$/, ''),
    aliases: spec.aliases ?? [],
    tags: [],
    wikiLinks,
    diagnostics: [],
  };
}

export function resolved(
  occurrence: WikiLinkOccurrence,
  target: NoteId,
  tier: LookupTier,
): LinkResolution {
  return {
    occurrence,
    link: { text: occurrence.raw, source: occurrence.source, status: 'resolved', target },
    tier,
  };
}

export function unresolved(occurrence: WikiLinkOccurrence): LinkResolution {
  return {
    occurrence,
    link: { text: occurrence.raw, source: occurrence.source, status: 'unresolved' },
    tier: null,
  };
}

export function ambiguous(
  occurrence: WikiLinkOccurrence,
  candidates: NoteId[],
  tier: LookupTier,
): LinkResolution {
  return {
    occurrence,
    link: { text: occurrence.raw, source: occurrence.source, status: 'ambiguous', candidates },
    tier,
  };
}

export function firstLink(knowledgeNote: KnowledgeNote, index = 0): WikiLinkOccurrence {
  const occurrence = knowledgeNote.wikiLinks[index];
  if (occurrence === undefined) {
    throw new Error(`Fixture ${knowledgeNote.relativePath} has no link ${index}`);
  }
  return occurrence;
}
