# QuinCode CLI - Quick Reference
 
## Installation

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
| `quin C:\folder` | Open a folder |
| `quin -n .` | Open in new window |
| `quin --version` | Show version |
| `quin --help` | Show help |

## Windows Integration

### Context Menus
- Right-click file → **"Open with QuinCode"**
- Right-click folder → **"Open Folder in QuinCode"**  
- Right-click empty space → **"Open Folder in QuinCode"**

### Protocol URLs
```
quincode://open?path=C:\project
quincode://file?path=C:\test.js&line=42
```

## Feature Flags

Edit `%APPDATA%\QuinCode\features.json`:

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

```powershell
.\cli\uninstall-cli.ps1
```

---

For full documentation, see [CLI_GUIDE.md](../CLI_GUIDE.md)
