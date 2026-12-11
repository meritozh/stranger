#!/usr/bin/env bash
set -euo pipefail

FORCE="${FORCE:-0}"
for arg in "$@"; do
  case "$arg" in
    -f|--force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force|-f]"
      echo "Builds macOS, iOS device, and iOS simulator PacketTunnel.appex extensions."
      echo "Skips targets whose inputs (Swift source, Info.plist, LibMihomo slice, toolchain) are unchanged."
      exit 0
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${ROOT_DIR}/apple/PacketTunnel/PacketTunnelProvider.swift"
PLIST_IOS="${ROOT_DIR}/apple/PacketTunnel/Info-iOS.plist"
PLIST_MAC="${ROOT_DIR}/apple/PacketTunnel/Info-macOS.plist"
XCFRAMEWORK="${ROOT_DIR}/apple/Frameworks/LibMihomo.xcframework"
SCRIPT_SELF="${ROOT_DIR}/scripts/build-extensions.sh"
SWIFTC_VER="$(xcrun swiftc --version 2>&1 | head -n 1)"

find_slice() {
  local PATTERN="$1"
  find "$XCFRAMEWORK" -maxdepth 1 -type d -name "${PATTERN}" 2>/dev/null | head -n 1 || true
}

slice_fingerprint() {
  local SLICE_DIR="$1"
  if [ -z "$SLICE_DIR" ] || [ ! -d "$SLICE_DIR" ]; then
    echo "no-libmihomo"
    return
  fi
  local BIN
  BIN="$(find "$SLICE_DIR" -type f -name 'LibMihomo' 2>/dev/null | head -n 1 || true)"
  if [ -n "$BIN" ] && [ -f "$BIN" ]; then
    shasum -a 256 "$BIN" | awk '{print $1}'
  else
    echo "slice-present:$(basename "$SLICE_DIR")"
  fi
}

compute_fingerprint() {
  local TARGET_KEY="$1"
  local PLIST="$2"
  local SLICE_DIR="$3"
  {
    echo "target=${TARGET_KEY}"
    echo "swiftc=${SWIFTC_VER}"
    echo "slice=$(slice_fingerprint "$SLICE_DIR")"
    shasum -a 256 "$SRC" "$PLIST" "$SCRIPT_SELF"
  } | shasum -a 256 | awk '{print $1}'
}

build_ios_slice() {
  local SDK="$1"
  local TARGET="$2"
  local OUT_SUBDIR="$3"
  local SLICE_PATTERN="$4"

  local OUT_DIR="${ROOT_DIR}/apple/build/${OUT_SUBDIR}"
  local APPEX_DIR="${OUT_DIR}/PacketTunnel.appex"
  local STAMP_FILE="${OUT_DIR}/.build.stamp"
  mkdir -p "$APPEX_DIR"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "$SLICE_PATTERN")"
  local FP
  FP="$(compute_fingerprint "${SDK}:${TARGET}" "$PLIST_IOS" "$SLICE_DIR")"

  if [ "$FORCE" != "1" ] && [ -x "${APPEX_DIR}/PacketTunnel" ] && [ -f "${APPEX_DIR}/Info.plist" ] && [ -f "$STAMP_FILE" ]; then
    if [ "$(cat "$STAMP_FILE")" = "$FP" ]; then
      echo "✓ ${OUT_SUBDIR}/PacketTunnel.appex is up to date, skipping build."
      return
    fi
  fi

  local EXTRA_FLAGS=()
  if [ -n "$SLICE_DIR" ] && [ -d "$SLICE_DIR" ]; then
    EXTRA_FLAGS+=(-F "$SLICE_DIR" -framework LibMihomo -framework Foundation -framework NetworkExtension -lresolv)
    echo "→ Building ${OUT_SUBDIR}/PacketTunnel.appex WITH LibMihomo ($(basename "$SLICE_DIR"))..."
  else
    EXTRA_FLAGS+=(-framework Foundation -framework NetworkExtension)
    echo "→ Building ${OUT_SUBDIR}/PacketTunnel.appex without LibMihomo (run scripts/fetch-core.sh)..."
  fi

  xcrun -sdk "$SDK" swiftc \
    -target "$TARGET" \
    -module-name PacketTunnel \
    -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -Xlinker -rpath -Xlinker @executable_path/Frameworks \
    -Xlinker -rpath -Xlinker @executable_path/../../Frameworks \
    "${EXTRA_FLAGS[@]}" \
    "$SRC" \
    -o "${APPEX_DIR}/PacketTunnel"

  cp "$PLIST_IOS" "${APPEX_DIR}/Info.plist"
  printf '%s\n' "$FP" > "$STAMP_FILE"
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice() {
  local OUT_DIR="${ROOT_DIR}/apple/build/macos"
  local APPEX_DIR="${OUT_DIR}/PacketTunnel.appex"
  local STAMP_FILE="${OUT_DIR}/.build.stamp"
  mkdir -p "${APPEX_DIR}/Contents/MacOS"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "macos-arm64")"
  local FP
  FP="$(compute_fingerprint "macosx:arm64-apple-macos15.0" "$PLIST_MAC" "$SLICE_DIR")"

  if [ "$FORCE" != "1" ] && [ -x "${APPEX_DIR}/Contents/MacOS/PacketTunnel" ] && [ -f "${APPEX_DIR}/Contents/Info.plist" ] && [ -f "$STAMP_FILE" ]; then
    if [ "$(cat "$STAMP_FILE")" = "$FP" ]; then
      echo "✓ macos/PacketTunnel.appex is up to date, skipping build."
      return
    fi
  fi

  local EXTRA_FLAGS=()
  if [ -n "$SLICE_DIR" ] && [ -d "$SLICE_DIR" ]; then
    EXTRA_FLAGS+=(-F "$SLICE_DIR" -framework LibMihomo -framework Foundation -framework NetworkExtension -lresolv)
    echo "→ Building macos/PacketTunnel.appex WITH LibMihomo ($(basename "$SLICE_DIR"))..."
  else
    EXTRA_FLAGS+=(-framework Foundation -framework NetworkExtension)
    echo "→ Building macos/PacketTunnel.appex without LibMihomo (run scripts/fetch-core.sh)..."
  fi

  xcrun -sdk macosx swiftc \
    -target arm64-apple-macos15.0 \
    -module-name PacketTunnel \
    -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
    -Xlinker -rpath -Xlinker @executable_path/../../../../Frameworks \
    "${EXTRA_FLAGS[@]}" \
    "$SRC" \
    -o "${APPEX_DIR}/Contents/MacOS/PacketTunnel"

  cp "$PLIST_MAC" "${APPEX_DIR}/Contents/Info.plist"
  printf '%s\n' "$FP" > "$STAMP_FILE"
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice
build_ios_slice "iphoneos" "arm64-apple-ios15.0" "ios-iphoneos" "ios-arm64"
build_ios_slice "iphonesimulator" "arm64-apple-ios15.0-simulator" "ios-iphonesimulator" "ios-arm64*-simulator"