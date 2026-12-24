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
- `release/synora-0.1.1-beta-arm64.dmg` — drag-to-Applications installer.
- `release/synora-0.1.1-beta-arm64.zip` — ZIP archive containing `synora.app`.

`release/` is ignored by Git. Do not commit application bundles, installers or generated builder
metadata. This command signs the bundle ad hoc only (no Developer ID signature, no notarization),
never publishes artifacts and configures no update feed.
Existing build, development, test and CLI commands are unchanged. The library's `main`, `exports`
and CLI `bin` remain unchanged; electron-builder overrides `main` only in the packaged manifest.

## Install and open

1. Download the [macOS beta](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta) and open the DMG in Finder.
2. Drag **synora** into **Applications**, then eject the disk image.
3. Open **synora** from Applications. The welcome screen offers **Open vault** and **Create vault**.
4. Choose a Markdown folder anywhere you have read/write access. The vault remains an ordinary
   folder outside the application; edits are saved there.

You can also copy `synora.app` to another folder and open it directly. Keep the entire `.app`
bundle together. Application resources are located relative to the bundle, not the working
directory or checkout. The packaged app ignores the development-only `SYNORA_VIEWER_URL` variable.

### Signing: ad hoc, not notarized

In builds after v0.1.0 the whole bundle (the app, its helpers and frameworks) carries a valid **ad hoc**
signature (`mac.identity: '-'` in `electron-builder.yml`), so `codesign --verify --deep --strict`
accepts it and the code seal detects damaged or modified files. Version 0.1.0 was not signed as a
bundle: only the Electron binary had its linker signature, which `codesign --verify` rejected.

An ad hoc signature is **not** a Developer ID signature and **not** notarization. It names no
developer, so Apple's checks still fail (`spctl` rejects the app; `syspolicy_check distribution`
reports "adhoc signed" and a missing notarization ticket). Gatekeeper therefore still blocks a
copy downloaded with a browser. After attempting to open it, use **System Settings → Privacy &
Security → Open Anyway**, then confirm, only if you trust the source. Managed Macs may prohibit this
override. Do not disable Gatekeeper globally. See
[Apple's instructions](https://support.apple.com/en-us/102445). Removing these warnings requires an
Apple Developer ID certificate, a hardened-runtime build and notarization, which this project does
not have. Updates require manually replacing the app with a newer build; vault folders stay in
place, and no update feed is packaged.

## Package contents and verification

`electron-builder.yml` allowlists the compiled Electron main/preload, renderer assets, the two
Unicode normalization data files and licenses. Vite bundles JavaScript runtime dependencies,
including YAML, into these outputs, so a separate `node_modules` tree is excluded. Tests, source,
agents, private documentation, examples, development tools and CLI-only outputs are excluded.
The existing `assets/brand/macos/Synora.icns` supplies the Finder/installer icon; the existing
PNG and SVG supply the Dock and UI branding. Fonts and their licenses are bundled for offline use.

Before distributing a build:

0. Run `./tools/release/verify-macos-app.sh` after `npm run package:desktop`. It checks the
   architecture, the version, the `SynoraLaunchProtocol` integer in `Info.plist`, the signature
   (`codesign --verify --deep --strict`), that no update feed is packaged, the DMG and ZIP, and
   launches a copy of the app outside the checkout without Node.js on `PATH` until it reports the
   example vault. The launch uses its own temporary `--user-data-dir`, so it neither hands off to a
   running synora nor writes to your profile. CI and the release workflow run it too.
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

`package.json` is the single source of truth for the application version. Pushing a matching Git tag `v<version>` (for example `v0.2.0`) runs `.github/workflows/release.yml`. Its build job on `macos-15` has read-only permissions: it verifies tag/version parity and that the tagged commit is on `main`, runs `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build`, `npm run package:desktop` and `./tools/release/verify-macos-app.sh`, and writes `SHA256SUMS.txt`. A separate publish job, the only one with write permission, creates the GitHub Release with the tag as its title, the DMG, the ZIP and the checksums. It uses `docs/releases/<tag>.md` for release notes when present and generates them otherwise. Tags with a suffix such as `v0.1.1-beta` produce pre-releases. Existing releases are never overwritten.

Prepare the version in both package manifests on `dev`. Update download links and release notes, then merge into `main` by pull request after CI passes. Tag the verified merge commit and push only that tag. Link to a specific beta on [GitHub Releases](https://github.com/AnnKuts/synora/releases) because the latest stable release excludes pre-releases.

The original release titled `v0.1.0-beta` retains its [v0.1.0 tag and downloads](https://github.com/AnnKuts/synora/releases/tag/v0.1.0).
