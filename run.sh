#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if command -v node >/dev/null 2>&1; then
  exec node ngl.mjs "$@"
fi
exec /Applications/ChatGPT.app/Contents/Resources/node ngl.mjs "$@"
