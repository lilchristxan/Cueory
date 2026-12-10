#!/bin/sh
# TEMPORARY PROBE, never merged. A stand-in "browser": says what it was started with.
echo "args: $*"
echo "DISPLAY=${DISPLAY:-unset} XAUTHORITY=${XAUTHORITY:-unset}"
for fd in 0 1 2 3 4 5 6 7 8 9; do
  if [ -e "/proc/$$/fd/$fd" ]; then echo "fd $fd: $(readlink "/proc/$$/fd/$fd")"; else echo "fd $fd: closed"; fi
done
if command -v xdpyinfo >/dev/null 2>&1; then xdpyinfo 2>&1 | grep -m3 'name of display\|dimensions\|unable'; fi
ls /tmp/.X11-unix 2>&1 | tr '\n' ' '; echo
