#!/bin/sh
set -eu
cd "$(dirname "$0")"
export THUNDERDRAW_PORT="${THUNDERDRAW_PORT:-50444}"
exec node replay.cjs
