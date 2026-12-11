#!/usr/bin/env bash
set -euo pipefail

REPO="${STRANGER_CORE_REPO:-meritozh/stranger-core}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "→ Downloading LibMihomo.xcframework from ${REPO}..."
mkdir -p "${ROOT_DIR}/apple/Frameworks"

gh release download --repo "$REPO" --pattern "LibMihomo.xcframework.zip" --dir "$TMP_DIR" --clobber

rm -rf "${ROOT_DIR}/apple/Frameworks/LibMihomo.xcframework"
unzip -q "${TMP_DIR}/LibMihomo.xcframework.zip" -d "${ROOT_DIR}/apple/Frameworks"

echo "✓ Installed LibMihomo.xcframework -> ${ROOT_DIR}/apple/Frameworks/LibMihomo.xcframework"
ls -1 "${ROOT_DIR}/apple/Frameworks/LibMihomo.xcframework"