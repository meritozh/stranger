#!/usr/bin/env bash
set -euo pipefail

TARGET_PATH="${1:-}"
if [ -n "$TARGET_PATH" ]; then
  CANDIDATES=("$TARGET_PATH")
else
  CANDIDATES=(
    "/opt/homebrew/bin/stranger"
    "/usr/local/bin/stranger"
    "${HOME}/.local/bin/stranger"
  )
fi

REMOVED=0
for bin in "${CANDIDATES[@]}"; do
  if [ -f "$bin" ]; then
    if grep -q "STRANGER_CLI_BINARY_V1" "$bin" 2>/dev/null; then
      rm -f "$bin"
      echo "✓ Removed ${bin}"
      REMOVED=1
    else
      echo "Skipped ${bin} (not a Stranger CLI binary)"
    fi
  fi
done

for data_dir in \
  "${HOME}/Library/Group Containers/group.io.augite.stranger/Stranger" \
  "${HOME}/Library/Application Support/io.augite.stranger"; do
  if [ -d "$data_dir" ]; then
    rm -f "${data_dir}/cli_install.json" "${data_dir}/.stranger.lock" 2>/dev/null || true
  fi
done

if [ "$REMOVED" = "0" ]; then
  echo "No installed stranger CLI binary found; cleaned receipt files."
else
  echo "✓ Uninstalled stranger CLI with zero residue."
fi
