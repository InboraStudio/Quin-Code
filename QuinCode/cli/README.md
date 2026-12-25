# QuinCode CLI - Quick Reference
 
## Installation

### Linux

```bash
# Full installation (CLI + .desktop entry + quincode:// protocol + file manager menus)
./cli/install-linux.sh

# Or install only the `quin` CLI into ~/.local/bin
./cli/install-cli.sh
```

### Windows

```powershell
# Full installation
.\cli\install-all.ps1

# Or install individually
.\cli\install-cli.ps1                    # Add to PATH
.\cli\register-context-menu.ps1          # Context menus
.\cli\register-file-associations.ps1     # File associations
.\cli\register-protocol.ps1              # Protocol handler
```

## CLI Commands

| Command | Description |
|---------|-------------|
| `quin .` | Open current directory |
| `quin file.js` | Open a file |
| `quin file.js:42:8` | Open a file at line 42, column 8 |
| `quin /path/to/folder` (or `C:\folder`) | Open a folder |
| `quin -n .` | Open in new window |
| `quin --version` | Show version |
| `quin --help` | Show help |

## Desktop Integration

### Linux
- Application launcher entry (`~/.local/share/applications/quincode.desktop`)
- Protocol handler (`quincode://`) via `xdg-mime`
- Context menu actions for Nautilus, Nemo, and Dolphin (when installed)

### Windows
- Right-click file → **"Open with QuinCode"**
- Right-click folder → **"Open Folder in QuinCode"**  
- Right-click empty space → **"Open Folder in QuinCode"**

### Protocol URLs
```
quincode://open?path=/home/user/project
quincode://file?path=/home/user/test.js&line=42
quincode://open?path=C:\project
quincode://file?path=C:\test.js&line=42
```

## Feature Flags

- Linux: `~/.config/quincode/QuinCode/features.json`
- Windows: `%APPDATA%\QuinCode\features.json`

```json
{
  "cliSupport": true,
  "cliReuseWindow": true,
  "cliVerboseLogging": false,
  "contextMenuEnabled": true,
  "fileAssociationsEnabled": true,
  "protocolHandlerEnabled": true
}
```

## Uninstall

### Linux

```bash
./cli/uninstall-cli.sh
```

### Windows

```powershell
.\cli\uninstall-cli.ps1
```

---

For full documentation, see [CLI_GUIDE.md](../docs/notes/CLI_GUIDE.md)
