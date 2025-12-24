# QuinCode Editor

A lightweight, scalable code editor built with Electron and Monaco Editor.

## Features

- ⚡ **Fast & Lightweight** - Built on Electron with Vite for blazing fast performance
- 📝 **Monaco Editor** - Same powerful editor as VS Code
- 🎨 **Themes** - Dark and light themes with easy switching
- 📁 **File Explorer** - Browse and open project files
- 📑 **Multi-Tab Support** - Work on multiple files simultaneously
- 🔍 **Find & Replace** - Search within files with replace functionality
- ⚙️ **JSON Settings** - Fully customizable via JSON configuration
- 💾 **Auto-Save** - Never lose your work
- ⌨️ **Keyboard Shortcuts** - Efficient navigation and editing

## Quick Start

### Development

```bash
# Install dependencies
npm install

# Run in development mode
npm run electron:dev
```

### Production Build

```bash
# Build for production
npm run electron:build
```

## Keyboard Shortcuts

| Action | Windows/Linux | Mac |
|--------|--------------|-----|
| New File | Ctrl+N | Cmd+N |
| Open File | Ctrl+O | Cmd+O |
| Save | Ctrl+S | Cmd+S |
| Save As | Ctrl+Shift+S | Cmd+Shift+S |
| Close Tab | Ctrl+W | Cmd+W |
| Find | Ctrl+F | Cmd+F |
| Replace | Ctrl+H | Cmd+H |
| Next Tab | Ctrl+Tab | Cmd+Tab |
| Previous Tab | Ctrl+Shift+Tab | Cmd+Shift+Tab |
| Toggle Sidebar | Ctrl+B | Cmd+B |
| Settings | Ctrl+, | Cmd+, |

## Settings

Settings are stored in JSON format in your user data directory:
- Windows: `%APPDATA%/QuinCode/settings.json`
- Mac: `~/Library/Application Support/QuinCode/settings.json`
- Linux: `~/.config/QuinCode/settings.json`

### Available Settings

```json
{
  "editor": {
    "fontSize": 14,
    "fontFamily": "JetBrains Mono, Consolas, monospace",
    "tabSize": 2,
    "wordWrap": "on",
    "minimap": true,
    "autoSave": true,
    "autoSaveDelay": 1000,
    "lineNumbers": "on",
    "renderWhitespace": "selection"
  },
  "theme": {
    "current": "dark"
  }
}
```

## Supported Languages

QuinCode supports syntax highlighting for 50+ programming languages including:

- JavaScript/TypeScript
- Python
- HTML/CSS/SCSS
- JSON/YAML
- Markdown
- C/C++/C#
- Java
- Go
- Rust
- Ruby
- PHP
- SQL
- And many more...

## License

MIT
