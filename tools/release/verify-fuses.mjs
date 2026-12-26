#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
export const FUSE_NAMES = [
  'RunAsNode',
  'EnableCookieEncryption',
  'EnableNodeOptionsEnvironmentVariable',
  'EnableNodeCliInspectArguments',
  'EnableEmbeddedAsarIntegrityValidation',
  'OnlyLoadAppFromAsar',
  'LoadBrowserProcessSpecificV8Snapshot',
  'GrantFileProtocolExtraPrivileges',
];
export const EXPECTED_FUSES = {
  RunAsNode: false,
  EnableCookieEncryption: true,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
  GrantFileProtocolExtraPrivileges: false,
};
const STATES = { 48: 'disabled', 49: 'enabled', 114: 'removed', 144: 'inherit' };

export function fuseFile(target) {
  const path = resolve(target);
  const bundle = path.endsWith('.app')
    ? path
    : path.includes('.app/')
      ? path.slice(0, path.lastIndexOf('.app/') + 4)
      : null;
  return bundle === null
    ? path
    : join(bundle, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
}

export function readFuseWires(binary) {
  const marker = Buffer.from(SENTINEL, 'latin1');
  const wires = [];
  for (let at = binary.indexOf(marker); at !== -1; at = binary.indexOf(marker, at + 1)) {
    const start = at + marker.length;
    const version = binary[start];
    const length = binary[start + 1];
    if (version === undefined || length === undefined || start + 2 + length > binary.length) {
      throw new Error('the fuse wire is truncated');
    }
    const fuses = {};
    for (let index = 0; index < length; index += 1) {
      const code = binary[start + 2 + index];
      fuses[FUSE_NAMES[index] ?? `Fuse${index}`] = STATES[code] ?? `unknown(${code})`;
    }
    wires.push({ version, fuses });
  }
  if (wires.length === 0) {
    throw new Error('no fuse sentinel found');
  }
  return wires;
}

export function fuseProblems(wires, expected = EXPECTED_FUSES) {
  const problems = [];
  for (const [index, wire] of wires.entries()) {
    if (wire.version !== 1) {
      problems.push(`wire ${index}: version ${wire.version}, expected 1`);
    }
    for (const [name, enabled] of Object.entries(expected)) {
      const want = enabled ? 'enabled' : 'disabled';
      if (wire.fuses[name] !== want) {
        problems.push(`wire ${index}: ${name} is ${wire.fuses[name] ?? 'missing'}, expected ${want}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error('usage: verify-fuses.mjs <synora.app or Electron executable>');
    process.exit(2);
  }
  const file = fuseFile(process.argv[2]);
  const wires = readFuseWires(await readFile(file));
  for (const [index, wire] of wires.entries()) {
    console.log(`fuse wire ${index} (version ${wire.version}) in ${file}:`);
    for (const [name, state] of Object.entries(wire.fuses)) {
      console.log(`  ${name}: ${state}`);
    }
  }
  const problems = fuseProblems(wires);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log('Electron fuses: as configured in electron-builder.yml');
}
