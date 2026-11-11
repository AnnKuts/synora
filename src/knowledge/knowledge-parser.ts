import { parseMarkdown } from '../markdown/markdown-parser.js';
import type { ScannedFile } from '../scanner/markdown-scanner.js';
import { readFrontmatter } from './frontmatter.js';
import type { KnowledgeNote } from './types.js';
import { extractWikiLinks } from './wiki-links.js';

const MARKDOWN_EXTENSION = /\.md$/;

export function parseNote(file: ScannedFile): KnowledgeNote {
  const { metadata, bodyStart, diagnostics } = readFrontmatter(file.content);
  const document = parseMarkdown(file.content.slice(bodyStart));
  return {
    relativePath: file.relativePath,
    fileName: file.fileName,
    title: metadata.title ?? file.fileName.replace(MARKDOWN_EXTENSION, ''),
    aliases: metadata.aliases ?? [],
    tags: metadata.tags ?? [],
    wikiLinks: extractWikiLinks(document, file.content, bodyStart, file.relativePath),
    diagnostics,
  };
}
