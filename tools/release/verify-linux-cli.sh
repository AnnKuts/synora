#!/bin/sh
set -eu

app=/opt/synora/synora-desktop
here="$(cd "$(dirname "$0")/../.." && pwd)"
workdir="$(mktemp -d)"
home="$workdir/home"
one="$workdir/cli-vault-one"
two="$workdir/cli-vault-two"
diagnosed=no

app_processes() {
  for dir in /proc/[0-9]*; do
    if [ "$(readlink "$dir/exe" 2>/dev/null || true)" = "$app" ]; then
      printf '%s\n' "${dir#/proc/}"
    fi
  done
}

command_line() {
  printf ' %s ' "$(tr '\0' ' ' <"/proc/$1/cmdline" 2>/dev/null || true)"
}

main_processes() {
  for pid in $(app_processes); do
    case "$(command_line "$pid")" in
      *' --type='*) ;;
      *) printf '%s\n' "$pid" ;;
    esac
  done
}

diagnose() {
  [ "$diagnosed" = no ] || return 0
  diagnosed=yes
  echo "::group::diagnostics" >&2
  echo "processes running $app:" >&2
  for pid in $(app_processes); do
    echo "  $pid ppid=$(sed -n 's/^PPid:[[:space:]]*//p' "/proc/$pid/status" 2>/dev/null) $(command_line "$pid")" >&2
  done
  echo "windows:" >&2
  xwininfo -root -tree 2>&1 | grep -v '(has no name)' | head -60 >&2 || true
  echo "profile:" >&2
  ls -la "$home/.config/synora" >&2 2>/dev/null || echo "  $home/.config/synora missing" >&2
  sudo -n journalctl -k --no-pager 2>/dev/null | grep -i -e apparmor -e synora | tail -20 >&2 || true
  for pid in $(app_processes); do kill "$pid" 2>/dev/null || true; done
  echo "direct start of $app --dir $one (same environment, separate profile, 15 s):" >&2
  env -u ELECTRON_RUN_AS_NODE HOME="$home" XDG_CONFIG_HOME="$home/.config" \
    "$app" --user-data-dir="$workdir/diagnostic-profile" --dir "$one" >"$workdir/direct.log" 2>&1 &
  direct=$!
  waited=0
  while kill -0 "$direct" 2>/dev/null && [ "$waited" -lt 15 ]; do
    sleep 1
    waited=$((waited + 1))
  done
  if kill -0 "$direct" 2>/dev/null; then
    echo "  still running after 15 s" >&2
    kill "$direct" 2>/dev/null || true
  else
    wait "$direct" || echo "  exited with $?" >&2
  fi
  tail -40 "$workdir/direct.log" >&2 || true
  echo "::endgroup::" >&2
}

fail() {
  echo "FAILED: $*" >&2
  diagnose
  exit 1
}

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then diagnose; fi
  for pid in $(app_processes); do kill "$pid" 2>/dev/null || true; done
  waited=0
  while [ -n "$(app_processes)" ] && [ "$waited" -lt 10 ]; do
    sleep 1
    waited=$((waited + 1))
  done
  for pid in $(app_processes); do kill -9 "$pid" 2>/dev/null || true; done
  rm -rf "$workdir"
  exit "$status"
}
trap cleanup EXIT

wait_until() {
  label="$1"
  limit="$2"
  shift 2
  elapsed=0
  until "$@"; do
    if [ "$elapsed" -ge "$limit" ]; then
      fail "$label not reached within $limit s"
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
  echo "$label after ${elapsed} s"
}

has_window() {
  xwininfo -root -tree 2>/dev/null | grep -q "\"$1\""
}

one_main_process() {
  [ -n "$(main_processes)" ] && [ "$(main_processes | wc -l)" -eq 1 ]
}

cli_run() {
  env -u SYNORA_DESKTOP_PATH HOME="$home" XDG_CONFIG_HOME="$home/.config" \
    ELECTRON_RUN_AS_NODE=1 synora "$@"
}

cli="$(command -v synora)" || fail "synora is not on PATH"
echo "synora resolves to $cli -> $(readlink -f "$cli")"
case "$(readlink -f "$cli")" in
  /opt/synora/*) fail "synora resolves to the desktop app" ;;
esac
case "$cli" in
  /usr/bin/* | /usr/sbin/* | /bin/* | /sbin/*) fail "synora resolves to a system path" ;;
esac
synora --help | grep -q 'synora desktop' || fail "synora --help is not the CLI help"

mkdir "$home"
cp -R "$here/examples/notes" "$one"
cp -R "$here/examples/notes" "$two"
real_profile="${HOME:?}/.config/synora"
real_profile_before=absent
if [ -e "$real_profile" ]; then real_profile_before=present; fi

if [ -n "$(main_processes)" ]; then
  fail "a synora desktop process is already running: $(main_processes | tr '\n' ' ')"
fi

start="$(date +%s)"
cli_run open "$one" || fail "synora open exited with $?"
echo "synora open: exit 0 after $(($(date +%s) - start)) s"
wait_until "one app main process" 15 one_main_process
first="$(main_processes)"
echo "app main process: $first:$(command_line "$first")"
case "$(command_line "$first")" in
  *" --dir $one "*) ;;
  *) fail "the app was not started with --dir $one" ;;
esac
if tr '\0' '\n' <"/proc/$first/environ" | grep -q '^ELECTRON_RUN_AS_NODE='; then
  fail "ELECTRON_RUN_AS_NODE reached the app"
fi
wait_until "window titled cli-vault-one" 60 has_window cli-vault-one
test -d "$home/.config/synora" || fail "the isolated profile $home/.config/synora was not created"

start="$(date +%s)"
cli_run visualize "$two" || fail "synora visualize exited with $?"
echo "synora visualize (hand-off): exit 0 after $(($(date +%s) - start)) s"
wait_until "window titled cli-vault-two" 60 has_window cli-vault-two
wait_until "one app main process after the hand-off" 15 one_main_process
test "$(main_processes)" = "$first" || fail "main processes after the hand-off: $(main_processes | tr '\n' ' ')"
echo "still one app main process after the hand-off: $first"

cli_run visualize "$two" || fail "same-vault synora visualize exited with $?"
has_window cli-vault-two || fail "the window no longer shows cli-vault-two"
wait_until "one app main process after the same-vault visualize" 15 one_main_process
test "$(main_processes)" = "$first" || fail "main processes after the same-vault visualize: $(main_processes | tr '\n' ' ')"
echo "same-vault visualize kept the single instance"

status=0
env -u ELECTRON_RUN_AS_NODE HOME="$home" SYNORA_DESKTOP_PATH="$workdir/missing" synora open "$one" 2>"$workdir/override.txt" || status=$?
cat "$workdir/override.txt"
test "$status" -eq 1 || fail "SYNORA_DESKTOP_PATH to a missing path exited with $status"
grep -qx "Error: SYNORA_DESKTOP_PATH points to nothing: $workdir/missing" "$workdir/override.txt" ||
  fail "unexpected SYNORA_DESKTOP_PATH message"
test "$(main_processes)" = "$first" || fail "the override run changed the app processes"

if [ "$real_profile_before" = absent ] && [ -e "$real_profile" ]; then
  fail "the real profile $real_profile was created"
fi
echo "CLI to installed deb: discovery, launch, hand-off and override precedence verified"
