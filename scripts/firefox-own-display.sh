#!/bin/sh
# Starts one browser on a virtual screen of its own.
#
# CI runs Firefox with real windows, because headless Firefox has no WebGL (playwright.config.ts). With two test
# workers on the one virtual screen that `xvfb-run` gives the whole test run, each worker's window sits on top of
# the other's, and the pointer and the keyboard focus pass between them. `xvfb-run --auto-servernum` gives this
# browser a free display number and its own X server, and stops that server when the browser exits.
#
# playwright.config.ts sets CUEORY_REAL_BROWSER to the browser Playwright would have started, and names this file as
# the one to start instead. Playwright talks to the browser over inherited pipes, which pass through unchanged.
set -eu
if [ -z "${CUEORY_REAL_BROWSER:-}" ]; then
  echo "firefox-own-display.sh: CUEORY_REAL_BROWSER is not set" >&2
  exit 64
fi
exec xvfb-run --auto-servernum --server-args="-screen 0 1920x1200x24" "$CUEORY_REAL_BROWSER" "$@"
