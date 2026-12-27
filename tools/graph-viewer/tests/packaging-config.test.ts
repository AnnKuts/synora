import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { linuxArm64, linuxDeb, linuxX64 } from '../../../src/cli/desktop/platform.js';
import { LAUNCH_PROTOCOL, LAUNCH_PROTOCOL_FILE } from '../electron/protocol.js';

const source = await readFile('electron-builder.yml', 'utf8');
const config = parse(source) as Record<string, unknown>;
const pkg = JSON.parse(await readFile('package.json', 'utf8')) as Record<string, unknown>;
const mac = config['mac'] as Record<string, unknown>;
const linux = config['linux'] as Record<string, unknown>;
const deb = config['deb'] as Record<string, unknown>;
const scripts = pkg['scripts'] as Record<string, string>;
const require = createRequire(import.meta.url);
const builderUtil = createRequire(require.resolve('electron-builder'))('builder-util') as {
  Arch: Record<string, number>;
  getArtifactArchName: (arch: number, ext: string) => string;
};
const builderRequire = createRequire(require.resolve('electron-builder'));
const builderLib = (path: string): string =>
  join(builderRequire.resolve('app-builder-lib/package.json'), '..', path);
const { LinuxTargetHelper } = builderRequire(
  'app-builder-lib/out/targets/LinuxTargetHelper.js',
) as {
  LinuxTargetHelper: new (packager: unknown) => {
    computeDesktopEntry: (options: unknown) => Promise<string>;
    getDesktopFileName: () => string;
  };
};
const { convertIcon } = builderRequire('app-builder-lib/out/util/iconConverter.js') as {
  convertIcon: (options: {
    sources: string[];
    fallbackSources: string[];
    roots: string[];
    format: string;
    outDir: string;
  }) => Promise<{ icons: { file: string; size: number }[]; isFallback: boolean }>;
};
const HICOLOR_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CACHE_REFRESH = `if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
`;
const ICON_CACHE_REFRESH = `
if hash gtk-update-icon-cache 2>/dev/null; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
`;

function icnsPngRenditions(icns: Buffer): Buffer[] {
  const renditions: Buffer[] = [];
  let offset = 8;
  while (offset < icns.length) {
    const length = icns.readUInt32BE(offset + 4);
    const data = icns.subarray(offset + 8, offset + length);
    if (data.subarray(0, 8).equals(PNG_SIGNATURE)) renditions.push(data);
    offset += length;
  }
  return renditions;
}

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

describe('Linux packaging settings for x64 and arm64 (FR-28, NFR-23, D-119)', () => {
  it('builds only a deb, for x64 and arm64; the AppImage is deferred (Q-L1 fallback)', () => {
    expect(linux['target']).toEqual([{ target: 'deb', arch: ['x64', 'arm64'] }]);
    expect(config).not.toHaveProperty('appImage');
    expect(config).not.toHaveProperty('toolsets');
    expect(source).not.toMatch(/appimage/i);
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

  it('names the deb release asset with the Debian architecture (FR-28, D-119)', () => {
    expect(deb['artifactName']).toBe('synora-desktop_${version}_${arch}.${ext}');
  });

  it.each([
    ['x64', 'amd64', linuxX64],
    ['arm64', 'arm64', linuxArm64],
  ] as const)(
    'expands the %s deb name through electron-builder to the %s asset the CLI adapter downloads (D-118, D-119)',
    (arch, debArch, adapter) => {
      const version = pkg['version'] as string;
      const archName = builderUtil.getArtifactArchName(builderUtil.Arch[arch] as number, 'deb');
      expect(archName).toBe(debArch);
      const expanded = (deb['artifactName'] as string)
        .replace('${version}', version)
        .replace('${arch}', archName)
        .replace('${ext}', 'deb');
      expect(expanded).toBe(`synora-desktop_${version}_${debArch}.deb`);
      expect(expanded).toBe(adapter.assetName(version));
      expect(expanded).toBe(linuxDeb(arch).assetName(version));
    },
  );

  it.each(['x64', 'arm64'] as const)(
    'packages only the %s deb from its own script, so each CI runner builds just its architecture (D-119)',
    (arch) => {
      const other = arch === 'x64' ? 'arm64' : 'x64';
      const script = scripts[`package:desktop:linux:${arch}`] as string;
      expect(script).toBe(
        `npm run build:desktop && electron-builder --config electron-builder.yml --linux deb --${arch} --publish never`,
      );
      expect(script).not.toContain(`--${other}`);
      expect(scripts).not.toHaveProperty('package:desktop:linux');
    },
  );

  it('names Anna Kuts with her GitHub no-reply address as the deb maintainer and no other e-mail address', () => {
    expect(linux['maintainer']).toBe('Anna Kuts <171962137+AnnKuts@users.noreply.github.com>');
    expect(source.match(/@/g)).toHaveLength(1);
    expect(source.match(/[\w.+-]+@[\w.-]+/g)).toEqual([
      '171962137+AnnKuts@users.noreply.github.com',
    ]);
    expect(pkg['author']).toBe('Anna Kuts');
  });

  it('never turns the Chromium sandbox off (NFR-23)', () => {
    expect(source).not.toMatch(/no-sandbox/);
    for (const section of [linux, deb]) {
      expect(section).not.toHaveProperty('executableArgs');
    }
  });
});

describe('Linux desktop branding: entry, window association, icons and caches (DST-L5)', () => {
  const executable = linux['executableName'] as string;
  const extraMetadata = config['extraMetadata'] as Record<string, unknown>;
  const helper = new LinuxTargetHelper({
    appInfo: {
      productName: config['productName'],
      sanitizedProductName: config['productName'],
      description: pkg['description'],
    },
    executableName: executable,
    info: { metadata: { ...pkg, ...extraMetadata } },
    platformSpecificBuildOptions: linux,
    config,
    fileAssociations: [],
  });

  it('labels the desktop entry with the lowercase brand and names the icon after the executable (AC-28.1)', () => {
    expect((linux['desktop'] as { entry: unknown }).entry).toEqual({
      Name: 'synora',
      Icon: executable,
      StartupWMClass: executable,
    });
  });

  it('gives Electron the desktop file id, so WM_CLASS and the Wayland app_id equal StartupWMClass and the installed file name', () => {
    expect(extraMetadata['desktopName']).toBe(`${executable}.desktop`);
    expect(pkg).not.toHaveProperty('desktopName');
    expect(linux['syncDesktopName']).toBe(true);
    const windowClass = (extraMetadata['desktopName'] as string).replace(/\.desktop$/, '');
    expect(windowClass).toBe('synora-desktop');
    expect(helper.getDesktopFileName()).toBe(windowClass);
  });

  it('writes the desktop entry through electron-builder with Name=synora, the icon name, the window class and the executable', async () => {
    const entry = await helper.computeDesktopEntry(linux);
    expect(entry.split('\n')).toEqual([
      '[Desktop Entry]',
      'Name=synora',
      'Exec=/opt/synora/synora-desktop %U',
      'Terminal=false',
      'Type=Application',
      'Icon=synora-desktop',
      'StartupWMClass=synora-desktop',
      'Comment=synora shows the knowledge graph of a folder of Markdown notes and edits its notes.',
      'Categories=Office;',
      '',
    ]);
  });

  it('ships the eight hicolor sizes as RGBA PNGs whose pixel size matches the file name', async () => {
    const folder = linux['icon'] as string;
    expect(folder).toBe('assets/brand/linux');
    expect((await readdir(folder)).sort()).toEqual(
      HICOLOR_SIZES.map((n) => `${n}x${n}.png`).sort(),
    );
    for (const size of HICOLOR_SIZES) {
      const png = await readFile(join(folder, `${size}x${size}.png`));
      expect(png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
      expect(png.toString('latin1', 12, 16)).toBe('IHDR');
      expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([
        size,
        size,
        8,
        6,
      ]);
    }
  });

  it('resolves through electron-builder to exactly these eight sizes, without the 1024 px fallback', async () => {
    const result = await convertIcon({
      sources: [linux['icon'] as string],
      fallbackSources: [],
      roots: [process.cwd()],
      format: 'set',
      outDir: join(process.cwd(), 'release', '.icon-set-test-unused'),
    });
    expect(result.isFallback).toBe(false);
    expect(result.icons.map((icon) => icon.size)).toEqual(HICOLOR_SIZES);
    expect(result.icons.map((icon) => icon.file)).toEqual(
      HICOLOR_SIZES.map((n) => join(process.cwd(), 'assets', 'brand', 'linux', `${n}x${n}.png`)),
    );
  });

  it('reuses the macOS icon renditions byte for byte wherever the .icns carries the same size as a PNG', async () => {
    const renditions = icnsPngRenditions(await readFile(mac['icon'] as string));
    const shared: number[] = [];
    for (const size of HICOLOR_SIZES) {
      const png = await readFile(join(linux['icon'] as string, `${size}x${size}.png`));
      const same = renditions.filter((data) => data.readUInt32BE(16) === size);
      if (same.length === 0) continue;
      shared.push(size);
      for (const data of same) expect(data.equals(png)).toBe(true);
    }
    expect(shared).toEqual([32, 64, 128, 256, 512]);
  });

  it.each([
    ['afterInstall', 'after-install'],
    ['afterRemove', 'after-remove'],
  ] as const)(
    'keeps the electron-builder %s script and adds only the desktop and icon cache refresh',
    async (key, name) => {
      expect(deb[key]).toBe(`tools/release/deb/${name}.tpl`);
      const ours = await readFile(deb[key] as string, 'utf8');
      const upstream = await readFile(builderLib(`templates/linux/${name}.tpl`), 'utf8');
      if (name === 'after-install') {
        expect(upstream.split(CACHE_REFRESH)).toHaveLength(2);
        expect(ours).toBe(upstream.replace(CACHE_REFRESH, CACHE_REFRESH + ICON_CACHE_REFRESH));
      } else {
        expect(upstream).not.toContain('update-desktop-database');
        expect(ours).toBe(`${upstream}\n\n${CACHE_REFRESH}${ICON_CACHE_REFRESH}`);
      }
      expect(ours).toContain(
        '    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true\n',
      );
    },
  );
});

describe('Electron fuses flipped by electron-builder before signing (SEC-1)', () => {
  interface FuseVerifier {
    EXPECTED_FUSES: Record<string, boolean>;
    FUSE_NAMES: string[];
  }
  const verifierUrl = new URL('../../release/verify-fuses.mjs', import.meta.url).href;
  const libRequire = createRequire(builderLib('package.json'));
  const { PlatformPackager } = libRequire('./out/index.js') as {
    PlatformPackager: { prototype: { generateFuseConfig: (fuses: unknown) => Promise<object> } };
  };
  const { FuseV1Options } = libRequire('@electron/fuses') as {
    FuseV1Options: Record<number, string>;
  };

  it('configures the hardened fuse map and nothing else', () => {
    expect(config['electronFuses']).toEqual({
      runAsNode: false,
      enableCookieEncryption: true,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
    });
  });

  it('maps every configured key to the intended fuse, the same map the packaged-app check expects', async () => {
    const { EXPECTED_FUSES, FUSE_NAMES } = (await import(verifierUrl)) as FuseVerifier;
    const generated = await PlatformPackager.prototype.generateFuseConfig.call(
      null,
      config['electronFuses'],
    );
    const byName = Object.fromEntries(
      Object.entries(generated)
        .filter(([key]) => /^\d+$/.test(key))
        .map(([key, value]) => [FuseV1Options[Number(key)], value]),
    );

    expect(FUSE_NAMES).toEqual(FUSE_NAMES.map((_, index) => FuseV1Options[index]));
    expect(byName).toEqual(EXPECTED_FUSES);
    expect(byName).toEqual({
      RunAsNode: false,
      EnableCookieEncryption: true,
      EnableNodeOptionsEnvironmentVariable: false,
      EnableNodeCliInspectArguments: false,
      EnableEmbeddedAsarIntegrityValidation: true,
      OnlyLoadAppFromAsar: true,
      GrantFileProtocolExtraPrivileges: false,
    });
  });

  it('keeps the ad-hoc signature step after the fuses, so no separate signature reset is configured', () => {
    expect(config['electronFuses']).not.toHaveProperty('resetAdHocDarwinSignature');
    expect(mac['identity']).toBe('-');
    expect(config).not.toHaveProperty('afterPack');
    expect(config).not.toHaveProperty('afterSign');
  });
});
