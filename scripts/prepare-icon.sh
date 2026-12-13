#!/usr/bin/env bash
# Prepares the platform-appropriate app icon at apple/build/app-icon.png.
#
# Workaround for nsh 0.9.0: nsh.json supports only a single "icon" PNG path for
# Apple targets and passes it straight into `sips` + `iconutil -c icns` on macOS
# without applying macOS HIG squircle masking, transparent margin, or drop shadow,
# whereas iOS requires the full-bleed opaque 1024x1024 PNG for actool.
set -euo pipefail

FORCE="${FORCE:-0}"
PLATFORM=""

usage() {
  cat <<'EOF'
Usage: ./scripts/prepare-icon.sh [macos|ios] [--force|-f]

Stages the platform-appropriate 1024x1024 app icon at apple/build/app-icon.png:
  - macos: 824x824 centered continuous squircle on a 1024x1024 transparent canvas
           with an Apple HIG downward drop shadow (cached at apple/build/macos/app-icon.png).
  - ios:   raw full-bleed opaque 1024x1024 PNG from assets/app-icon.png.

Defaults to $APPLE_SHIP_PLATFORM if set, otherwise macos.
EOF
}

for arg in "$@"; do
  case "$arg" in
    -f|--force)
      FORCE=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "✗ Unknown option: ${arg}" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [ -n "$PLATFORM" ]; then
        echo "✗ Unexpected extra argument: ${arg}" >&2
        usage >&2
        exit 1
      fi
      PLATFORM="$arg"
      ;;
  esac
done

PLATFORM="${PLATFORM:-${APPLE_SHIP_PLATFORM:-macos}}"
case "$PLATFORM" in
  macos|ios) ;;
  *)
    echo "✗ Unsupported platform '${PLATFORM}' (expected 'macos' or 'ios')." >&2
    exit 1
    ;;
esac

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC_ICON="${ROOT_DIR}/assets/app-icon.png"
BUILD_DIR="${ROOT_DIR}/apple/build"
MACOS_ICON="${BUILD_DIR}/macos/app-icon.png"
STAGED_ICON="${BUILD_DIR}/app-icon.png"
SCRIPT_SELF="${ROOT_DIR}/scripts/prepare-icon.sh"

if [ ! -f "$SRC_ICON" ]; then
  echo "✗ Missing source icon: ${SRC_ICON}" >&2
  exit 1
fi

stage_icon() {
  local SRC="$1"
  local LABEL="$2"
  if [ -f "$STAGED_ICON" ] && cmp -s "$SRC" "$STAGED_ICON"; then
    echo "✓ ${STAGED_ICON} already staged for ${LABEL}."
  else
    cp -f "$SRC" "$STAGED_ICON"
    echo "✓ Staged ${LABEL} icon -> ${STAGED_ICON}"
  fi
}

if [ "$PLATFORM" = "ios" ]; then
  mkdir -p "$BUILD_DIR"
  stage_icon "$SRC_ICON" "iOS"
  exit 0
fi

mkdir -p "${BUILD_DIR}/macos"

NEEDS_BUILD=0
if [ "$FORCE" = "1" ] || [ ! -f "$MACOS_ICON" ] || [ "$SRC_ICON" -nt "$MACOS_ICON" ] || [ "$SCRIPT_SELF" -nt "$MACOS_ICON" ]; then
  NEEDS_BUILD=1
fi

if [ "$NEEDS_BUILD" = "1" ]; then
  echo "→ Generating macOS HIG squircle icon -> ${MACOS_ICON}..."
  SWIFT_CACHE="${SWIFT_MODULE_CACHE_PATH:-/tmp/stranger-swift-module-cache}"
  mkdir -p "$SWIFT_CACHE"
  TMP_OUT="${MACOS_ICON}.tmp.$$"
  trap 'rm -f "$TMP_OUT"' EXIT

  xcrun swift -module-cache-path "$SWIFT_CACHE" - "$SRC_ICON" "$TMP_OUT" <<'SWIFT'
import Foundation
import CoreGraphics
import ImageIO
import QuartzCore
import UniformTypeIdentifiers

guard CommandLine.arguments.count >= 3 else {
    fputs("Usage: swift - <src> <dst>\n", stderr)
    exit(1)
}

let srcURL = URL(fileURLWithPath: CommandLine.arguments[1])
let dstURL = URL(fileURLWithPath: CommandLine.arguments[2])

guard let src = CGImageSourceCreateWithURL(srcURL as CFURL, nil),
      let cgSrc = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    fputs("Failed to load source icon at \(srcURL.path)\n", stderr)
    exit(1)
}

guard let srgb = CGColorSpace(name: CGColorSpace.sRGB) else {
    fputs("Failed to create sRGB color space\n", stderr)
    exit(1)
}

let canvas = 1024
guard let ctx = CGContext(
    data: nil,
    width: canvas,
    height: canvas,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: srgb,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
    fputs("Failed to create 1024x1024 sRGB CGContext\n", stderr)
    exit(1)
}

ctx.interpolationQuality = .high

let root = CALayer()
root.frame = CGRect(x: 0, y: 0, width: canvas, height: canvas)
root.contentsScale = 1.0

// macOS HIG standard icon grid: 824x824 continuous squircle centered in 1024x1024 canvas
// with a subtle downward drop shadow matching macOS 27 system app icons.
let iconRect = CGRect(x: 100, y: 100, width: 824, height: 824)
let radius: CGFloat = 213.5

let shadow = CALayer()
shadow.frame = iconRect
shadow.cornerRadius = radius
shadow.cornerCurve = .continuous
shadow.backgroundColor = CGColor(colorSpace: srgb, components: [0, 0, 0, 1])
shadow.shadowColor = CGColor(colorSpace: srgb, components: [0, 0, 0, 1])
shadow.shadowOpacity = 0.22
shadow.shadowOffset = CGSize(width: 0, height: -12)
shadow.shadowRadius = 15
root.addSublayer(shadow)

let card = CALayer()
card.frame = iconRect
card.cornerRadius = radius
card.cornerCurve = .continuous
card.masksToBounds = true
card.contents = cgSrc
card.contentsGravity = .resizeAspectFill
root.addSublayer(card)

root.render(in: ctx)

guard let outImage = ctx.makeImage(),
      let dest = CGImageDestinationCreateWithURL(dstURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
    fputs("Failed to create output PNG image\n", stderr)
    exit(1)
}

CGImageDestinationAddImage(dest, outImage, nil)
guard CGImageDestinationFinalize(dest) else {
    fputs("Failed to finalize PNG at \(dstURL.path)\n", stderr)
    exit(1)
}
SWIFT

  mv -f "$TMP_OUT" "$MACOS_ICON"
  trap - EXIT
else
  echo "✓ macOS icon is up to date, skipping generation."
fi

stage_icon "$MACOS_ICON" "macOS"
