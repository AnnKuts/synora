import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isOpenVaultRoot } from '../electron/protocol.js';

const NFC_NAME = 'Café vault';
const NFD_NAME = 'Café vault';

function probeFilesystem() {
  const probe = mkdtempSync(join(tmpdir(), 'synora-identity-probe-'));
  try {
    mkdirSync(join(probe, 'vault'));
    mkdirSync(join(probe, NFD_NAME));
    return {
      caseInsensitive: existsSync(join(probe, 'VAULT')),
      normalizationInsensitive: existsSync(join(probe, NFC_NAME)),
    };
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

const filesystem = probeFilesystem();

describe('open vault identity by filesystem (INV-2)', () => {
  let base = '';

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'synora-identity-'));
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const folder = async (...parts: string[]) => {
    const path = join(base, ...parts);
    await mkdir(path, { recursive: true });
    return path;
  };

  it('matches the same directory, also with a trailing slash', async () => {
    const vault = await folder('vault');

    expect(await isOpenVaultRoot(vault, vault)).toBe(true);
    expect(await isOpenVaultRoot(vault, `${vault}/`)).toBe(true);
    expect(await isOpenVaultRoot(vault, join(vault, 'sub', '..'))).toBe(true);
  });

  it.skipIf(!filesystem.normalizationInsensitive)(
    'matches the NFC spelling of a folder created with an NFD name and the reverse (skipped: the filesystem looks names up byte for byte)',
    async () => {
      const nfdVault = await folder('nfd', NFD_NAME);
      const nfcVault = await folder('nfc', NFC_NAME);

      expect(await isOpenVaultRoot(nfdVault, join(base, 'nfd', NFC_NAME))).toBe(true);
      expect(await isOpenVaultRoot(join(base, 'nfd', NFC_NAME), nfdVault)).toBe(true);
      expect(await isOpenVaultRoot(nfcVault, join(base, 'nfc', NFD_NAME))).toBe(true);
      expect(await isOpenVaultRoot(nfdVault, nfcVault)).toBe(false);
    },
  );

  it.skipIf(filesystem.normalizationInsensitive)(
    'tells two folders apart whose names differ only in NFC and NFD (skipped: the filesystem cannot hold both names)',
    async () => {
      const nfdVault = await folder(NFD_NAME);
      const nfcVault = await folder(NFC_NAME);

      expect(await isOpenVaultRoot(nfdVault, nfcVault)).toBe(false);
      expect(await isOpenVaultRoot(nfcVault, nfdVault)).toBe(false);
      expect(await isOpenVaultRoot(nfdVault, nfdVault)).toBe(true);
      expect(await isOpenVaultRoot(nfcVault, nfcVault)).toBe(true);
    },
  );

  it('rejects a sibling folder whose name only starts like the vault name', async () => {
    const nfdVault = await folder(NFD_NAME);

    expect(await isOpenVaultRoot(nfdVault, await folder(`${NFC_NAME} 2`))).toBe(false);
    expect(await isOpenVaultRoot(nfdVault, join(base, `${NFD_NAME} 3`))).toBe(false);
  });

  it('matches a symlink to the vault and a path through a symlinked parent', async () => {
    const vault = await folder('real', 'notes', 'vault');
    await symlink(vault, join(base, 'vault link'));
    await symlink(join(base, 'real', 'notes'), join(base, 'parent link'));

    expect(await isOpenVaultRoot(vault, join(base, 'vault link'))).toBe(true);
    expect(await isOpenVaultRoot(vault, join(base, 'parent link', 'vault'))).toBe(true);
    expect(await isOpenVaultRoot(join(base, 'vault link'), vault)).toBe(true);
    expect(await isOpenVaultRoot(vault, join(base, 'parent link'))).toBe(false);
  });

  it.skipIf(!filesystem.caseInsensitive)(
    'matches a case variant of the vault path (skipped: the filesystem is case-sensitive)',
    async () => {
      const vault = await folder('Notes', 'Vault');

      expect(await isOpenVaultRoot(vault, join(base, 'NOTES', 'vault'))).toBe(true);
      expect(await isOpenVaultRoot(join(base, 'notes', 'VAULT'), vault)).toBe(true);
    },
  );

  it('rejects a different directory with the same name elsewhere', async () => {
    const vault = await folder('one', 'vault');
    const other = await folder('two', 'vault');

    expect(await isOpenVaultRoot(vault, other)).toBe(false);
    expect(await isOpenVaultRoot(vault, join(base, 'one'))).toBe(false);
  });

  it('rejects every request once the open root was deleted or moved', async () => {
    const deleted = await folder('deleted');
    await rm(deleted, { recursive: true });

    expect(await isOpenVaultRoot(deleted, deleted)).toBe(false);
    expect(await isOpenVaultRoot(deleted, base)).toBe(false);

    const moved = await folder('before');
    await rename(moved, join(base, 'after'));

    expect(await isOpenVaultRoot(moved, join(base, 'after'))).toBe(false);
    expect(await isOpenVaultRoot(moved, moved)).toBe(false);
  });

  it('rejects a missing, dangling, looping or non-directory request without throwing', async () => {
    const vault = await folder('vault');
    await writeFile(join(vault, 'note.md'), 'text');
    await symlink(join(base, 'missing'), join(base, 'dangling'));
    await symlink(join(base, 'loop b'), join(base, 'loop a'));
    await symlink(join(base, 'loop a'), join(base, 'loop b'));

    expect(await isOpenVaultRoot(vault, join(base, 'missing'))).toBe(false);
    expect(await isOpenVaultRoot(vault, join(base, 'dangling'))).toBe(false);
    expect(await isOpenVaultRoot(vault, join(base, 'loop a'))).toBe(false);
    expect(await isOpenVaultRoot(vault, join(vault, 'note.md'))).toBe(false);
    expect(await isOpenVaultRoot(join(vault, 'note.md'), join(vault, 'note.md'))).toBe(false);
    expect(await isOpenVaultRoot(vault, `${vault}\u0000`)).toBe(false);
  });

  it('answers false when no vault is open', async () => {
    expect(await isOpenVaultRoot(null, await folder('vault'))).toBe(false);
  });
});
