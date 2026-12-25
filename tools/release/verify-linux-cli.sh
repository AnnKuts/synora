#!/bin/sh
set -eu

app=/opt/synora/synora-desktop
here="$(cd "$(dirname "$0")/../.." && pwd)"
cli="$(command -v synora)"
echo "synora resolves to $cli -> $(readlink -f "$cli")"
case "$(readlink -f "$cli")" in
  /opt/synora/*) echo "synora resolves to the Desktop app" >&2; exit 1 ;;
esac
case "$cli" in
  /usr/bin/* | /usr/sbin/* | /bin/* | /sbin/*) echo "synora resolves to a system path" >&2; exit 1 ;;
esac
synora --help | grep -q 'Synora Desktop'

workdir="$(mktemp -d)"
home="$workdir/home"
one="$workdir/cli-vault-one"
two="$workdir/cli-vault-two"
mkdir "$home"
cp -R "$here/examples/notes" "$one"
cp -R "$here/examples/notes" "$two"
real_profile="${HOME:?}/.config/synora"
real_profile_before=absent
if [ -e "$real_profile" ]; then real_profile_before=present; fi

main_processes() {
  for pid in $(pgrep -f "^$app" || true); do
    if ! tr '\0' '\n' <"/proc/$pid/cmdline" 2>/dev/null | grep -q '^--type='; then
      printf '%s\n' "$pid"
    fi
  done
}

cleanup() {
  for pid in $(pgrep -f "^$app" || true); do kill "$pid" 2>/dev/null || true; done
  sleep 2
  for pid in $(pgrep -f "^$app" || true); do kill -9 "$pid" 2>/dev/null || true; done
  rm -rf "$workdir"
}
trap cleanup EXIT

cli_run() {
  env -u SYNORA_DESKTOP_PATH HOME="$home" XDG_CONFIG_HOME="$home/.config" \
    ELECTRON_RUN_AS_NODE=1 synora "$@"
}

wait_for_title() {
  elapsed=0
  until xwininfo -root -tree | grep -q "\"$1\""; do
    if [ "$elapsed" -ge 60 ]; then
      xwininfo -root -tree >&2 || true
      pgrep -af "^$app" >&2 || true
      echo "no window titled $1 within 60 s" >&2
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
  echo "window titled $1 after ${elapsed} s"
}

if [ -n "$(main_processes)" ]; then
  echo "a Synora Desktop process is already running: $(main_processes | tr '\n' ' ')" >&2
  exit 1
fi

start="$(date +%s)"
cli_run open "$one"
echo "synora open: exit 0 after $(($(date +%s) - start)) s"
first="$(main_processes)"
test -n "$first"
test "$(printf '%s\n' "$first" | wc -l)" -eq 1
echo "app main process: $first"
tr '\0' ' ' <"/proc/$first/cmdline"
echo
tr '\0' '\n' <"/proc/$first/cmdline" | grep -qx -- '--dir'
tr '\0' '\n' <"/proc/$first/cmdline" | grep -qx -- "$one"
if tr '\0' '\n' <"/proc/$first/environ" | grep -q '^ELECTRON_RUN_AS_NODE='; then
  echo "ELECTRON_RUN_AS_NODE reached the app" >&2
  exit 1
fi
wait_for_title cli-vault-one
test -d "$home/.config/synora"

start="$(date +%s)"
cli_run visualize "$two"
echo "synora visualize (hand-off): exit 0 after $(($(date +%s) - start)) s"
wait_for_title cli-vault-two
sleep 2
test "$(main_processes)" = "$first"
echo "still one app main process after the hand-off: $first"

cli_run visualize "$two"
sleep 2
test "$(main_processes)" = "$first"
echo "same-vault visualize kept the single instance"

status=0
env -u ELECTRON_RUN_AS_NODE HOME="$home" SYNORA_DESKTOP_PATH="$workdir/missing" synora open "$one" 2>"$workdir/override.txt" || status=$?
cat "$workdir/override.txt"
test "$status" -eq 1
grep -qx "Error: SYNORA_DESKTOP_PATH points to nothing: $workdir/missing" "$workdir/override.txt"
test "$(main_processes)" = "$first"

if [ "$real_profile_before" = absent ] && [ -e "$real_profile" ]; then
  echo "the real profile $real_profile was created" >&2
  exit 1
fi
echo "CLI to installed deb: discovery, launch, hand-off and override precedence verified"
