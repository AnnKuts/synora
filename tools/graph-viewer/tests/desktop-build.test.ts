import { existsSync } from 'node:fs';
import { readdir, readFile, rm } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LAUNCH_PROTOCOL,
  LAUNCH_PROTOCOL_FILE,
  RENDERER_ENTRY,
  rendererFile,
} from '../electron/protocol.js';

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

  it('puts the provided application icon next to the main process', async () => {
    const icon = await readFile(join(electronOut, 'app-icon.png'));
    const source = await readFile(join(viewer, '..', '..', 'assets', 'brand', 'app-icon.png'));

    expect(icon.equals(source)).toBe(true);
    expect(await readFile(join(electronOut, 'main.cjs'), 'utf8')).toContain('app-icon.png');
  });

  it('writes the launch protocol file from the constant and the package version (AC-28.2)', async () => {
    const pkg = JSON.parse(await readFile(join(viewer, '..', '..', 'package.json'), 'utf8')) as {
      version: string;
    };
    const text = await readFile(join(electronOut, LAUNCH_PROTOCOL_FILE), 'utf8');

    expect(JSON.parse(text)).toEqual({ protocol: LAUNCH_PROTOCOL, version: pkg.version });
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['protocol', 'version']);
    expect(text.endsWith('}\n')).toBe(true);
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

  it('bundles the IBM Plex WOFF2 files and their licences locally, without the network', async () => {
    const assets = await readdir(join(rendererOut, 'assets'));
    const fonts = assets.filter((name) => name.endsWith('.woff2'));
    const html = await readFile(join(rendererOut, 'desktop.html'), 'utf8');
    const stylesheet = html.match(/href="\.\/(assets\/[^"]+\.css)"/)?.[1] ?? '';
    const css = await readFile(join(rendererOut, stylesheet), 'utf8');

    expect(fonts).toHaveLength(12);
    expect(assets.some((name) => /\.(woff|ttf|otf)$/.test(name))).toBe(false);
    for (const font of fonts) {
      expect(css).toContain(`url(./${font})`);
    }
    expect(css).not.toMatch(/https?:/);
    for (const licence of ['IBM-Plex-Sans-LICENSE.txt', 'IBM-Plex-Mono-LICENSE.txt']) {
      expect(await readFile(join(rendererOut, 'assets', licence), 'utf8')).toContain(
        'SIL Open Font License, Version 1.1',
      );
    }
  });

  it('loads the 3D view (Three.js) as a separate chunk, never from the entry script', async () => {
    const html = await readFile(join(rendererOut, 'desktop.html'), 'utf8');
    const script = html.match(/src="\.\/(assets\/[^"]+\.js)"/)?.[1] ?? '';
    const entry = await readFile(join(rendererOut, script), 'utf8');
    const assets = await readdir(join(rendererOut, 'assets'));
    const chunk = assets.find((name) => /^GraphCanvas3D-.*\.js$/.test(name)) ?? '';
    const renderer = await readFile(join(rendererOut, 'assets', chunk), 'utf8');

    expect(chunk).not.toBe('');
    expect(entry).not.toContain('WebGLRenderer');
    expect(entry).toContain(chunk);
    expect(renderer).toContain('WebGLRenderer');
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
