#!/usr/bin/env bash
set -euo pipefail

FORCE="${FORCE:-0}"
for arg in "$@"; do
  case "$arg" in
    -f|--force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force|-f]"
      echo "Downloads LibMihomo.xcframework from STRANGER_CORE_REPO (default: meritozh/stranger-core)."
      echo "Skips downloading when local LibMihomo.xcframework is already newer than the latest release asset."
      exit 0
      ;;
  esac
done

REPO="${STRANGER_CORE_REPO:-meritozh/stranger-core}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
FW_DIR="${ROOT_DIR}/apple/Frameworks"
XCFRAMEWORK="${FW_DIR}/LibMihomo.xcframework"
PLIST="${XCFRAMEWORK}/Info.plist"

mkdir -p "$FW_DIR"

REMOTE_META="$(
  gh release view --repo "$REPO" --json tagName,assets \
    --jq '.tagName as $tag | (.assets[] | select(.name == "LibMihomo.xcframework.zip") | "\($tag)|\(.updatedAt)")' \
    2>/dev/null || true
)"

if [ -z "$REMOTE_META" ]; then
  echo "✗ Failed to query latest LibMihomo.xcframework.zip release from ${REPO}" >&2
  exit 1
fi

REMOTE_TAG="${REMOTE_META%%|*}"
REMOTE_UPDATED="${REMOTE_META#*|}"
REMOTE_EPOCH="$(date -ju -f "%Y-%m-%dT%H:%M:%SZ" "$REMOTE_UPDATED" +%s)"

if [ "$FORCE" != "1" ] && [ -f "$PLIST" ]; then
  LOCAL_EPOCH="$(stat -f %m "$PLIST")"
  if [ "$LOCAL_EPOCH" -ge "$REMOTE_EPOCH" ]; then
    echo "✓ LibMihomo.xcframework (${REMOTE_TAG}) is already up to date, skipping download. (use --force to re-download)"
    exit 0
  fi
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "→ Downloading LibMihomo.xcframework (${REMOTE_TAG}) from ${REPO}..."
gh release download "$REMOTE_TAG" --repo "$REPO" --pattern "LibMihomo.xcframework.zip" --dir "$TMP_DIR" --clobber

rm -rf "$XCFRAMEWORK"
unzip -q "${TMP_DIR}/LibMihomo.xcframework.zip" -d "$FW_DIR"
touch "$PLIST"
find "$XCFRAMEWORK" -type f -name 'LibMihomo' -exec touch {} +

echo "✓ Installed LibMihomo.xcframework (${REMOTE_TAG}) -> ${XCFRAMEWORK}"
ls -1 "$XCFRAMEWORK"