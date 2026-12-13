import { mkdtemp, readdir, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { graphRequestHandler, RENDERER_ENTRY, vaultRequestHandler } from '../electron/protocol.js';
import { menuOpener, Welcome } from '../src/components/Welcome.js';
import { prepareNewVault } from '../vault-directory.js';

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
