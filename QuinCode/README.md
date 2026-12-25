# QuinCode

An all-in-one editor for game developers, built on Electron, React, shadcn/ui and Monaco.
It handles your code and also lets you inspect the assets a game is made of: textures, sprite sheets, 3D models, audio, video, shaders, PDFs and binaries.

## Features

**Editor**
- Monaco with one model per file: undo history, cursor and scroll position survive tab switches
- Chrome-style tabs: drag to reorder or move between groups, pin, preview (italic) tabs, middle-click to close, reopen a closed tab, overflow menu
- Split editor groups with resizable panes
- Breadcrumbs, Source / Split / Preview modes for Markdown, SVG and shaders
- Save, Don't Save or Cancel when you close unsaved work, plus a guard when the window closes
- Optional anime background image behind the editor

**Workbench**
- Command palette (`Ctrl/Cmd+P`):
  - files by default
  - `>` commands
  - `:` go to line
  - `@` symbols in the current file
  - `#` symbols across the workspace
- Explorer:
  - lazy tree with keyboard navigation and multi-select
  - inline create and rename with name validation
  - drag and drop to move files; hold Alt or Ctrl to copy
  - `files.exclude` glob patterns
- Search across files:
  - match case, whole word, regex
  - include and exclude globs
  - replace in one file or in all files (undoable in open documents)
  - uses the native Rust index, with a JS fallback
- Outline view, Assets browser
- Terminal panel:
  - real PTY shells, with each shell detected per OS
  - multiple sessions and launch profiles
  - copy on select; follows the theme
- Problems panel (from Monaco diagnostics), Output log
- Status bar: Ln/Col, indentation, encoding, line endings, language, CPU and memory, problems
- Zen mode, maximized panel, sidebar on the left or right

**Asset viewers**
- Images:
  - zoom and pan, pixel grid, colour picker
  - sprite sheet slicer and animation preview
  - background removal
- SVG (source and preview), PDF, audio (waveform), video
- 3D models: glTF/GLB, FBX, OBJ+MTL, STL, DAE; sibling textures and `.bin` files are resolved
- Live GLSL shader preview with Shadertoy-style uniforms
- Binary viewer: hex view, plus header parsing for PE and other common formats
- Markdown preview (sanitised with DOMPurify)

**Settings**
- Settings editor:
  - about 100 settings in categories
  - search, a "Modified" view, per-setting and per-section reset
  - export and import, or open `settings.json` directly
- Keyboard shortcuts editor:
  - search and filters
  - QuinCode and VS Code presets
  - chord recorder with conflict warnings
- First-run setup: theme, accent colour, shortcut preset, background, auto save
- Settings are written atomically (temp file + rename) and debounced, so a crash can't corrupt them

## Development

```bash
npm install
npm run build:native:dev   # optional: native search engine (needs Rust)
npm run electron:dev       # Vite dev server + Electron
```

| Script | What it does |
|--------|--------------|
| `npm run electron:dev` | Run the app with hot reload |
| `npm run typecheck` | Type-check the renderer and the Electron main process |
| `npm test` | Unit tests (Vitest) |
| `npm run electron:build` | Release build: native module, type-check, bundle, installer |

### Layout

```
electron/            main process: windows, IPC (fs, search, terminal, settings), path guard, CLI, Discord
native/              Rust (napi) search engine: persistent index, file/content/symbol search
src/ui/
  boot.ts            startup: settings, appearance, commands, session restore
  commands/          command registry, built-in commands, keybinding dispatcher
  store/             zustand stores (editor, documents, workspace, settings, terminals, problems…)
  monaco/            Monaco setup and the keybinding bridge
  components/
    ui/              shadcn/ui primitives
    workbench/       title bar, activity bar, status bar, command palette, dialogs
    editor/          tab strip, editor groups, breadcrumbs
    sidebar/         explorer, search, outline, assets
    panel/           terminal, problems, output
    settings/        settings editor, keyboard shortcuts, welcome
    viewers/         image, sprite sheet, SVG, PDF, audio, video, 3D, shader, binary, markdown
tests/               Vitest unit tests
docs/                redesign plan, bug list, older notes
```

## Default shortcuts

`Mod` is Ctrl on Windows/Linux and Cmd on macOS. You can change every shortcut in **Keyboard Shortcuts** (`Mod+K Mod+S`).

| Action | Shortcut |
|--------|----------|
| Quick open / command palette | `Mod+P` / `Mod+Shift+P` |
| Go to symbol in file / workspace | `Mod+Shift+O` / `Mod+T` |
| Go to line | `Ctrl+G` |
| Find in files | `Mod+Shift+F` |
| New file / open / open folder | `Mod+N` / `Mod+O` / `Mod+K Mod+O` |
| Save | `Mod+S` |
| Close tab / reopen closed tab | `Mod+W` / `Mod+Shift+T` |
| Next tab | `Ctrl+Tab` |
| Split editor | `Mod+\` |
| Toggle sidebar / panel / terminal | `Mod+B` / `Mod+J` / ``Ctrl+` `` |
| Toggle Markdown/SVG/shader preview | `Mod+Shift+V` |
| Zen mode | `Mod+K Z` |
| Settings | `Mod+,` |

## Settings location

- Windows: `%APPDATA%/QuinCode/settings.json`
- macOS: `~/Library/Application Support/QuinCode/settings.json`
- Linux: `~/.config/quincode/QuinCode/settings.json`

## Linux build & CLI

```bash
npm run dist:linux          # builds native module, bundles, and packages AppImage + .deb
./cli/install-linux.sh      # installs `quin` CLI, .desktop entry, quincode:// protocol, and context menus
```

## License

MIT
