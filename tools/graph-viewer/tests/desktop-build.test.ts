import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RENDERER_ENTRY, rendererFile } from '../electron/protocol.js';

const viewer = join(import.meta.dirname, '..');
const outDir = join(viewer, '..', '..', 'node_modules', '.synora-desktop-test');
const electronOut = join(outDir, 'electron');
const rendererOut = join(outDir, 'desktop');
const quiet = { logLevel: 'silent' as const };

function requires(source: string): string[] {
  return [...new Set([...source.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1] ?? ''))];
}

beforeAll(async () => {
  await rm(outDir, { recursive: true, force: true });
  for (const mode of ['main', 'preload']) {
    await build({
      ...quiet,
      configFile: join(viewer, 'electron', 'vite.config.ts'),
      mode,
      build: { outDir: electronOut },
    });
  }
  await build({
    ...quiet,
    configFile: join(viewer, 'vite.desktop.config.ts'),
    build: { outDir: rendererOut },
  });
}, 60_000);

afterAll(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe('desktop build', () => {
  it('bundles the main process with the engine; it needs only Electron and Node built-ins', async () => {
    const main = await readFile(join(electronOut, 'main.cjs'), 'utf8');
    const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
    expect(requires(main).filter((name) => name !== 'electron' && !builtins.has(name))).toEqual([]);
    expect(main).toContain(RENDERER_ENTRY);
    expect(main).toContain('contextIsolation: true');
    expect(main).toContain('nodeIntegration: false');
    expect(main).toContain('sandbox: true');
  });

  it('bundles the preload as one file that requires only electron', async () => {
    const preload = await readFile(join(electronOut, 'preload.cjs'), 'utf8');
    expect(requires(preload)).toEqual(['electron']);
    expect(preload).toContain('exposeInMainWorld');
    expect(preload).not.toContain('fs');
  });

  it('builds a renderer that loads from local files without Vite or the network', async () => {
    const html = await readFile(join(rendererOut, 'desktop.html'), 'utf8');
    const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) {
      expect(reference).toMatch(/^\.\/assets\//);
      const file = rendererFile(rendererOut, new URL(reference, RENDERER_ENTRY).toString());
      expect(file !== null && existsSync(file)).toBe(true);
    }
    expect(html).not.toMatch(/@vite\/client|https?:\/\/|<script>/);
  });

  it('does not embed graph data in the renderer; it is requested over IPC', async () => {
    const html = await readFile(join(rendererOut, 'desktop.html'), 'utf8');
    const script = html.match(/src="\.\/(assets\/[^"]+\.js)"/)?.[1] ?? '';
    const bundle = await readFile(join(rendererOut, script), 'utf8');
    expect(bundle).toContain('window.synora.getGraph()');
    expect(bundle).not.toContain('virtual:synora-graph');
    expect(bundle).not.toContain('CS/Algorithms.md');
  });
});
