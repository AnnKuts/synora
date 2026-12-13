# macOS desktop distribution

The standalone application is named **synora**. It includes Electron (Chromium and Node.js),
the desktop UI, engine, Unicode data, fonts, logo and application icon. Users do not need Node.js,
npm, a terminal, an internet connection or the source repository to run it.

## Build

Build on macOS with Node.js 22.12 or newer and npm. The target is Apple Silicon (`arm64`);
Intel Macs are not supported by this installer. Allow network access for the initial dependency,
Electron and electron-builder tool downloads.

```sh
npm ci
npm run package:desktop
```

Outputs (version comes from `package.json`):

- `release/mac-arm64/synora.app` — standalone application bundle.
- `release/synora-0.1.0-arm64.dmg` — drag-to-Applications installer.
- `release/synora-0.1.0-arm64.zip` — ZIP archive containing `synora.app`.

`release/` is ignored by Git. Do not commit application bundles, installers or generated builder
metadata. This command never publishes artifacts and does not sign, notarize or configure updates.
Existing build, development, test and CLI commands are unchanged. The library's `main`, `exports`
and CLI `bin` remain unchanged; electron-builder overrides `main` only in the packaged manifest.

## Install and open

1. Open the DMG in Finder.
2. Drag **synora** into **Applications**, then eject the disk image.
3. Open **synora** from Applications. The welcome screen offers **Open vault** and **Create vault**.
4. Choose a Markdown folder anywhere you have read/write access. The vault remains an ordinary
   folder outside the application; edits are saved there.

You can also copy `synora.app` to another folder and open it directly. Keep the entire `.app`
bundle together. Application resources are located relative to the bundle, not the working
directory or checkout. The packaged app ignores the development-only `SYNORA_VIEWER_URL` variable.

### Unsigned application limitations

This build has no Developer ID signature or Apple notarization. macOS Gatekeeper may block a
downloaded copy. After attempting to open it, use **System Settings → Privacy & Security → Open
Anyway**, then confirm, only if you trust the source. Managed Macs may prohibit this override.
Do not disable Gatekeeper globally. See [Apple's instructions](https://support.apple.com/en-us/102445).
Local build success does not guarantee that a quarantined download will launch without this step.
Updates require manually replacing the app with a newer build; vault folders stay in place.

## Package contents and verification

`electron-builder.yml` allowlists the compiled Electron main/preload, renderer assets, the two
Unicode normalization data files and licenses. Vite bundles JavaScript runtime dependencies,
including YAML, into these outputs, so a separate `node_modules` tree is excluded. Tests, source,
agents, private documentation, examples, development tools and CLI-only outputs are excluded.
The existing `assets/brand/macos/Synora.icns` supplies the Finder/installer icon; the existing
PNG and SVG supply the Dock and UI branding. Fonts and their licenses are bundled for offline use.

Before distributing a build:

1. Run `npm run typecheck` and the desktop build, protocol and note-service tests:
   `npx vitest run tools/graph-viewer/tests/desktop-build.test.ts tools/graph-viewer/tests/electron-protocol.test.ts tools/graph-viewer/tests/note-service.test.ts`.
2. Copy the app outside the checkout and launch it through Finder with no arguments. Verify the
   welcome screen, lowercase app name and icon.
3. Open a separate test vault. Check the graph, read/edit/save a note, reopen it, and create/close
   a vault. Include a Unicode filename/link to exercise the packaged normalization data.
4. Repeat with the checkout unavailable and without Node.js/npm on `PATH`. Check the 2D and 3D
   views, local images and fonts. Use a disposable vault when testing edits.
5. Mount the DMG, check the app and Applications shortcut, copy the app out, then eject it.

Packaging configuration follows the [electron-builder v26 documentation](https://www.electron.build/v26/docs/configuration/).

## Publishing a new release

`package.json` is the single source of truth for the application version. Pushing a matching Git tag `v<version>` (for example `v0.2.0`) runs `.github/workflows/release.yml` on `macos-15`, which verifies tag/version parity, runs `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build` and `npm run package:desktop`, checks the arm64 bundle, DMG and ZIP artifacts, and publishes a GitHub Release with generated notes and both artifacts attached.

To publish a subsequent release from an up-to-date `main` branch:

```sh
git checkout main
git pull --ff-only origin main
npm version 0.2.0 --no-git-tag-version
git add package.json package-lock.json
git commit -m "chore(release): bump version to 0.2.0"
git push origin main
git tag v0.2.0
git push origin v0.2.0
```

If the tag does not match `package.json`, the release workflow fails before building. Existing releases can be downloaded from [GitHub Releases](https://github.com/AnnKuts/synora/releases).
