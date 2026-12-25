#!/usr/bin/env bash
# Install the `quin` command into the user's PATH on Linux.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
LAUNCHER="$SCRIPT_DIR/quin"
INSTALL_DIR="${QUINCODE_BIN_DIR:-$HOME/.local/bin}"

if [[ ! -f "$LAUNCHER" ]]; then
    echo "Error: launcher not found at $LAUNCHER" >&2
    exit 1
fi

chmod +x "$LAUNCHER"
mkdir -p "$INSTALL_DIR"
ln -sf "$LAUNCHER" "$INSTALL_DIR/quin"

echo "Installed: $INSTALL_DIR/quin -> $LAUNCHER"

case ":$PATH:" in
    *":$INSTALL_DIR:"*)
        echo "Ready! Run: quin ."
        ;;
    *)
        echo ""
        echo "Note: $INSTALL_DIR is not currently on your PATH."
        echo "Add this line to your ~/.bashrc or ~/.zshrc:"
        echo "  export PATH=\"$INSTALL_DIR:\$PATH\""
        ;;
esac
