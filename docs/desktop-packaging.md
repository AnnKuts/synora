# Desktop distribution

The standalone desktop application is named **synora**. It includes Electron (Chromium and
Node.js), the desktop UI, engine, Unicode data, fonts, logo and application icon. Users do not
need Node.js, npm, a terminal, an internet connection or the source repository to run it. It is
distributed through [GitHub Releases](https://github.com/AnnKuts/synora/releases), separately
from the `synora` npm package (CLI, TypeScript API and engine), under the same version number.

| Platform              | Release assets                                | Available        |
| --------------------- | --------------------------------------------- | ---------------- |
| macOS, Apple Silicon  | `synora-<version>-arm64.dmg`, `.zip`          | From v0.1.0      |
| Linux amd64 and arm64 | `synora-desktop_<version>_<amd64\|arm64>.deb` | From v0.2.0-beta |

There is no AppImage, Windows or Intel Mac build.

## macOS

### Build

Build on macOS with Node.js 22.12 or newer and npm. The target is Apple Silicon (`arm64`);
Intel Macs are not supported by this installer. Allow network access for the initial dependency,
Electron and electron-builder tool downloads.

```sh
npm ci
npm run package:desktop
```

Outputs (version comes from `package.json`):

- `release/mac-arm64/synora.app` — standalone application bundle.
- `release/synora-<version>-arm64.dmg` — drag-to-Applications installer.
- `release/synora-<version>-arm64.zip` — ZIP archive containing `synora.app`.

`release/` is ignored by Git. Do not commit application bundles, installers or generated builder
metadata. This command signs the bundle ad hoc only (no Developer ID signature, no notarization),
never publishes artifacts and configures no update feed.
Existing build, development, test and CLI commands are unchanged. The library's `main`, `exports`
and CLI `bin` remain unchanged; electron-builder overrides `main` only in the packaged manifest.

### Install and open

1. Download the DMG from [GitHub Releases](https://github.com/AnnKuts/synora/releases) (the
   latest published build is [v0.1.1-beta](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta))
   and open it in Finder.
2. Drag **synora** into **Applications**, then eject the disk image.
3. Open **synora** from Applications. The welcome screen offers **Open vault** and **Create vault**.
4. Choose a Markdown folder anywhere you have read/write access. The vault remains an ordinary
   folder outside the application; edits are saved there.

You can also copy `synora.app` to another folder and open it directly. Keep the entire `.app`
bundle together. Application resources are located relative to the bundle, not the working
directory or checkout. The packaged app ignores the development-only `SYNORA_VIEWER_URL` variable.

The `synora` CLI finds the app in `/Applications/synora.app` or `~/Applications/synora.app`, or
wherever `SYNORA_DESKTOP_PATH` points. From v0.2.0-beta the app declares launch protocol 1 in
`Info.plist` (`SynoraLaunchProtocol`); apps from v0.1.x have no protocol and the CLI reports them
as too old. Replace an old app by quitting it and installing the new one; the CLI never changes
an installed app. See [Launching the desktop app](reference/cli.md#launching-the-desktop-app).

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

If `synora open` or `synora visualize` reports `Cannot start synora desktop` right after an
install, macOS may have stopped an app that was never opened. Open it once from Finder, then run
the command again.

### Package contents and verification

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

## Linux (from v0.2.0-beta)

### Build

Build each architecture on a native Linux machine of that architecture (CI uses `ubuntu-24.04`
and `ubuntu-24.04-arm`) with Node.js 22.12 or newer:

```sh
npm ci
npm run package:desktop:linux:x64     # release/synora-desktop_<version>_amd64.deb
npm run package:desktop:linux:arm64   # release/synora-desktop_<version>_arm64.deb
```

Only a `.deb` is built. An AppImage is not offered because electron-builder's AppImage launcher
adds `--no-sandbox` when user namespaces are unavailable, and synora keeps the Chromium sandbox on
in every build.

### Install and open

```sh
sudo apt install ./synora-desktop_<version>_amd64.deb
synora-desktop
```

The package (name `synora-desktop`) installs:

- the app in `/opt/synora/` and the command `/usr/bin/synora-desktop` (never `/usr/bin/synora`,
  so the npm `synora` CLI is not shadowed);
- the menu entry **synora** (`/usr/share/applications/synora-desktop.desktop`) and icons from
  16 to 512 px in the hicolor theme; the desktop file, icon, X11 `WM_CLASS` and Wayland app id
  all use `synora-desktop`;
- on Ubuntu 24.04 and later, an AppArmor profile (`/etc/apparmor.d/synora-desktop`) that lets
  the Chromium sandbox create user namespaces; where namespaces are unavailable, the setuid
  `chrome-sandbox` helper is used;
- `/opt/synora/resources/launch-protocol.json`, which the CLI reads to check compatibility
  without starting the app.

It depends on `libasound2t64 | libasound2` and `libgbm1` besides the usual Electron libraries.
The app binary needs glibc 2.25 or newer. The profile lives in `~/.config/synora`. Remove the
package with `sudo apt remove synora-desktop`.

Tested in CI on amd64 and arm64: installation on the runner (Ubuntu 24.04) with the AppArmor
user-namespace restriction on, and in Ubuntu 22.04, Ubuntu 24.04 and Debian 12 containers; a
packaged start that reports the example vault with the sandbox active; the renderer sandbox
(`process.sandboxed`); `synora open` and `synora visualize` against the installed package; and
clean removal. The menu entry and icon were checked by hand on Ubuntu 26.04 arm64 with GNOME on
Wayland. Other distributions and desktops are untested.

### Verification scripts

- `tools/release/verify-linux-app.sh <executable> <resources folder> [WM_CLASS]` checks the
  protocol file, starts the app with a temporary profile until it reports the example vault, and
  checks that its processes run in their own namespaces under a seccomp filter.
- `tools/release/verify-renderer-sandbox.mjs <executable> <resources folder>` checks that the
  packaged preload runs sandboxed.
- `tools/release/verify-linux-cli.sh` runs the globally installed CLI against the installed
  package (discovery, launch, hand-off, `SYNORA_DESKTOP_PATH`).

## Publishing a release

`package.json` is the single source of truth for the version of both the npm package and the
desktop app. Pushing a tag `v<version>` that points to a commit on `main` runs
`.github/workflows/release.yml`. It calls the reusable workflow
`.github/workflows/release-pipeline.yml` for steps 1–3 (their checks appear as
`release / validate`, `release / build-macos` and so on) and runs step 4 itself:

1. `validate` checks that the tag equals `v<package.json version>`, that the commit is on `main`
   and that `docs/releases/<tag>.md` exists and is not empty (it becomes the release body; there
   is no generated fallback).
2. `build-macos`, `build-linux` (amd64 and arm64, the same checks as the CI `linux-desktop` job)
   and `package-npm` build every artifact from the tagged commit with read-only permissions and
   record that commit.
3. `publish`, the only job with write permission, checks that all artifacts come from the tagged
   commit, writes one `SHA256SUMS.txt`, uploads the DMG, ZIP, both `.deb` files, the npm tarball
   and the checksums to a draft release, verifies their sizes and digests through the API, and
   only then publishes the release. Tags with a suffix such as `-beta` produce pre-releases. A
   complete published release is never modified; a rerun skips it.
4. `npm-publish` runs only when the repository variable `NPM_PUBLISH` is `true`. It checks the
   public release and that the npm tarball asset matches the built tarball byte for byte, then
   publishes that tarball with provenance.

`.github/workflows/release-rehearsal.yml` exercises the same pipeline without a tag. It runs
only on a push to a `release-rehearsal/**` branch and calls the pipeline in rehearsal mode: it
builds and checks every artifact, uploads them to a temporary draft release, verifies them, then
deletes that draft. It never publishes a release, has no npm job and no `id-token` permission.

Automatic npm publishing is off unless the repository variable `NPM_PUBLISH` is `true`;
otherwise the verified npm tarball from the release is published by hand with two-factor
authentication.

npm dist-tags: a prerelease version such as `0.2.0-beta` is published with the dist-tag `beta`,
so `synora@beta` installs the newest beta. Until the first stable release, `latest` and `beta`
point to the newest beta, so the plain `npm install synora` installs it too. After a stable
release, `latest` points only to stable versions and `beta` to the current beta.

Prepare the version in both package manifests on `dev`, add the release notes file, then merge
into `main` by pull request after CI passes. Tag the verified merge commit and push only that tag.
Link to a specific beta on [GitHub Releases](https://github.com/AnnKuts/synora/releases) because
the latest stable release excludes pre-releases.

The original release titled `v0.1.0-beta` retains its [v0.1.0 tag and downloads](https://github.com/AnnKuts/synora/releases/tag/v0.1.0).
