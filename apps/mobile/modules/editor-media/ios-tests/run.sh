#!/bin/sh
# Runs the native export tests in an iPhone simulator.
# EDITOR_TEST_DEVICE is the id of the simulator; without it, the first available iPhone is used.
set -eu
cd "$(dirname "$0")"
device="${EDITOR_TEST_DEVICE:-$(xcrun simctl list devices available | grep -E '^ +iPhone' | head -1 | grep -oE '[0-9A-F-]{36}')}"
[ -n "$device" ] || { echo "No iPhone simulator is available." >&2; exit 1; }
exec xcodebuild test -quiet -scheme EditorMediaTests -destination "platform=iOS Simulator,id=$device" \
  -derivedDataPath "${EDITOR_TEST_BUILD:-${TMPDIR:-/tmp}/editor-media-tests}"
