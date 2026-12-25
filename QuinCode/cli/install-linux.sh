#!/usr/bin/env bash
# Complete QuinCode CLI and desktop integration installer for Linux.
# Sets up:
#   - `quin` command in ~/.local/bin
#   - .desktop entry with quincode:// protocol handler and common code MIME types
#   - Application icon in hicolor icon theme
#   - Optional file manager context menu entries (Nautilus, Nemo, Dolphin)
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS_DIR="$DATA_HOME/applications"
ICON_DIR="$DATA_HOME/icons/hicolor/256x256/apps"

SKIP_CONTEXT_MENU=0
SKIP_PROTOCOL=0
for arg in "$@"; do
    case "$arg" in
        --skip-context-menu) SKIP_CONTEXT_MENU=1 ;;
        --skip-protocol) SKIP_PROTOCOL=1 ;;
        -h|--help)
            echo "Usage: $0 [--skip-context-menu] [--skip-protocol]"
            exit 0
            ;;
    esac
done

chmod +x "$SCRIPT_DIR/quin" "$SCRIPT_DIR/install-cli.sh" "$SCRIPT_DIR/uninstall-cli.sh"
"$SCRIPT_DIR/install-cli.sh"

# Locate QuinCode executable for desktop entry.
EXEC_BIN=""
for candidate in \
    "$SCRIPT_DIR/../quincode" \
    "$SCRIPT_DIR/../QuinCode" \
    "$SCRIPT_DIR/../../quincode" \
    "$SCRIPT_DIR/../../QuinCode" \
    "$SCRIPT_DIR/../release/linux-unpacked/quincode" \
    "/opt/QuinCode/quincode" \
    "/usr/lib/quincode/quincode" \
    "$HOME/Applications/QuinCode.AppImage"
do
    if [[ -x "$candidate" ]]; then
        EXEC_BIN="$(readlink -f "$candidate")"
        break
    fi
done

if [[ -z "$EXEC_BIN" ]]; then
    EXEC_BIN="${QUINCODE_BIN_DIR:-$HOME/.local/bin}/quin"
fi

# Install icon if bundled.
for icon_src in \
    "$SCRIPT_DIR/../public/icon.png" \
    "$SCRIPT_DIR/../build/icon.png" \
    "$SCRIPT_DIR/../../public/icon.png"
do
    if [[ -f "$icon_src" ]]; then
        mkdir -p "$ICON_DIR"
        cp -f "$icon_src" "$ICON_DIR/quincode.png"
        echo "Installed icon: $ICON_DIR/quincode.png"
        break
    fi
done

# Install desktop entry.
mkdir -p "$APPS_DIR"
MIME_TYPES="text/plain;text/x-csrc;text/x-c++src;text/x-chdr;text/x-python;text/x-rust;text/x-go;text/x-java;text/javascript;application/javascript;application/typescript;application/json;text/markdown;text/html;text/css;application/xml;application/x-yaml;"
if [[ "$SKIP_PROTOCOL" -eq 0 ]]; then
    MIME_TYPES="x-scheme-handler/quincode;$MIME_TYPES"
fi

cat > "$APPS_DIR/quincode.desktop" <<EOF
[Desktop Entry]
Name=QuinCode
GenericName=Code Editor
Comment=All-in-one game development code editor
Exec="$EXEC_BIN" %U
Icon=quincode
Terminal=false
Type=Application
StartupNotify=true
StartupWMClass=QuinCode
Categories=Development;IDE;TextEditor;
MimeType=$MIME_TYPES
Actions=new-window;

[Desktop Action new-window]
Name=New Window
Exec="$EXEC_BIN" --new-window %U
Icon=quincode
EOF
echo "Installed desktop entry: $APPS_DIR/quincode.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
fi

if [[ "$SKIP_PROTOCOL" -eq 0 ]] && command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default quincode.desktop x-scheme-handler/quincode >/dev/null 2>&1 || true
    echo "Registered protocol handler: quincode://"
fi

# Optional file-manager context menus.
if [[ "$SKIP_CONTEXT_MENU" -eq 0 ]]; then
    # Nautilus (GNOME)
    if command -v nautilus >/dev/null 2>&1; then
        NAUTILUS_DIR="$DATA_HOME/nautilus/scripts"
        mkdir -p "$NAUTILUS_DIR"
        cat > "$NAUTILUS_DIR/Open in QuinCode" <<EOF
#!/usr/bin/env sh
exec "$EXEC_BIN" "\$@"
EOF
        chmod +x "$NAUTILUS_DIR/Open in QuinCode"
        echo "Installed Nautilus script: $NAUTILUS_DIR/Open in QuinCode"
    fi

    # Nemo (Cinnamon)
    if command -v nemo >/dev/null 2>&1; then
        NEMO_DIR="$DATA_HOME/nemo/actions"
        mkdir -p "$NEMO_DIR"
        cat > "$NEMO_DIR/quincode.nemo_action" <<EOF
[Nemo Action]
Name=Open in QuinCode
Comment=Open selected files or folder in QuinCode
Exec="$EXEC_BIN" %F
Icon-Name=quincode
Selection=any
Extensions=any;
EOF
        echo "Installed Nemo action: $NEMO_DIR/quincode.nemo_action"
    fi

    # Dolphin (KDE)
    if command -v dolphin >/dev/null 2>&1; then
        KIO_DIR="$DATA_HOME/kio/servicemenus"
        mkdir -p "$KIO_DIR"
        cat > "$KIO_DIR/quincode.desktop" <<EOF
[Desktop Entry]
Type=Service
MimeType=inode/directory;application/octet-stream;text/plain;
Actions=OpenInQuinCode;

[Desktop Action OpenInQuinCode]
Name=Open in QuinCode
Icon=quincode
Exec="$EXEC_BIN" %F
EOF
        chmod +x "$KIO_DIR/quincode.desktop"
        echo "Installed Dolphin service menu: $KIO_DIR/quincode.desktop"
    fi
fi

echo ""
echo "QuinCode is now integrated with your Linux desktop!"
