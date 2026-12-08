import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { SynoraEngine } from '../../../src/index.js';

export async function vaultWith(files: Record<string, string | Buffer>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-rename-'));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

export async function filesOf(root: string, folder = ''): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
    const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      for (const [nested, content] of await filesOf(root, path)) {
        files.set(nested, content);
      }
    } else {
      files.set(path, await readFile(join(root, path)));
    }
  }
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function textOf(files: Map<string, Buffer>): Record<string, string> {
  return Object.fromEntries([...files].map(([path, content]) => [path, content.toString('utf8')]));
}

export function stateOf(engine: SynoraEngine) {
  return {
    notes: engine.getNotes(),
    links: engine.getLinks(),
    edges: engine
      .getEdges()
      .map(({ from, to }) => JSON.stringify([from, to]))
      .sort(),
    diagnostics: engine.getDiagnostics(),
  };
}
