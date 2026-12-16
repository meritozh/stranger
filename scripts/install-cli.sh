#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_DIR="${1:-}"

if [ -z "$TARGET_DIR" ]; then
  if [ -d "/opt/homebrew/bin" ] && [ -w "/opt/homebrew/bin" ]; then
    TARGET_DIR="/opt/homebrew/bin"
  elif [ -d "/usr/local/bin" ] && [ -w "/usr/local/bin" ]; then
    TARGET_DIR="/usr/local/bin"
  else
    TARGET_DIR="${HOME}/.local/bin"
  fi
fi

"${ROOT_DIR}/scripts/build-cli.sh"

mkdir -p "$TARGET_DIR"
SRC_BIN="${ROOT_DIR}/apple/build/macos/stranger-cli"
DEST_BIN="${TARGET_DIR}/stranger"
TMP_BIN="${DEST_BIN}.tmp.$$"

cp "$SRC_BIN" "$TMP_BIN"
chmod 0755 "$TMP_BIN"
mv -f "$TMP_BIN" "$DEST_BIN"

echo "✓ Installed stranger CLI to ${DEST_BIN}"
case ":${PATH}:" in
  *":${TARGET_DIR}:"*) ;;
  *)
    echo "Note: ${TARGET_DIR} is not in PATH. Add it in your shell if needed:"
    echo "  export PATH=\"${TARGET_DIR}:\$PATH\""
    ;;
esac
