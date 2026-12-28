import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALLOWED_PERMISSIONS,
  authorizedOpen,
  OPEN_GRANT_LIMIT,
  openGrants,
  openVaultCheck,
  permissionAllowed,
  permissionHandlers,
  UNREQUESTED_VAULT_MESSAGE,
  viewMenu,
} from '../electron/hardening.js';
import { directoryRequestHandler, isOpenVaultRoot, RENDERER_ENTRY } from '../electron/protocol.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function scratch(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-hardening-'));
  roots.push(root);
  return root;
}

const trusted = { senderFrame: { url: RENDERER_ENTRY } };
const LOOKALIKE_ORIGINS = ['synora://app.evil/', 'synora://app:1/', 'synora://evil@app/'];

function openAtChannel(openRoot: () => string | null) {
  const grants = openGrants();
  const opened: string[] = [];
  const isOpen = (directory: string) => isOpenVaultRoot(openRoot(), directory);
  const handler = directoryRequestHandler(
    authorizedOpen(grants, isOpen, async (directory) => {
      opened.push(directory);
      return directory;
    }),
    undefined,
  );
  const check = directoryRequestHandler(openVaultCheck(grants, isOpen), undefined);
  return { grants, opened, handler, check };
}

describe('open-vault-at accepts only directories main authorized (SEC-1)', () => {
  it('rejects an arbitrary absolute directory the renderer names on its own', async () => {
    const home = await scratch();
    const channel = openAtChannel(() => null);

    await expect(channel.handler(trusted, home)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    expect(channel.opened).toEqual([]);
  });

  it('accepts a delivered launch or hand-off directory once and rejects a replay', async () => {
    const vault = await scratch();
    const channel = openAtChannel(() => null);
    channel.grants.grant(vault);

    await expect(channel.handler(trusted, vault)).resolves.toBe(vault);
    await expect(channel.handler(trusted, vault)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    expect(channel.opened).toEqual([vault]);
  });

  it('accepts a directory delivered twice exactly twice', async () => {
    const vault = await scratch();
    const channel = openAtChannel(() => null);
    channel.grants.grant(vault);
    channel.grants.grant(vault);

    await channel.handler(trusted, vault);
    await channel.handler(trusted, vault);
    await expect(channel.handler(trusted, vault)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    expect(channel.opened).toEqual([vault, vault]);
  });

  it('matches the delivered spelling byte for byte, so another spelling or a sibling is rejected', async () => {
    const root = await scratch();
    const vault = join(root, 'Café');
    await mkdir(vault);
    const channel = openAtChannel(() => null);
    channel.grants.grant(vault);

    await expect(channel.handler(trusted, `${vault}/`)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    await expect(channel.handler(trusted, root)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    await expect(channel.handler(trusted, vault)).resolves.toBe(vault);
  });

  it('accepts the vault that is already open, also through another path to the same folder', async () => {
    const root = await scratch();
    const vault = join(root, 'Vault');
    const link = join(root, 'Link');
    await mkdir(vault);
    await symlink(vault, link);
    const channel = openAtChannel(() => vault);

    await expect(channel.handler(trusted, vault)).resolves.toBe(vault);
    await expect(channel.handler(trusted, link)).resolves.toBe(link);
    await expect(channel.handler(trusted, root)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
  });

  it('still checks the sender and the argument before the authorization', async () => {
    const vault = await scratch();
    const channel = openAtChannel(() => null);
    channel.grants.grant(vault);

    await expect(
      channel.handler({ senderFrame: { url: 'https://evil.test/' } }, vault),
    ).rejects.toThrow('untrusted page');
    for (const lookalike of LOOKALIKE_ORIGINS) {
      await expect(
        channel.handler({ senderFrame: { url: `${lookalike}desktop.html` } }, vault),
      ).rejects.toThrow('untrusted page');
    }
    await expect(channel.handler(trusted, 'relative/vault')).rejects.toThrow(
      'one absolute directory',
    );
    await expect(channel.handler(trusted, vault)).resolves.toBe(vault);
  });

  it('keeps only the latest delivered directories', async () => {
    const root = await scratch();
    const channel = openAtChannel(() => null);
    const directories = Array.from({ length: OPEN_GRANT_LIMIT + 1 }, (_, index) =>
      join(root, `v${index}`),
    );
    for (const directory of directories) channel.grants.grant(directory);

    await expect(channel.handler(trusted, directories[0] as string)).rejects.toThrow(
      UNREQUESTED_VAULT_MESSAGE,
    );
    for (const directory of directories.slice(1)) {
      await expect(channel.handler(trusted, directory)).resolves.toBe(directory);
    }
  });

  it('uses up the grant when the same-vault check answers yes, since the renderer then only shows the view', async () => {
    const root = await scratch();
    const vault = join(root, 'Vault');
    const other = join(root, 'Other');
    await mkdir(vault);
    await mkdir(other);
    let open: string | null = vault;
    const channel = openAtChannel(() => open);
    channel.grants.grant(vault);
    channel.grants.grant(other);

    await expect(channel.check(trusted, vault)).resolves.toBe(true);
    await expect(channel.check(trusted, other)).resolves.toBe(false);
    open = null;
    await expect(channel.handler(trusted, vault)).rejects.toThrow(UNREQUESTED_VAULT_MESSAGE);
    await expect(channel.handler(trusted, other)).resolves.toBe(other);
  });
});

describe('permission handlers of the default session (SEC-1)', () => {
  const development = 'http://127.0.0.1:5173/';

  it('allows only the sanitized clipboard write that the copy buttons use', () => {
    expect([...ALLOWED_PERMISSIONS]).toEqual(['clipboard-sanitized-write']);
  });

  it.each([
    'clipboard-read',
    'notifications',
    'media',
    'geolocation',
    'fullscreen',
    'openExternal',
    'hid',
    'serial',
    'usb',
    'display-capture',
    'unknown',
  ])('denies %s even to the app page', (permission) => {
    expect(permissionAllowed(permission, RENDERER_ENTRY, undefined)).toBe(false);
    expect(permissionAllowed(permission, 'synora://app', undefined)).toBe(false);
  });

  it('allows the clipboard write only from the app origin or the development server', () => {
    expect(permissionAllowed('clipboard-sanitized-write', RENDERER_ENTRY, undefined)).toBe(true);
    expect(permissionAllowed('clipboard-sanitized-write', 'synora://app', undefined)).toBe(true);
    expect(permissionAllowed('clipboard-sanitized-write', development, development)).toBe(true);
    expect(permissionAllowed('clipboard-sanitized-write', development, undefined)).toBe(false);
    expect(permissionAllowed('clipboard-sanitized-write', 'https://evil.test/', undefined)).toBe(
      false,
    );
    expect(permissionAllowed('clipboard-sanitized-write', 'synora://other/', undefined)).toBe(
      false,
    );
    expect(permissionAllowed('clipboard-sanitized-write', 'file:///tmp/x.html', undefined)).toBe(
      false,
    );
    for (const lookalike of LOOKALIKE_ORIGINS) {
      expect(permissionAllowed('clipboard-sanitized-write', lookalike, undefined)).toBe(false);
    }
    expect(permissionAllowed('clipboard-sanitized-write', '', undefined)).toBe(false);
    expect(permissionAllowed('clipboard-sanitized-write', undefined, undefined)).toBe(false);
  });

  it('answers requests, checks and device requests through the same policy', () => {
    const handlers = permissionHandlers(undefined);
    const answers: boolean[] = [];
    const answer = (granted: boolean) => answers.push(granted);

    handlers.request(null, 'media', answer, { requestingUrl: RENDERER_ENTRY });
    handlers.request(null, 'clipboard-sanitized-write', answer, { requestingUrl: RENDERER_ENTRY });
    handlers.request(null, 'clipboard-sanitized-write', answer, {
      requestingUrl: 'https://evil.test/',
    });
    handlers.request(null, 'clipboard-sanitized-write', answer, {});

    expect(answers).toEqual([false, true, false, false]);
    expect(handlers.check(null, 'notifications', 'synora://app')).toBe(false);
    expect(handlers.check(null, 'clipboard-read', 'synora://app')).toBe(false);
    expect(handlers.check(null, 'clipboard-sanitized-write', 'synora://app')).toBe(true);
    expect(handlers.check(null, 'clipboard-sanitized-write', 'https://evil.test')).toBe(false);
    for (const lookalike of LOOKALIKE_ORIGINS) {
      expect(handlers.check(null, 'clipboard-sanitized-write', lookalike)).toBe(false);
    }
    expect(handlers.device()).toBe(false);
  });
});

describe('DevTools policy of the View menu (SEC-1)', () => {
  it('keeps the standard View menu, with Toggle Developer Tools, in development', () => {
    expect(viewMenu(false)).toEqual({ role: 'viewMenu' });
  });

  it('drops only Toggle Developer Tools from the packaged View menu', () => {
    const menu = viewMenu(true);
    const roles = (menu.submenu as { role?: string; type?: string }[]).map(
      (item) => item.role ?? item.type,
    );

    expect(menu.label).toBe('View');
    expect(roles).toEqual([
      'reload',
      'forceReload',
      'separator',
      'resetZoom',
      'zoomIn',
      'zoomOut',
      'separator',
      'togglefullscreen',
    ]);
    expect(JSON.stringify(menu)).not.toMatch(/devtools/i);
  });
});
