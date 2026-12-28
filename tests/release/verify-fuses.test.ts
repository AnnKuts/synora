import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';

interface FuseWire {
  version: number;
  fuses: Record<string, string>;
}

interface FuseVerifierModule {
  SENTINEL: string;
  EXPECTED_FUSES: Record<string, boolean>;
  fuseFile(target: string): string;
  readFuseWires(binary: Buffer): FuseWire[];
  fuseProblems(wires: FuseWire[]): string[];
}

let verifier: FuseVerifierModule;

beforeAll(async () => {
  const url = new URL('../../tools/release/verify-fuses.mjs', import.meta.url).href;
  verifier = (await import(url)) as FuseVerifierModule;
});

function binary(states: string, version = 1, copies = 1): Buffer {
  const wire = Buffer.concat([
    Buffer.from(verifier.SENTINEL, 'latin1'),
    Buffer.from([version, states.length]),
    Buffer.from(states, 'latin1'),
  ]);
  const parts = [Buffer.from('prefix bytes')];
  for (let copy = 0; copy < copies; copy += 1) parts.push(wire, Buffer.from('between'));
  return Buffer.concat(parts);
}

describe('reading the Electron fuse wire (SEC-1)', () => {
  it('names the fuses of a wire, reports only the fuse that differs and accepts the hardened wire', () => {
    const wires = verifier.readFuseWires(binary('010011011'));

    expect(wires).toEqual([
      {
        version: 1,
        fuses: {
          RunAsNode: 'disabled',
          EnableCookieEncryption: 'enabled',
          EnableNodeOptionsEnvironmentVariable: 'disabled',
          EnableNodeCliInspectArguments: 'disabled',
          EnableEmbeddedAsarIntegrityValidation: 'enabled',
          OnlyLoadAppFromAsar: 'enabled',
          LoadBrowserProcessSpecificV8Snapshot: 'disabled',
          GrantFileProtocolExtraPrivileges: 'enabled',
          Fuse8: 'enabled',
        },
      },
    ]);
    expect(verifier.fuseProblems(wires)).toEqual([
      'wire 0: GrantFileProtocolExtraPrivileges is enabled, expected disabled',
    ]);
    expect(verifier.fuseProblems(verifier.readFuseWires(binary('01001100')))).toEqual([]);
  });

  it('reports every fuse that differs, a removed or short wire and another wire version', () => {
    expect(verifier.fuseProblems(verifier.readFuseWires(binary('1r0', 2)))).toEqual([
      'wire 0: version 2, expected 1',
      'wire 0: RunAsNode is enabled, expected disabled',
      'wire 0: EnableCookieEncryption is removed, expected enabled',
      'wire 0: EnableNodeCliInspectArguments is missing, expected disabled',
      'wire 0: EnableEmbeddedAsarIntegrityValidation is missing, expected enabled',
      'wire 0: OnlyLoadAppFromAsar is missing, expected enabled',
      'wire 0: GrantFileProtocolExtraPrivileges is missing, expected disabled',
    ]);
  });

  it('checks every wire of a binary with more than one slice', () => {
    const wires = verifier.readFuseWires(
      Buffer.concat([binary('01001100'), binary('11001100')]),
    );

    expect(wires).toHaveLength(2);
    expect(verifier.fuseProblems(wires)).toEqual([
      'wire 1: RunAsNode is enabled, expected disabled',
    ]);
  });

  it('fails without a sentinel or with a truncated wire', () => {
    expect(() => verifier.readFuseWires(Buffer.from('no fuses here'))).toThrow(
      'no fuse sentinel found',
    );
    expect(() =>
      verifier.readFuseWires(
        Buffer.concat([Buffer.from(verifier.SENTINEL, 'latin1'), Buffer.from([1, 8, 48])]),
      ),
    ).toThrow('the fuse wire is truncated');
  });

  it('finds the fuse file inside a macOS bundle and keeps a Linux executable', () => {
    const framework = 'Contents/Frameworks/Electron Framework.framework/Electron Framework';

    expect(verifier.fuseFile('/x/synora.app')).toBe(`/x/synora.app/${framework}`);
    expect(verifier.fuseFile('/x/synora.app/Contents/MacOS/synora')).toBe(
      `/x/synora.app/${framework}`,
    );
    expect(verifier.fuseFile('/opt/synora/synora-desktop')).toBe('/opt/synora/synora-desktop');
  });

  it('reads the unflipped defaults of the development Electron binary, so the hardened map is not its default', async () => {
    const electron = createRequire(import.meta.url)('electron') as string;
    const wires = verifier.readFuseWires(await readFile(verifier.fuseFile(electron)));

    expect(wires.length).toBeGreaterThan(0);
    for (const wire of wires) {
      expect(wire.fuses).toMatchObject({
        RunAsNode: 'enabled',
        EnableNodeOptionsEnvironmentVariable: 'enabled',
        EnableNodeCliInspectArguments: 'enabled',
        OnlyLoadAppFromAsar: 'disabled',
        GrantFileProtocolExtraPrivileges: 'enabled',
      });
    }
    expect(verifier.fuseProblems(wires).length).toBeGreaterThan(0);
  });
});
