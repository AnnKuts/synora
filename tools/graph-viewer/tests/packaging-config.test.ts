import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { LAUNCH_PROTOCOL, LAUNCH_PROTOCOL_FILE } from '../electron/protocol.js';

const source = await readFile('electron-builder.yml', 'utf8');
const config = parse(source) as Record<string, unknown>;
const pkg = JSON.parse(await readFile('package.json', 'utf8')) as Record<string, unknown>;
const mac = config['mac'] as Record<string, unknown>;
const linux = config['linux'] as Record<string, unknown>;
const appImage = config['appImage'] as Record<string, unknown>;
const deb = config['deb'] as Record<string, unknown>;

describe('macOS packaging settings (AUD-09, AUD-10)', () => {
  it('signs the whole bundle ad hoc, without hardened runtime and without notarization', () => {
    expect({
      identity: mac['identity'],
      hardenedRuntime: mac['hardenedRuntime'],
      notarize: mac['notarize'],
    }).toEqual({ identity: '-', hardenedRuntime: false, notarize: false });
  });

  it('configures no update feed, so no app-update.yml is packaged', () => {
    expect(config['publish']).toBeNull();
  });

  it('advertises the launch protocol in Info.plist as an integer (AC-25.6)', () => {
    expect(mac['extendInfo']).toEqual({ SynoraLaunchProtocol: LAUNCH_PROTOCOL });
  });

  it('keeps the arm64 dmg and zip targets and the product name', () => {
    expect(mac['target']).toEqual([
      { target: 'dmg', arch: 'arm64' },
      { target: 'zip', arch: 'arm64' },
    ]);
    expect(config['productName']).toBe('synora');
    expect(config['artifactName']).toBe('${productName}-${version}-${arch}.${ext}');
  });
});

describe('launch protocol file for every platform (AC-28.2)', () => {
  it('copies the generated file into the resources folder and keeps it out of app.asar', () => {
    const built = `dist/viewer/electron/${LAUNCH_PROTOCOL_FILE}`;

    expect(config['extraResources']).toEqual([{ from: built, to: LAUNCH_PROTOCOL_FILE }]);
    expect(config['files']).toContain(`!${built}`);
    expect(config['files']).toContain('dist/viewer/electron/**');
  });
});

describe('Linux x64 packaging settings (FR-28, NFR-23)', () => {
  it('builds an AppImage and a deb for x64 only', () => {
    expect(linux['target']).toEqual([
      { target: 'AppImage', arch: 'x64' },
      { target: 'deb', arch: 'x64' },
    ]);
  });

  it('names the executable and the deb package synora-desktop, never synora (AC-28.1)', () => {
    expect(linux['executableName']).toBe('synora-desktop');
    expect(deb['packageName']).toBe('synora-desktop');
  });

  it('declares the ALSA and GBM libraries that the Electron binary links against as deb dependencies', () => {
    expect(deb['depends']).toEqual(
      expect.arrayContaining(['libasound2t64 | libasound2', 'libgbm1']),
    );
    expect(deb['depends']).toEqual(expect.arrayContaining(['libgtk-3-0', 'libnss3', 'libxss1']));
  });

  it('names the release assets as FR-28 requires', () => {
    expect(appImage['artifactName']).toBe('synora-desktop-${version}-linux-x64.${ext}');
    expect(deb['artifactName']).toBe('synora-desktop_${version}_amd64.${ext}');
  });

  it('labels the desktop entry Synora and matches the window class to the app name (AC-28.1)', () => {
    expect((linux['desktop'] as { entry: unknown }).entry).toEqual({
      Name: 'Synora',
      StartupWMClass: pkg['name'],
    });
  });

  it('uses the static AppImage runtime with gzip SquashFS', () => {
    expect(config['toolsets']).toEqual({ appimage: '1.0.3' });
    expect(appImage['compression']).toBe('gzip');
  });

  it('never turns the Chromium sandbox off (NFR-23)', () => {
    expect(source).not.toMatch(/no-sandbox/);
    for (const section of [linux, appImage, deb]) {
      expect(section).not.toHaveProperty('executableArgs');
    }
  });
});
