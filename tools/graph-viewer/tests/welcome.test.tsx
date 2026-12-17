import { App } from '../src/App.js';
import { DEFAULT_LAYOUT } from '../src/layout.js';
import { openVault } from '../note-service.js';
import { symlink, mkdtemp, readdir, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { graphRequestHandler, RENDERER_ENTRY, vaultRequestHandler } from '../electron/protocol.js';
import { menuOpener, Welcome } from '../src/components/Welcome.js';
import { defaultVaultDirectory, prepareNewVault } from '../vault-directory.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function scratch(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-welcome-'));
  roots.push(root);
  return root;
}

describe('creating a vault directory', () => {
  it('creates a new folder, and accepts an existing empty one', async () => {
    const root = await scratch();
    expect(await prepareNewVault(join(root, 'Vault'))).toBeNull();
    expect((await stat(join(root, 'Vault'))).isDirectory()).toBe(true);
    await mkdir(join(root, 'Empty'));
    expect(await prepareNewVault(join(root, 'Empty'))).toBeNull();
  });

  it('refuses a folder with files and a path that is a file, and writes nothing', async () => {
    const root = await scratch();
    await mkdir(join(root, 'Full'));
    await writeFile(join(root, 'Full', 'A.md'), 'a');
    await writeFile(join(root, 'File'), 'x');

    expect(await prepareNewVault(join(root, 'Full'))).toBe(
      'Full already exists and is not empty; open it instead',
    );
    expect(await prepareNewVault(join(root, 'File'))).toBe(
      'File already exists and is not a folder',
    );
    expect(await readdir(join(root, 'Full'))).toEqual(['A.md']);
  });

  it('reports a parent folder that does not exist', async () => {
    const root = await scratch();
    expect(await prepareNewVault(join(root, 'missing', 'Vault'))).toMatch(/^Cannot create Vault: /);
  });
});

describe('vault IPC without an open vault', () => {
  it('returns no graph until a vault is open', () => {
    const handle = graphRequestHandler(() => null, undefined);
    expect(handle({ senderFrame: { url: RENDERER_ENTRY } })).toBeNull();
  });

  it('runs the open or create action only for the trusted page and without arguments', async () => {
    let runs = 0;
    const handle = vaultRequestHandler(async () => {
      runs += 1;
      return { ok: false as const, cancelled: true as const };
    }, undefined);

    await expect(handle({ senderFrame: { url: RENDERER_ENTRY } })).resolves.toEqual({
      ok: false,
      cancelled: true,
    });
    await expect(handle({ senderFrame: { url: 'https://example.com/' } })).rejects.toThrow(
      'untrusted',
    );
    await expect(handle({ senderFrame: { url: RENDERER_ENTRY } }, '/tmp')).rejects.toThrow(
      'no arguments',
    );
    expect(runs).toBe(1);
  });
});

describe('Welcome screen', () => {
  it('shows the brand and the two vault actions, and nothing else', () => {
    const html = renderToStaticMarkup(
      <Welcome
        onOpenVault={async () => ({ ok: false, cancelled: true })}
        onCreateVault={async () => ({ ok: false, cancelled: true })}
        onOpened={() => undefined}
      />,
    );

    expect(html).toContain('synora');
    expect(html).toContain('Your knowledge, connected.');
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html.indexOf('Open existing vault')).toBeLessThan(html.indexOf('Create new vault'));
    expect(html).toMatch(/class="button primary"[^>]*>.*Open existing vault/);
    expect(html).toMatch(/class="button"[^>]*>.*Create new vault/);
    expect(html).not.toContain('role="alert"');
  });
});

describe('File menu on the welcome screen', () => {
  it('runs Open and Create through the welcome screen, which shows their errors, and ignores Close', () => {
    const open = async () => ({ ok: false as const, cancelled: false as const, message: 'x' });
    const create = async () => ({ ok: false as const, cancelled: true as const });

    expect(menuOpener('open', open, create)).toBe(open);
    expect(menuOpener('create', open, create)).toBe(create);
    expect(menuOpener('close', open, create)).toBeNull();
  });
});

describe('starting a local note', () => {
  it('offers one primary New note action when the desktop supports local notes', () => {
    const cancel = async () => ({ ok: false as const, cancelled: true as const });
    const html = renderToStaticMarkup(
      <Welcome
        onNewNote={cancel}
        onCreateVault={cancel}
        onOpenVault={cancel}
        onOpened={() => undefined}
      />,
    );
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/New note/g)).toHaveLength(1);
    expect(html).toMatch(/button primary.*New note.*Open existing vault.*Create new vault/);
  });
  it('keeps the welcome screen to Open existing vault and Create new vault without New note', () => {
    const cancel = async () => ({ ok: false as const, cancelled: true as const });
    const html = renderToStaticMarkup(
      <Welcome onCreateVault={cancel} onOpenVault={cancel} onOpened={() => undefined} />,
    );
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).not.toContain('New note');
    expect(html).toMatch(/button primary.*Open existing vault.*Create new vault/);
  });

  it('reuses the same Documents folder after reopening, even after working elsewhere', async () => {
    const documents = await scratch();
    const directory = await defaultVaultDirectory(documents);
    expect(directory).toBe(join(documents, 'Synora'));
    const first = await openVault(directory);
    const result = await first.createUntitled();
    if (!result.ok) throw new Error(result.message);
    expect(result.note.id).toBe('Untitled.md');
    expect(await first.revealPath('')).toBe(directory);
    const saved = await first.save(result.note.id, 'Hello', result.note.baseline);
    expect(saved.ok).toBe(true);
    const other = await openVault(await scratch());
    expect((await other.createUntitled()).ok).toBe(true);
    const next = await openVault(await defaultVaultDirectory(documents));
    const another = await next.createUntitled();
    if (!another.ok) throw new Error(another.message);
    expect(another.note.id).toBe('Untitled 2.md');
    expect(await next.read('Untitled.md')).toMatchObject({ note: { content: 'Hello' } });
    expect(another.folders).toEqual([]);
    expect(other.snapshot().notes.map((n) => n.id)).toEqual(['Untitled.md']);
    const html = renderToStaticMarkup(
      <App
        snapshot={another.snapshot}
        initialNote={another.note}
        initialLayout={{
          ...DEFAULT_LAYOUT,
          graphMode: 'graph',
          explorerOpen: false,
          sidebarTab: 'tags',
        }}
        source={{
          readNote: (id) => next.read(id),
          createNote: (folder, name) => next.createNote(folder, name),
          createFolder: (folder, name) => next.createFolder(folder, name),
        }}
      />,
    );
    expect(html).not.toContain('New note in vault root');
    expect(html).toContain('aria-label="Collapse the sidebar"');
    expect(html).toContain('aria-selected="true" title="Untitled 2.md"');
    expect(html).toContain('<textarea');
  });

  it('rejects redirection of the default folder through a symlink', async () => {
    const documents = await scratch();
    await symlink(await scratch(), join(documents, 'Synora'), 'dir');
    await expect(defaultVaultDirectory(documents)).rejects.toThrow();
  });
});
