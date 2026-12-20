#!/usr/bin/env bash
set -euo pipefail

TARGET_PATH="${1:-}"
if [ -n "$TARGET_PATH" ]; then
  CANDIDATES=("$TARGET_PATH")
else
  CANDIDATES=(
    "${HOME}/.local/bin/stranger"
    "/opt/homebrew/bin/stranger"
    "/usr/local/bin/stranger"
  )
fi

REMOVED=0
for entry in "${CANDIDATES[@]}"; do
  if [ -L "$entry" ]; then
    DEST="$(readlink "$entry" || true)"
    case "$DEST" in
      */Contents/MacOS/Stranger|*/stranger-macos-host|*/.nsh/signed/*-macos-host)
        rm -f "$entry"
        echo "✓ Removed symlink ${entry} -> ${DEST}"
        REMOVED=1
        ;;
      *)
        echo "Skipped symlink ${entry} -> ${DEST} (not owned by Stranger)"
        ;;
    esac
  elif [ -f "$entry" ]; then
    if grep -q "STRANGER_CLI_BINARY_V1" "$entry" 2>/dev/null; then
      rm -f "$entry"
      echo "✓ Removed legacy binary ${entry}"
      REMOVED=1
    else
      echo "Skipped ${entry} (not a Stranger CLI binary)"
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
  echo "No installed stranger CLI found; cleaned receipt files."
else
  echo "✓ Uninstalled stranger CLI with zero residue."
fi
