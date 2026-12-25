#!/usr/bin/env bash
set -euo pipefail

FORCE="${FORCE:-0}"
for arg in "$@"; do
  case "$arg" in
    -f|--force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force|-f]"
      echo "Builds macOS, iOS device, and iOS simulator PacketTunnel.appex extensions."
      echo "Links statically against apple/Frameworks/LibMeow.xcframework (built via scripts/build-core.sh)."
      echo "Skips targets whose output is already newer than all source and framework inputs."
      exit 0
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${ROOT_DIR}/apple/PacketTunnel/PacketTunnelProvider.swift"
PLIST_IOS="${ROOT_DIR}/apple/PacketTunnel/Info-iOS.plist"
PLIST_MAC="${ROOT_DIR}/apple/PacketTunnel/Info-macOS.plist"
XCFRAMEWORK="${ROOT_DIR}/apple/Frameworks/LibMeow.xcframework"
SCRIPT_SELF="${ROOT_DIR}/scripts/build-extensions.sh"

find_slice() {
  local PATTERN="$1"
  find "$XCFRAMEWORK" -maxdepth 1 -type d -name "${PATTERN}" 2>/dev/null | head -n 1 || true
}

is_up_to_date() {
  local OUT_BIN="$1"
  local OUT_PLIST="$2"
  local IN_PLIST="$3"
  local SLICE_DIR="$4"

  [ "$FORCE" != "1" ] || return 1
  [ -x "$OUT_BIN" ] && [ -f "$OUT_PLIST" ] || return 1
  [ "$SRC" -nt "$OUT_BIN" ] && return 1
  [ "$IN_PLIST" -nt "$OUT_BIN" ] && return 1
  [ "$IN_PLIST" -nt "$OUT_PLIST" ] && return 1
  [ "$SCRIPT_SELF" -nt "$OUT_BIN" ] && return 1

  if [ -n "$SLICE_DIR" ] && [ -d "$SLICE_DIR" ]; then
    local LIB_FILE="${SLICE_DIR}/libstranger_core.a"
    local HDR_FILE="${SLICE_DIR}/Headers/stranger_core.h"
    if [ -f "$LIB_FILE" ] && [ "$LIB_FILE" -nt "$OUT_BIN" ]; then
      return 1
    fi
    if [ -f "$HDR_FILE" ] && [ "$HDR_FILE" -nt "$OUT_BIN" ]; then
      return 1
    fi
  fi

  return 0
}

build_ios_slice() {
  local SDK="$1"
  local TARGET="$2"
  local OUT_SUBDIR="$3"
  local SLICE_PATTERN="$4"

  local APPEX_DIR="${ROOT_DIR}/apple/build/${OUT_SUBDIR}/PacketTunnel.appex"
  local OUT_BIN="${APPEX_DIR}/PacketTunnel"
  local OUT_PLIST="${APPEX_DIR}/Info.plist"
  mkdir -p "$APPEX_DIR"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "$SLICE_PATTERN")"

  if is_up_to_date "$OUT_BIN" "$OUT_PLIST" "$PLIST_IOS" "$SLICE_DIR"; then
    echo "✓ ${OUT_SUBDIR}/PacketTunnel.appex is up to date, skipping build."
    return
  fi

  local EXTRA_FLAGS=()
  if [ -n "$SLICE_DIR" ] && [ -f "${SLICE_DIR}/libstranger_core.a" ]; then
    EXTRA_FLAGS+=(
      -I "${SLICE_DIR}/Headers"
      "${SLICE_DIR}/libstranger_core.a"
      -framework Foundation
      -framework NetworkExtension
      -framework Security
      -framework SystemConfiguration
      -lc++
      -lresolv
    )
    echo "→ Building ${OUT_SUBDIR}/PacketTunnel.appex WITH LibMeow ($(basename "$SLICE_DIR"))..."
  else
    EXTRA_FLAGS+=(-framework Foundation -framework NetworkExtension)
    echo "→ Building ${OUT_SUBDIR}/PacketTunnel.appex without LibMeow (run scripts/build-core.sh)..."
  fi

  xcrun -sdk "$SDK" swiftc \
    -O \
    -target "$TARGET" \
    -module-name PacketTunnel \
    -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -Xlinker -dead_strip \
    "${EXTRA_FLAGS[@]}" \
    "$SRC" \
    -o "$OUT_BIN"

  strip -x "$OUT_BIN"
  cp "$PLIST_IOS" "$OUT_PLIST"
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice() {
  local APPEX_DIR="${ROOT_DIR}/apple/build/macos/PacketTunnel.appex"
  local OUT_BIN="${APPEX_DIR}/Contents/MacOS/PacketTunnel"
  local OUT_PLIST="${APPEX_DIR}/Contents/Info.plist"
  mkdir -p "${APPEX_DIR}/Contents/MacOS"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "macos-arm64")"

  if is_up_to_date "$OUT_BIN" "$OUT_PLIST" "$PLIST_MAC" "$SLICE_DIR"; then
    echo "✓ macos/PacketTunnel.appex is up to date, skipping build."
    return
  fi

  local EXTRA_FLAGS=()
  if [ -n "$SLICE_DIR" ] && [ -f "${SLICE_DIR}/libstranger_core.a" ]; then
    EXTRA_FLAGS+=(
      -I "${SLICE_DIR}/Headers"
      "${SLICE_DIR}/libstranger_core.a"
      -framework Foundation
      -framework NetworkExtension
      -framework Security
      -framework SystemConfiguration
      -lc++
      -lresolv
    )
    echo "→ Building macos/PacketTunnel.appex WITH LibMeow ($(basename "$SLICE_DIR"))..."
  else
    EXTRA_FLAGS+=(-framework Foundation -framework NetworkExtension)
    echo "→ Building macos/PacketTunnel.appex without LibMeow (run scripts/build-core.sh)..."
  fi

  xcrun -sdk macosx swiftc \
    -O \
    -target arm64-apple-macos15.0 \
    -module-name PacketTunnel \
    -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -Xlinker -dead_strip \
    "${EXTRA_FLAGS[@]}" \
    "$SRC" \
    -o "$OUT_BIN"

  strip -x "$OUT_BIN"
  cp "$PLIST_MAC" "$OUT_PLIST"
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice
build_ios_slice "iphoneos" "arm64-apple-ios15.0" "ios-iphoneos" "ios-arm64"
build_ios_slice "iphonesimulator" "arm64-apple-ios15.0-simulator" "ios-iphonesimulator" "ios-arm64*-simulator"
