#!/usr/bin/env bash
# Remove QuinCode CLI symlink and Linux desktop/protocol integration installed by install-linux.sh.
set -euo pipefail

INSTALL_DIR="${QUINCODE_BIN_DIR:-$HOME/.local/bin}"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_PATH="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps/quincode.png"

remove_if_exists() {
    if [[ -e "$1" || -L "$1" ]]; then
        rm -f "$1"
        echo "Removed: $1"
    fi
}

remove_if_exists "$INSTALL_DIR/quin"
remove_if_exists "$APPS_DIR/quincode.desktop"
remove_if_exists "$ICON_PATH"
remove_if_exists "${XDG_DATA_HOME:-$HOME/.local/share}/nautilus/scripts/Open in QuinCode"
remove_if_exists "${XDG_DATA_HOME:-$HOME/.local/share}/nemo/actions/quincode.nemo_action"
remove_if_exists "${XDG_DATA_HOME:-$HOME/.local/share}/kio/servicemenus/quincode.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
fi

echo "QuinCode Linux CLI and desktop integration removed."
