#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const BUDGETS = Object.freeze({ tarballBytes: 650_000, unpackedBytes: 4_200_000 });
export const EXPECTED_DEPENDENCIES = Object.freeze(['yaml']);
export const INSTALL_SCRIPTS = Object.freeze(['preinstall', 'install', 'postinstall']);

const ALLOWED = [
  /^package\.json$/,
  /^README\.md$/,
  /^LICENSE$/,
  /^data\/ucd\/license\.txt$/,
  /^data\/ucd\/18\.0\.0\/UnicodeData\.txt$/,
  /^data\/ucd\/18\.0\.0\/DerivedNormalizationProps\.txt$/,
  /^dist\/(?!viewer\/)(?:[^/]+\/)*[^/]+\.(?:js|d\.ts)$/,
];

const DENIED = [
  { pattern: /^dist\/viewer(?:\/|$)/, reason: 'Desktop viewer build' },
  { pattern: /\.map$/, reason: 'source map' },
  { pattern: /^src(?:\/|$)/, reason: 'TypeScript sources' },
  { pattern: /^tests(?:\/|$)/, reason: 'tests' },
];

export const REQUIRED_FILES = Object.freeze([
  'package.json',
  'README.md',
  'LICENSE',
  'dist/index.js',
  'dist/index.d.ts',
  'dist/cli.js',
  'data/ucd/license.txt',
  'data/ucd/18.0.0/UnicodeData.txt',
  'data/ucd/18.0.0/DerivedNormalizationProps.txt',
]);

function readString(block, start, length) {
  const slice = block.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
}

function readOctal(block, start, length) {
  const text = readString(block, start, length).trim();
  return text === '' ? 0 : Number.parseInt(text, 8);
}

function parsePax(data) {
  const records = {};
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space === -1) break;
    const length = Number.parseInt(data.subarray(offset, space).toString('utf8'), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals !== -1) records[record.slice(0, equals)] = record.slice(equals + 1);
    offset += length;
  }
  return records;
}

export function readTarEntries(gzipped) {
  const archive = gunzipSync(gzipped);
  const entries = [];
  let offset = 0;
  let pending = {};
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = readOctal(header, 124, 12);
    const type = String.fromCharCode(header[156] || 0x30);
    const prefix = readString(header, 345, 155);
    const name = readString(header, 0, 100);
    const data = archive.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      pending = { ...pending, ...parsePax(data) };
      continue;
    }
    if (type === 'g') continue;
    if (type === 'L') {
      pending = { ...pending, path: readString(data, 0, data.length) };
      continue;
    }
    const path = pending.path ?? (prefix === '' ? name : `${prefix}/${name}`);
    const entrySize = pending.size === undefined ? size : Number(pending.size);
    pending = {};
    if (type === '0' || type === '\0') entries.push({ path, size: entrySize, data });
    else entries.push({ path, size: entrySize, type });
  }
  return entries;
}

export function readPackage(tarballPath) {
  const bytes = readFileSync(tarballPath);
  const entries = readTarEntries(bytes);
  const files = [];
  const other = [];
  let manifest;
  for (const entry of entries) {
    const path = entry.path.startsWith('package/') ? entry.path.slice('package/'.length) : null;
    if (path === null || entry.type !== undefined) {
      other.push(entry.path);
      continue;
    }
    const sourceMapReference =
      /\.(?:c|m)?js$|\.d\.(?:c|m)?ts$/.test(path) && entry.data.includes('sourceMappingURL=');
    files.push({ path, size: entry.size, sourceMapReference });
    if (path === 'package.json') manifest = JSON.parse(entry.data.toString('utf8'));
  }
  return { tarballBytes: statSync(tarballPath).size, files, other, manifest, bytes };
}

export function checkPackage({ tarballBytes, files, other = [], manifest }) {
  const violations = [];
  for (const path of other) {
    violations.push(`unexpected tar entry outside package/ or not a regular file: ${path}`);
  }
  const paths = new Set(files.map((file) => file.path));
  for (const { path } of files) {
    const denied = DENIED.find(({ pattern }) => pattern.test(path));
    if (denied !== undefined) {
      violations.push(`denied file (${denied.reason}): ${path}`);
    } else if (!ALLOWED.some((pattern) => pattern.test(path))) {
      violations.push(`file not in the allowlist: ${path}`);
    }
  }
  for (const { path, sourceMapReference } of files) {
    if (sourceMapReference === true) violations.push(`source map reference in shipped file: ${path}`);
  }
  for (const path of REQUIRED_FILES) {
    if (!paths.has(path)) violations.push(`required file missing: ${path}`);
  }
  const unpackedBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (tarballBytes > BUDGETS.tarballBytes) {
    violations.push(`tarball is ${tarballBytes} B, budget ${BUDGETS.tarballBytes} B`);
  }
  if (unpackedBytes > BUDGETS.unpackedBytes) {
    violations.push(`unpacked size is ${unpackedBytes} B, budget ${BUDGETS.unpackedBytes} B`);
  }
  let dependencies = [];
  if (manifest === undefined) {
    violations.push('package.json could not be read from the tarball');
  } else {
    dependencies = Object.keys(manifest.dependencies ?? {}).sort();
    if (JSON.stringify(dependencies) !== JSON.stringify(EXPECTED_DEPENDENCIES)) {
      violations.push(
        `dependencies are ${JSON.stringify(dependencies)}, expected ${JSON.stringify(EXPECTED_DEPENDENCIES)}`,
      );
    }
    for (const section of ['optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
      const value = manifest[section];
      const keys = Array.isArray(value) ? value : Object.keys(value ?? {});
      if (keys.length > 0) violations.push(`${section} must be empty: ${JSON.stringify(keys)}`);
    }
    for (const script of INSTALL_SCRIPTS) {
      if (manifest.scripts?.[script] !== undefined) {
        violations.push(`install lifecycle script present: ${script}`);
      }
    }
    if (typeof manifest.bin?.synora === 'string') {
      const bin = manifest.bin.synora.replace(/^\.\//, '');
      if (!paths.has(bin)) violations.push(`bin target missing from the tarball: ${bin}`);
    }
  }
  return {
    violations,
    summary: {
      name: manifest?.name,
      version: manifest?.version,
      tarballBytes,
      unpackedBytes,
      fileCount: files.length,
      dependencies,
    },
  };
}

export async function runPublint(bytes) {
  const { publint } = await import('publint');
  const { formatMessage } = await import('publint/utils');
  const tarball = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { messages, pkg } = await publint({ pack: { tarball }, level: 'suggestion' });
  return messages.map((message) => ({
    type: message.type,
    code: message.code,
    text: formatMessage(message, pkg, { color: false }) ?? message.code,
  }));
}

async function main(args) {
  if (args.length !== 1) {
    console.error('Usage: node tools/release/verify-package.mjs <tarball>');
    return 2;
  }
  const tarballPath = resolve(args[0]);
  const pack = readPackage(tarballPath);
  const { violations, summary } = checkPackage(pack);
  console.log(`package: ${summary.name}@${summary.version} (${tarballPath})`);
  console.log(`tarball: ${summary.tarballBytes} B (budget ${BUDGETS.tarballBytes} B)`);
  console.log(`unpacked: ${summary.unpackedBytes} B (budget ${BUDGETS.unpackedBytes} B)`);
  console.log(`files: ${summary.fileCount}`);
  console.log(`dependencies: ${JSON.stringify(summary.dependencies)}`);
  const messages = await runPublint(pack.bytes);
  const counts = { error: 0, warning: 0, suggestion: 0 };
  for (const message of messages) {
    counts[message.type] += 1;
    console.log(`publint ${message.type}: ${message.text}`);
    if (message.type === 'error') violations.push(`publint error: ${message.text}`);
  }
  console.log(
    `publint: ${counts.error} error(s), ${counts.warning} warning(s), ${counts.suggestion} suggestion(s)`,
  );
  if (violations.length > 0) {
    console.error(`FAIL: ${violations.length} violation(s)`);
    for (const violation of violations) console.error(`  - ${violation}`);
    return 1;
  }
  console.log('OK: package verification passed');
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
