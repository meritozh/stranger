#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_DIR="${1:-}"
APP_EXEC="${STRANGER_APP_EXEC:-/Applications/Stranger.app/Contents/MacOS/Stranger}"

if [ -z "$TARGET_DIR" ]; then
  if [ -d "/opt/homebrew/bin" ] && [ -w "/opt/homebrew/bin" ]; then
    TARGET_DIR="/opt/homebrew/bin"
  elif [ -d "/usr/local/bin" ] && [ -w "/usr/local/bin" ]; then
    TARGET_DIR="/usr/local/bin"
  else
    TARGET_DIR="${HOME}/.local/bin"
  fi
fi

mkdir -p "$TARGET_DIR"
DEST_LINK="${TARGET_DIR}/stranger"

if [ -x "$APP_EXEC" ]; then
  rm -f "$DEST_LINK"
  ln -s "$APP_EXEC" "$DEST_LINK"
  echo "✓ Linked stranger CLI: ${DEST_LINK} -> ${APP_EXEC}"
else
  echo "Note: ${APP_EXEC} not found; building standalone dev binary instead."
  "${ROOT_DIR}/scripts/build-cli.sh"
  SRC_BIN="${ROOT_DIR}/apple/build/macos/stranger-cli"
  TMP_BIN="${DEST_LINK}.tmp.$$"
  cp "$SRC_BIN" "$TMP_BIN"
  chmod 0755 "$TMP_BIN"
  mv -f "$TMP_BIN" "$DEST_LINK"
  echo "✓ Installed dev stranger CLI to ${DEST_LINK}"
fi

case ":${PATH}:" in
  *":${TARGET_DIR}:"*) ;;
  *)
    echo "Note: ${TARGET_DIR} is not in PATH. Add it in your shell if needed:"
    echo "  export PATH=\"${TARGET_DIR}:\$PATH\""
    ;;
esac
