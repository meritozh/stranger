#!/usr/bin/env bash
set -euo pipefail

FORCE="${FORCE:-0}"
for arg in "$@"; do
  case "$arg" in
    -f|--force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force|-f]"
      echo "Builds the standalone macOS stranger CLI binary into apple/build/macos/stranger-cli."
      exit 0
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MANIFEST="${ROOT_DIR}/ext/stranger-native/Cargo.toml"
OUT_DIR="${ROOT_DIR}/apple/build/macos"
OUT_BIN="${OUT_DIR}/stranger-cli"

mkdir -p "$OUT_DIR"

if [ "$FORCE" != "1" ] && [ -x "$OUT_BIN" ]; then
  NEWER="$(find "${ROOT_DIR}/ext/stranger-native/src" "${MANIFEST}" "${ROOT_DIR}/ext/stranger-native/build.rs" "${ROOT_DIR}/nsh.json" -newer "$OUT_BIN" 2>/dev/null | head -n 1 || true)"
  if [ -z "$NEWER" ]; then
    echo "✓ apple/build/macos/stranger-cli is up to date, skipping build."
    exit 0
  fi
fi

echo "→ Building standalone stranger CLI (release)..."
cargo build \
  --manifest-path "$MANIFEST" \
  --release \
  --no-default-features \
  --features cli \
  --bin stranger

BUILT_BIN="${ROOT_DIR}/ext/stranger-native/target/release/stranger"
if [ ! -x "$BUILT_BIN" ]; then
  echo "error: expected built binary at $BUILT_BIN" >&2
  exit 1
fi

TMP_BIN="${OUT_BIN}.tmp.$$"
cp "$BUILT_BIN" "$TMP_BIN"
chmod 0755 "$TMP_BIN"
mv -f "$TMP_BIN" "$OUT_BIN"
echo "✓ Built ${OUT_BIN} ($(du -h "$OUT_BIN" | awk '{print $1}'))"
