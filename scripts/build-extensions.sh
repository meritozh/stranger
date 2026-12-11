#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${ROOT_DIR}/apple/PacketTunnel/PacketTunnelProvider.swift"
PLIST_IOS="${ROOT_DIR}/apple/PacketTunnel/Info-iOS.plist"
PLIST_MAC="${ROOT_DIR}/apple/PacketTunnel/Info-macOS.plist"
XCFRAMEWORK="${ROOT_DIR}/apple/Frameworks/LibMihomo.xcframework"

find_slice() {
  local PREFIX="$1"
  find "$XCFRAMEWORK" -maxdepth 1 -type d -name "${PREFIX}" 2>/dev/null | head -n 1 || true
}

build_ios_slice() {
  local SDK="$1"
  local TARGET="$2"
  local OUT_SUBDIR="$3"
  local SLICE_PREFIX="$4"

  local APPEX_DIR="${ROOT_DIR}/apple/build/${OUT_SUBDIR}/PacketTunnel.appex"
  mkdir -p "$APPEX_DIR"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "$SLICE_PREFIX")"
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
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice() {
  local APPEX_DIR="${ROOT_DIR}/apple/build/macos/PacketTunnel.appex"
  mkdir -p "${APPEX_DIR}/Contents/MacOS"

  local SLICE_DIR
  SLICE_DIR="$(find_slice "macos-arm64")"
  local EXTRA_FLAGS=()
  if [ -n "$SLICE_DIR" ] && [ -d "$SLICE_DIR" ]; then
    EXTRA_FLAGS+=(-F "$SLICE_DIR" -framework LibMihomo -framework Foundation -framework NetworkExtension -lresolv)
    echo "→ Building macos/PacketTunnel.appex WITH LibMihomo ($(basename "$SLICE_DIR"))..."
  else
    EXTRA_FLAGS+=(-framework Foundation -framework NetworkExtension)
    echo "→ Building macos/PacketTunnel.appex without LibMihomo (waiting for macos-arm64 slice)..."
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
  echo "✓ Built ${APPEX_DIR}"
}

build_macos_slice
build_ios_slice "iphoneos" "arm64-apple-ios15.0" "ios-iphoneos" "ios-arm64"
build_ios_slice "iphonesimulator" "arm64-apple-ios15.0-simulator" "ios-iphonesimulator" "ios-arm64*-simulator"