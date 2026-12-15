#!/bin/sh
# Runs the native export tests in an iPhone simulator.
# EDITOR_TEST_DEVICE is the id of the simulator; without it, the first available iPhone is used.
set -eu
cd "$(dirname "$0")"
device="${EDITOR_TEST_DEVICE:-$(xcrun simctl list devices available | grep -E '^ +iPhone' | head -1 | grep -oE '[0-9A-F-]{36}')}"
[ -n "$device" ] || { echo "No iPhone simulator is available." >&2; exit 1; }
build="${EDITOR_TEST_BUILD:-${TMPDIR:-/tmp}/editor-media-tests}"
mkdir -p "$build"
# Xcode makes the schemes of a package itself, and their names differ between versions.
xcodebuild -list >"$build/schemes.txt" 2>&1 || { cat "$build/schemes.txt"; exit 1; }
scheme="$(grep -oE '^ +EditorMedia(Tests(-Package)?)?$' "$build/schemes.txt" | tr -d ' ' | sort -r | head -1)"
[ -n "$scheme" ] || { cat "$build/schemes.txt"; exit 1; }
status=0
xcodebuild test -scheme "$scheme" -destination "platform=iOS Simulator,id=$device" \
  -derivedDataPath "$build" >"$build/test.txt" 2>&1 || status=$?
grep -E "error:|^Test Case.*(passed|failed)|frames of|Executed" "$build/test.txt" || true
[ "$status" = 0 ] || { tail -40 "$build/test.txt"; exit "$status"; }
# Xcode also ends well when it found no test at all. Every test in the folder has to be among the passed ones.
expected="$(cat EditorMediaTests/*.swift | grep -cE '^ *func test[A-Za-z0-9_]*\(' || true)"
passed="$(grep -oE "Test Case '[^']+' passed" "$build/test.txt" | sort -u | wc -l | tr -d ' ')"
echo "$passed of $expected native tests passed."
[ "$expected" -gt 0 ] && [ "$passed" -ge "$expected" ] || { echo "Not every native test ran." >&2; exit 1; }
