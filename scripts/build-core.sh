#!/usr/bin/env bash
set -euo pipefail

FORCE="${FORCE:-0}"
for arg in "$@"; do
  case "$arg" in
    -f|--force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force|-f]"
      echo "Compiles the in-repo Rust meow-rs kernel (apple/stranger-core) for"
      echo "macOS arm64, iOS arm64, and iOS Simulator arm64, and packages"
      echo "apple/Frameworks/LibMeow.xcframework."
      exit 0
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CRATE_DIR="${ROOT_DIR}/apple/stranger-core"
FW_DIR="${ROOT_DIR}/apple/Frameworks"
XCFRAMEWORK="${FW_DIR}/LibMeow.xcframework"
PLIST="${XCFRAMEWORK}/Info.plist"
SCRIPT_SELF="${ROOT_DIR}/scripts/build-core.sh"

TARGETS=(
  "aarch64-apple-darwin"
  "aarch64-apple-ios"
  "aarch64-apple-ios-sim"
)

MACOS_MIN="${MACOSX_DEPLOYMENT_TARGET:-15.0}"
IOS_MIN="${IPHONEOS_DEPLOYMENT_TARGET:-15.0}"

# clang/CMake (used by boring-sys) rejects environments carrying multiple
# *_DEPLOYMENT_TARGET variables simultaneously. Unset them here and pass
# only the single matching variable per target below.
unset MACOSX_DEPLOYMENT_TARGET IPHONEOS_DEPLOYMENT_TARGET TVOS_DEPLOYMENT_TARGET

is_up_to_date() {
  [ "$FORCE" != "1" ] || return 1
  [ -f "$PLIST" ] || return 1
  [ "$SCRIPT_SELF" -nt "$PLIST" ] && return 1
  [ "${CRATE_DIR}/Cargo.toml" -nt "$PLIST" ] && return 1
  if [ -f "${CRATE_DIR}/Cargo.lock" ] && [ "${CRATE_DIR}/Cargo.lock" -nt "$PLIST" ]; then
    return 1
  fi

  local newest
  newest="$(find "${CRATE_DIR}/src" "${CRATE_DIR}/include" -type f -newer "$PLIST" 2>/dev/null | head -n 1 || true)"
  [ -z "$newest" ] || return 1

  for slice in macos-arm64 ios-arm64 ios-arm64-simulator; do
    [ -f "${XCFRAMEWORK}/${slice}/libstranger_core.a" ] || return 1
  done
  return 0
}

if is_up_to_date; then
  echo "✓ LibMeow.xcframework is already up to date, skipping build. (use --force to rebuild)"
  exit 0
fi

for target in "${TARGETS[@]}"; do
  if ! rustup target list --installed | grep -qx "$target"; then
    echo "→ Installing Rust target ${target}..."
    rustup target add "$target"
  fi
done

LIBS=()
for target in "${TARGETS[@]}"; do
  case "$target" in
    aarch64-apple-darwin)
      build_env=("MACOSX_DEPLOYMENT_TARGET=${MACOS_MIN}")
      ;;
    *)
      build_env=("IPHONEOS_DEPLOYMENT_TARGET=${IOS_MIN}")
      ;;
  esac

  echo "→ Building stranger-core (meow-rs) for ${target} (${build_env[*]})..."
  (
    cd "$CRATE_DIR"
    env "${build_env[@]}" cargo build --release --target "$target"
  )

  lib="${CRATE_DIR}/target/${target}/release/libstranger_core.a"
  if [ ! -f "$lib" ]; then
    echo "✗ Expected static library missing: ${lib}" >&2
    exit 1
  fi
  LIBS+=("$lib")
done

mkdir -p "$FW_DIR"
rm -rf "$XCFRAMEWORK" "${FW_DIR}/LibMihomo.xcframework"

HEADERS_STAGE="$(mktemp -d)"
trap 'rm -rf "$HEADERS_STAGE"' EXIT
cp "${CRATE_DIR}/include/stranger_core.h" "$HEADERS_STAGE/"
cp "${CRATE_DIR}/include/module.modulemap" "$HEADERS_STAGE/"

CREATE_ARGS=()
for lib in "${LIBS[@]}"; do
  CREATE_ARGS+=(-library "$lib" -headers "$HEADERS_STAGE")
done

echo "→ Packaging ${XCFRAMEWORK} (${#LIBS[@]} slices)..."
xcodebuild -create-xcframework "${CREATE_ARGS[@]}" -output "$XCFRAMEWORK"

touch "$PLIST"
echo "✓ Built ${XCFRAMEWORK}"
ls -1 "$XCFRAMEWORK"
