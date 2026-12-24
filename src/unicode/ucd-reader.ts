import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UNICODE_VERSION = '18.0.0';

export interface NormalizationData {
  decompositions: Map<number, number[]>;
  combiningClasses: Map<number, number>;
  compositions: Map<string, number>;
  compositionExclusions: Set<number>;
}

const DATA_PATH = join('data', 'ucd', UNICODE_VERSION);
const VERSION_HEADER = /^# DerivedNormalizationProps-(\d+\.\d+\.\d+)\.txt/;
const UNICODE_DATA_FIELDS = 15;
const CODE_POINT_RANGE = /^([0-9A-F]{4,6})(?:\.\.([0-9A-F]{4,6}))?\s*;\s*([A-Za-z_]+)/;

function codePoint(hex: string): number {
  return Number.parseInt(hex, 16);
}

export function compositionKey(first: number, second: number): string {
  return `${first},${second}`;
}

export function parseUnicodeData(text: string): {
  decompositions: Map<number, number[]>;
  combiningClasses: Map<number, number>;
} {
  const decompositions = new Map<number, number[]>();
  const combiningClasses = new Map<number, number>();
  for (const line of text.split('\n')) {
    const fields = line.split(';');
    if (fields.length !== UNICODE_DATA_FIELDS) {
      continue;
    }
    const [hex = '', , , combiningClass = '0', , decomposition = ''] = fields;
    const value = codePoint(hex);
    const ccc = Number(combiningClass);
    if (ccc !== 0) {
      combiningClasses.set(value, ccc);
    }
    if (decomposition !== '' && !decomposition.startsWith('<')) {
      decompositions.set(value, decomposition.split(' ').map(codePoint));
    }
  }
  return { decompositions, combiningClasses };
}

export function parseCompositionExclusions(text: string): Set<number> {
  const version = VERSION_HEADER.exec(text)?.[1];
  if (version !== UNICODE_VERSION) {
    throw new Error(
      `DerivedNormalizationProps.txt is version ${version ?? 'unknown'}, expected ${UNICODE_VERSION}`,
    );
  }
  const exclusions = new Set<number>();
  for (const line of text.split('\n')) {
    const match = CODE_POINT_RANGE.exec(line);
    if (match?.[3] !== 'Full_Composition_Exclusion') {
      continue;
    }
    const first = codePoint(match[1] ?? '');
    const last = match[2] === undefined ? first : codePoint(match[2]);
    for (let value = first; value <= last; value++) {
      exclusions.add(value);
    }
  }
  return exclusions;
}

function fullDecomposition(start: number, mappings: Map<number, number[]>): number[] {
  const result: number[] = [];
  const pending = [start];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const mapping = mappings.get(next);
    if (mapping === undefined) {
      result.push(next);
      continue;
    }
    for (const part of [...mapping].reverse()) {
      pending.push(part);
    }
  }
  return result;
}

export function buildNormalizationData(
  unicodeData: string,
  derivedNormalizationProps: string,
): NormalizationData {
  const { decompositions: mappings, combiningClasses } = parseUnicodeData(unicodeData);
  const compositionExclusions = parseCompositionExclusions(derivedNormalizationProps);
  const decompositions = new Map<number, number[]>();
  const compositions = new Map<string, number>();
  for (const [value, mapping] of mappings) {
    decompositions.set(value, fullDecomposition(value, mappings));
    const [first, second] = mapping;
    if (
      mapping.length === 2 &&
      first !== undefined &&
      second !== undefined &&
      !compositionExclusions.has(value)
    ) {
      compositions.set(compositionKey(first, second), value);
    }
  }
  return { decompositions, combiningClasses, compositions, compositionExclusions };
}

export class UnicodeDataNotFoundError extends Error {
  override readonly name = 'UnicodeDataNotFoundError';

  constructor(readonly start: string) {
    super(`Unicode ${UNICODE_VERSION} data (${DATA_PATH}) not found above ${start}`);
  }
}

export function findDataDirectory(
  start: string,
  exists: (path: string) => boolean = existsSync,
): string {
  for (let directory = start; ; directory = dirname(directory)) {
    const candidate = join(directory, DATA_PATH);
    if (exists(join(candidate, 'UnicodeData.txt'))) {
      return candidate;
    }
    if (dirname(directory) === directory) {
      throw new UnicodeDataNotFoundError(start);
    }
  }
}

export function loadNormalizationData(
  directory: string = findDataDirectory(dirname(fileURLToPath(import.meta.url))),
): NormalizationData {
  return buildNormalizationData(
    readFileSync(join(directory, 'UnicodeData.txt'), 'utf8'),
    readFileSync(join(directory, 'DerivedNormalizationProps.txt'), 'utf8'),
  );
}
