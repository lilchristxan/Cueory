#!/bin/sh
# Starts one browser on a virtual screen of its own.
#
# CI runs Firefox with real windows, because headless Firefox has no WebGL (playwright.config.ts). With two test
# workers on the one virtual screen that `xvfb-run` gives the whole test run, each worker's window sits on top of
# the other's, and a real pointer event from that screen reaches a page that never asked for it. Seen on 2026-12-10:
# `pointerout … to outside the page` in the middle of a held Anatomy Lab arrow, at the middle of the shared screen.
# So this script starts an X server (Xvfb) for this one browser and stops it when the browser exits.
#
# playwright.config.ts sets CUEORY_REAL_BROWSER to the browser Playwright would have started, and names this file as
# the one to start instead. Playwright drives the browser over two inherited pipes (file descriptors 3 and 4), so
# the browser is started straight from this script and not through `xvfb-run`: the `xvfb-run` on GitHub's runners
# (xvfb 2:21.1.22) keeps descriptor 3 for its own messages and closes it for the program it starts (`"$@" 3>&-`),
# and a browser started that way never hears Playwright (#1540, reverted in #1541).
set -eu

if [ -z "${CUEORY_REAL_BROWSER:-}" ]; then
  echo "firefox-own-display.sh: CUEORY_REAL_BROWSER is not set" >&2
  exit 64
fi

# Xvfb picks a free display number itself and writes it to this pipe once it accepts connections (-displayfd), so
# two browsers that start at the same moment can never take the same number, and nothing waits a fixed time.
ready=$(mktemp -d)
mkfifo "$ready/display"
# The screen is the size `xvfb-run` gives by default. The server gets none of the browser's pipes or outputs:
# Playwright must see those close when the browser exits.
Xvfb -displayfd 9 -screen 0 1280x1024x24 -nolisten tcp 9>"$ready/display" 3<&- 4>&- </dev/null >/dev/null 2>&1 &
server=$!
display=
read -r display <"$ready/display" || true
rm -rf "$ready"
if [ -z "$display" ]; then
  echo "firefox-own-display.sh: Xvfb did not start" >&2
  exit 69
fi

# Not `exec`: the script stays to stop the server once the browser has gone. When a browser will not close,
# Playwright kills this script's whole process group, and the server goes with it.
status=0
DISPLAY=":$display" "$CUEORY_REAL_BROWSER" "$@" || status=$?
kill "$server" 2>/dev/null || true
wait "$server" 2>/dev/null || true
exit "$status"
