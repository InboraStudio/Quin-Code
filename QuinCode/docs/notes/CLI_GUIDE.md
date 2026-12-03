# QuinCode CLI Guide

Welcome to QuinCode! This guide will help you use the QuinCode Command Line Interface (CLI) and Windows integration features.

## Table of Contents

- [Installation](#installation)
- [CLI Usage](#cli-usage)
- [Windows Context Menu](#windows-context-menu)
- [File Associations](#file-associations)
- [Protocol Handler](#protocol-handler)
- [Feature Flags](#feature-flags)
- [Troubleshooting](#troubleshooting)
- [Uninstallation](#uninstallation)

---

## Installation

### Automatic Installation (Recommended)

If you installed QuinCode using the Windows installer (`.exe`), the CLI and Windows integrations should already be set up.

### Manual Installation

To manually install the CLI and Windows integrations:

1. Open PowerShell as Administrator (recommended, but user-level installation is possible)
2. Navigate to the QuinCode installation directory:
   ```powershell
   cd "C:\Program Files\QuinCode"
   ```
3. Run the installer:
   ```powershell
   .\cli\install-all.ps1
   ```

### Selective Installation

You can install individual features:

```powershell
# Install only CLI to PATH
.\cli\install-cli.ps1

# Install only context menus
.\cli\register-context-menu.ps1

# Install only file associations
.\cli\register-file-associations.ps1

# Install only protocol handler
.\cli\register-protocol.ps1
```

---

## CLI Usage

The `quin` command allows you to open files and folders in QuinCode from any directory.

### Basic Commands

```bash
# Open current directory
quin .

# Open a specific file
quin myfile.js

# Open a specific folder
quin C:\Projects\MyApp

# Open in a new window
quin -n .
quin --new-window C:\Projects

# Show version
quin --version
quin -v

# Show help
quin --help
quin -h
```

### Examples

```bash
# Open the current directory in QuinCode
cd C:\MyProject
quin .

# Open multiple files (opens first file, others ignored for now)
quin index.html style.css script.js

# Open folder in new window while keeping current window
quin -n C:\AnotherProject
```

### PowerShell Alternative

If you prefer PowerShell, you can use the `.ps1` version:

```powershell
# Same functionality, PowerShell syntax
& quin.ps1 .
& quin.ps1 -Path C:\project -NewWindow
```

---

## Windows Context Menu

QuinCode adds convenient "Open with QuinCode" options to the Windows Explorer context menu.

### For Files

1. Right-click any file in Windows Explorer
2. Select **"Open with QuinCode"**
3. The file opens in QuinCode

### For Folders

1. Right-click any folder in Windows Explorer
2. Select **"Open Folder in QuinCode"**
3. The folder opens as a workspace in QuinCode

### In Directory Background

1. Open any folder in Windows Explorer
2. Right-click on empty space (background)
3. Select **"Open Folder in QuinCode"**
4. The current folder opens in QuinCode

---

## File Associations

QuinCode registers itself as an available editor for many file types.

### Supported File Types

- **Code**: `.js`, `.jsx`, `.ts`, `.tsx`, `.py`, `.java`, `.cpp`, `.c`, `.cs`, `.go`, `.rs`, `.php`, `.rb`, etc.
- **Web**: `.html`, `.css`, `.scss`, `.vue`, `.svelte`
- **Config**: `.json`, `.yaml`, `.xml`, `.toml`, `.env`
- **Documents**: `.md`, `.txt`, `.log`
- **Scripts**: `.sh`, `.ps1`, `.bat`

### Setting QuinCode as Default Editor

1. Right-click a file (e.g., `.js` file)
2. Select **"Open with"** → **"Choose another app"**
3. Select **"QuinCode"** from the list
4. Check **"Always use this app to open .[ext] files"**
5. Click **OK**

### One-Time Open

If you don't want to set QuinCode as default:

1. Right-click the file
2. Select **"Open with"** → **"QuinCode"**

---

## Protocol Handler

The `quincode://` protocol allows opening files and folders from browsers, emails, or other applications.

### URL Format

```
quincode://open?path=<path>
quincode://file?path=<path>&line=<line>
quincode://folder?path=<path>
```

### Examples

```html
<!-- In an HTML file or web page -->
<a href="quincode://open?path=C:\Projects\MyApp">Open MyApp in QuinCode</a>

<!-- Open specific file -->
<a href="quincode://file?path=C:\test.js">Open test.js</a>

<!-- Open file at specific line (future feature) -->
<a href="quincode://file?path=C:\app.js&line=42">Go to line 42</a>
```

### From Command Line

```bash
# Windows command prompt or PowerShell
start "quincode://open?path=C:\MyProject"
```

### Use Cases

- Documentation with deep links to code
- Project management tools integration
- Custom scripts and automation
- Web-based dashboards for developers

---

## Feature Flags

QuinCode uses feature flags to enable/disable certain behaviors at runtime.

### Feature Flag File Location

```
%APPDATA%\QuinCode\features.json
```

### Available Flags

```json
{
  "cliSupport": true,              // Enable/disable CLI functionality
  "cliReuseWindow": true,          // Reuse existing window or open new
  "cliVerboseLogging": false,      // Log CLI arguments for debugging
  "contextMenuEnabled": true,      // Enable context menus
  "fileAssociationsEnabled": true, // Enable file associations
  "protocolHandlerEnabled": true   // Enable protocol handler
}
```

### Modifying Flags

1. Navigate to `%APPDATA%\QuinCode`
2. Open `features.json` in a text editor
3. Change `true` to `false` (or vice versa) for any flag
4. Save the file
5. Restart QuinCode

### Example: Disable CLI Window Reuse

To always open new windows when using CLI:

```json
{
  "cliReuseWindow": false
}
```

Now `quin .` will always open a new window instead of reusing the existing one.

---

## Troubleshooting

### "quin" command not found

**Solution:**
1. Restart your terminal/command prompt
2. If still not working, refresh PATH:
   ```powershell
   $env:Path = [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + [System.Environment]::GetEnvironmentVariable("Path","Machine")
   ```
3. Verify installation:
   ```powershell
   Get-Command quin
   ```

### Context menu not appearing

**Solution:**
1. Re-run the installer:
   ```powershell
   .\cli\register-context-menu.ps1
   ```
2. Restart Windows Explorer:
   - Press `Ctrl+Shift+Esc` (Task Manager)
   - Find "Windows Explorer"
   - Right-click → Restart

### File association not working

**Solution:**
1. Check if QuinCode is in the "Open With" list
2. Re-run:
   ```powershell
   .\cli\register-file-associations.ps1
   ```
3. Try manually setting default application (see [File Associations](#file-associations))

### Protocol URL not working

**Solution:**
1. Check feature flags (`protocolHandlerEnabled` should be `true`)
2. Re-register protocol:
   ```powershell
   .\cli\register-protocol.ps1
   ```
3. Restart browser

### QuinCode opens but folder/file doesn't load

**Possible causes:**
- Path contains special characters or spaces (ensure quotes)
- Path doesn't exist
- Insufficient permissions

**Solution:**
- Use absolute paths
- Check file/folder existence
- Run CLI with verbose logging:
  1. Edit `%APPDATA%\QuinCode\features.json`
  2. Set `"cliVerboseLogging": true`
  3. Check console output in QuinCode

---

## Uninstallation

### Remove All Integrations

```powershell
.\cli\uninstall-cli.ps1
```

This removes:
- QuinCode from PATH
- Context menu entries
- File associations
- Protocol handler

### Selective Uninstall

```powershell
# Remove only from PATH
.\cli\install-cli.ps1 -Uninstall

# Remove only context menus
.\cli\register-context-menu.ps1 -Uninstall

# Remove only file associations
.\cli\register-file-associations.ps1 -Uninstall

# Remove only protocol handler
.\cli\register-protocol.ps1 -Uninstall
```

### Note

Uninstalling CLI features does **NOT** remove the QuinCode application itself. It only removes Windows integrations. To uninstall QuinCode completely, use Windows "Add or Remove Programs".

---

## Advanced Usage

### Scripting with QuinCode CLI

```batch
@echo off
REM Batch script to open project folders

echo Opening frontend...
quin C:\Projects\MyApp\frontend

echo Opening backend in new window...
quin -n C:\Projects\MyApp\backend

echo Done!
```

### PowerShell Script

```powershell
# Open all projects in a directory
Get-ChildItem C:\Projects -Directory | ForEach-Object {
    quin -n $_.FullName
}
```

### Creating Shortcuts

Create a desktop shortcut to open a specific folder:

1. Right-click desktop → New → Shortcut
2. Location: `"C:\Program Files\QuinCode\cli\quin.bat" "C:\MyProject"`
3. Name: "Open MyProject in QuinCode"
4. Change icon (optional): Browse to QuinCode.exe

---

## Support

For issues, feature requests, or contributions:

- GitHub: `https://github.com/inborastudio/quincode`
- Documentation: See project README

---

**Version**: 1.2.3  
**Last Updated**: 2026-01-09
