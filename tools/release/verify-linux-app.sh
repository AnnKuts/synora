#!/bin/sh
set -eu

if [ "$#" -ne 2 ] && [ "$#" -ne 3 ]; then
  echo "usage: $0 <executable> <resources folder> [expected WM_CLASS]" >&2
  exit 2
fi
executable="$1"
resources="$2"
wm_class="${3:-}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
version="$(sed -n 's/^  "version": "\([^"]*\)",$/\1/p' "$here/package.json")"
expected_protocol="{\"protocol\":1,\"version\":\"$version\"}"

test -n "$version"
test -x "$executable"
test "$(cat "$resources/launch-protocol.json")" = "$expected_protocol"
test ! -e "$resources/app-update.yml"
echo "launch protocol file: $(cat "$resources/launch-protocol.json")"

workdir="$(mktemp -d)"
pid=""
cleanup() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$workdir"
}
trap cleanup EXIT
cp -R "$here/examples/notes" "$workdir/vault"
mkdir "$workdir/home"
log="$workdir/launch.log"
(
  cd /
  exec env -i HOME="$workdir/home" PATH=/usr/bin:/bin \
    ${DISPLAY:+DISPLAY="$DISPLAY"} ${XAUTHORITY:+XAUTHORITY="$XAUTHORITY"} \
    "$executable" --user-data-dir="$workdir/profile" --dir "$workdir/vault" >"$log" 2>&1
) &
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

if [ -n "$wm_class" ]; then
  expected_class="\"$wm_class\", \"$wm_class\""
  matched=0
  elapsed=0
  while [ "$matched" -eq 0 ] && [ "$elapsed" -lt 30 ]; do
    windows=""
    foreign=0
    for id in $(xwininfo -root -children | sed -n 's/^ *\(0x[0-9a-f]*\) .*/\1/p'); do
      class="$(xprop -id "$id" WM_CLASS 2>/dev/null | sed -n 's/^WM_CLASS(STRING) = //p')"
      [ -n "$class" ] || continue
      state="$(xwininfo -id "$id" | sed -n 's/^ *Map State: //p')"
      windows="$windows
  $id WM_CLASS=$class map=$state"
      [ "$state" = "IsViewable" ] || continue
      if [ "$class" = "$expected_class" ]; then
        matched=$((matched + 1))
      else
        foreign=$((foreign + 1))
      fi
    done
    if [ "$matched" -eq 0 ]; then
      sleep 1
      elapsed=$((elapsed + 1))
    fi
  done
  echo "top-level X11 windows with WM_CLASS:$windows"
  if [ "$matched" -eq 0 ]; then
    echo "no mapped window has WM_CLASS $expected_class" >&2
    exit 1
  fi
  if [ "$foreign" -ne 0 ]; then
    echo "a mapped window has a WM_CLASS other than $expected_class" >&2
    exit 1
  fi
  echo "mapped windows with WM_CLASS $expected_class: $matched"
fi

descends() {
  current="$1"
  while [ -n "$current" ] && [ "$current" != "0" ] && [ "$current" != "1" ]; do
    if [ "$current" = "$pid" ]; then
      return 0
    fi
    current="$(sed -n 's/^PPid:[[:space:]]*//p' "/proc/$current/status" 2>/dev/null || true)"
  done
  return 1
}

launcher_pid_ns="$(readlink /proc/$$/ns/pid)"
launcher_net_ns="$(readlink /proc/$$/ns/net)"
isolated=0
filtered=0
elapsed=0
while [ "$filtered" -eq 0 ] && [ "$elapsed" -lt 30 ]; do
  isolated=0
  report=""
  for status in /proc/[0-9]*/status; do
    dir="${status%/status}"
    child="${dir#/proc/}"
    [ "$child" != "$pid" ] || continue
    descends "$child" || continue
    pidns="$(readlink "$dir/ns/pid" 2>/dev/null || true)"
    netns="$(readlink "$dir/ns/net" 2>/dev/null || true)"
    userns="$(readlink "$dir/ns/user" 2>/dev/null || true)"
    seccomp="$(sed -n 's/^Seccomp:[[:space:]]*//p' "$status" 2>/dev/null || true)"
    kind="$(tr '\0' '\n' <"$dir/cmdline" 2>/dev/null | sed -n 's/^--type=//p' | head -1)"
    report="$report
  $child type=$kind Seccomp=$seccomp user=$userns pid=$pidns net=$netns"
    if [ -n "$pidns" ] && [ "$pidns" != "$launcher_pid_ns" ] && [ -n "$netns" ] && [ "$netns" != "$launcher_net_ns" ]; then
      isolated=$((isolated + 1))
      if [ "$seccomp" = "2" ]; then
        filtered=$((filtered + 1))
      fi
    fi
  done
  if [ "$filtered" -eq 0 ]; then
    sleep 1
    elapsed=$((elapsed + 1))
  fi
done
echo "launcher pid=$launcher_pid_ns net=$launcher_net_ns; app processes:$report"
echo "processes in their own PID and network namespaces: $isolated; of them under a seccomp-bpf filter: $filtered"
if [ "$isolated" -eq 0 ]; then
  echo "no app process runs in its own PID and network namespace: the Chromium sandbox is off" >&2
  exit 1
fi
if [ "$filtered" -eq 0 ]; then
  echo "no sandboxed app process is under a seccomp-bpf filter: the Chromium sandbox is incomplete" >&2
  exit 1
fi
