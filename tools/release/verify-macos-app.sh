#!/bin/sh
set -eu

version="$(node -p "require('./package.json').version")"
app="release/mac-arm64/synora.app"
dmg="release/synora-${version}-arm64.dmg"
zip="release/synora-${version}-arm64.zip"

test -d "$app"
lipo "$app/Contents/MacOS/synora" -verify_arch arm64
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$version"
test "$(plutil -extract SynoraLaunchProtocol raw "$app/Contents/Info.plist")" = "1"
test "$(plutil -type SynoraLaunchProtocol "$app/Contents/Info.plist")" = "integer"
codesign --verify --deep --strict --verbose=2 "$app"
node tools/release/verify-fuses.mjs "$app"
/usr/libexec/PlistBuddy -c 'Print :ElectronAsarIntegrity:Resources/app.asar:hash' "$app/Contents/Info.plist" | grep -Eq '^[0-9a-f]{64}$'
test ! -e "$app/Contents/Resources/app-update.yml"
hdiutil verify "$dmg"
unzip -t "$zip" >/dev/null

workdir="$(mktemp -d)"
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -rf "$workdir"' EXIT
ditto "$app" "$workdir/synora.app"
cp -R examples/notes "$workdir/vault"
log="$workdir/launch.log"
(cd / && exec env -i HOME="$HOME" PATH=/usr/bin:/bin "$workdir/synora.app/Contents/MacOS/synora" --user-data-dir="$workdir/profile" --dir "$workdir/vault" >"$log" 2>&1) &
pid=$!
expected="synora: 7 notes, "
elapsed=0
until grep -q "$expected" "$log"; do
  if ! kill -0 "$pid" 2>/dev/null || [ "$elapsed" -ge 60 ]; then
    cat "$log" >&2
    echo "the packaged app did not report the example vault within 60 s" >&2
    exit 1
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done
cat "$log"
