# QuinCode 2.0: Redesign and Fix Plan

Scope: a shadcn/ui redesign of every surface, a fix for every bug found in the audit, more performance, and more features.
Status legend: ⬜ planned · 🔄 in progress · ✅ done · ⏭ deferred (reason given)

---

## 1. Architecture changes

| # | Area | Today | New | Why |
|---|------|-------|-----|-----|
| A1 | UI framework | Vanilla TS that builds HTML strings with `innerHTML`; 34 components wired through `window.*` globals | **React 19 + shadcn/ui (Radix) + Tailwind v4** | shadcn needs React. It also gets rid of the HTML-injection class of bugs |
| A2 | State | Spread across class instances, `window.fileExplorer`, `window.globalSearch` | **Zustand stores**: `workspace`, `editor` (groups/tabs), `settings`, `ui` | A single source of truth with no globals |
| A3 | Commands | Each component registers its own `document.keydown` | **Command registry**: the palette, menus, shortcuts and context menus all call the same command ids | Shortcuts stop conflicting, and everything becomes searchable |
| A4 | Editor | One Monaco instance; `setValue()` when switching tabs (undo history lost) | **One Monaco model per file**, with view state (cursor/scroll/folds) saved per tab and models disposed on close | Undo survives tab switches, switching is faster, no leaks |
| A5 | Main process | One 1,800-line `main.ts` | Split into `electron/{main,windows,cli,security,ipc/*}.ts` | Easier to maintain and test |
| A6 | Security | `sandbox:false`, no path checks, `openExternal(anything)`, CSP allows `unsafe-eval` | Path guard limited to the workspace and user data; URL allow-list; navigation blocked; DOMPurify on markdown; stricter CSP | Closes the "malicious README → shell command" chain |
| A7 | CSS | 24 legacy CSS files (≈9k lines), `shadcn.css` missing (404) | Tailwind tokens in a single `globals.css` | One design system |
| A8 | Window chrome | Native frame with a separate HTML menubar | **Frameless window with Chrome-style tab strip in the title bar** (`titleBarStyle: hidden` + overlay on Win/Linux, traffic lights on macOS) | Matches your screenshot |
| A9 | Platform | Windows only (PowerShell, `.dll`, `\\` paths) | Windows, macOS and Linux: shell auto-detection, `.dll/.dylib/.so`, separator-agnostic paths | Mac port |

## 2. UI redesign, surface by surface (shadcn components used)

| # | Surface | Today | New design | shadcn / libs |
|---|---------|-------|------------|---------------|
| U1 | **Tabs** | Flat VS Code tabs with a broken close button | **Chrome-style tabs** from your screenshot: rounded top, inverted bottom curves that blend into the editor, file icon, dirty dot that turns into × on hover, + button, middle-click close, drag to reorder or to another group, scroll on overflow, pinned tabs, preview (italic) tabs | ContextMenu, Tooltip |
| U2 | Title bar | Menu + random icon buttons | Logo · Menubar (File/Edit/Selection/View/Go/Terminal/Help) · centered **command search pill** · layout toggles | Menubar, Button, Kbd |
| U3 | Activity bar | none | Vertical icon rail: Explorer, Search, Assets, Source info, Settings (bottom) | Tooltip, Toggle |
| U4 | Explorer | `innerHTML` tree, folders collapse on every refresh, wrong icons | Lazy-loaded tree, keyboard navigation, inline rename, new file/folder inline, multi-select, right-click menu, collapse all, reveal active file, "Open Editors" section | ContextMenu, Collapsible, ScrollArea, Input |
| U5 | Search view | Modal palette; results lose line numbers | Sidebar view: query, match case / whole word / regex toggles, include/exclude globs, results grouped by file with highlighted line previews, click to jump to the line | Input, Toggle, Collapsible, Badge |
| U6 | **Command palette** | Partial | `Ctrl+Shift+P` commands · `Ctrl+P` fuzzy file open · `:` go to line · `@` symbol | Command (cmdk), Dialog, Kbd |
| U7 | Editor area | Single group with a fragile split system | Resizable split groups (right/down), breadcrumbs, empty-group watermark with shortcuts | Resizable, Breadcrumb |
| U8 | Bottom panel | Terminal only, Windows only | Tabs: **Terminal** (multiple, per-OS shell picker), **Output** (app log), **Problems** (Monaco markers) | Tabs, Select, Button |
| U9 | Status bar | Crowded, Discord always shown | Left: branch/workspace, problems count. Right: Ln/Col, indent, encoding, EOL, language picker, CPU/RAM, notifications bell. Each item can be toggled | Popover, DropdownMenu |
| U10 | **Settings app** | Single long scroll, values wrong (e.g. Line Numbers shows Off), several do nothing | **Full settings app**: left nav by category, live search across all settings, each row shows the control, description and a "modified" dot with per-setting reset, **JSON view**, import/export, changes apply instantly (no Save button) | Dialog, Input, Switch, Select, Slider, RadioGroup, ScrollArea, Badge, Tabs |
| U11 | Keyboard shortcuts | Separate panel with its own styling | Inside the Settings app: searchable table, record a new binding by pressing keys, conflict warning, preset switcher (QuinCode / VS Code / Custom) | Command, Kbd, Dialog |
| U12 | Welcome / start | Static | Start page in the editor area: open folder/file, **recent projects**, quick actions, first-run shortcut preset picker | Card, Button, Kbd |
| U13 | Dialogs | Custom HTML modals | Unsaved changes (Save / Don't Save / Cancel), delete confirmation, large or binary file warning | AlertDialog |
| U14 | Notifications | Mixed alerts and console | Toasts with actions | Sonner |
| U15 | Viewers | Each with its own toolbar style | Shared toolbar for image, 3D, audio, PDF, binary and markdown | Button, ToggleGroup, Slider, Tooltip |
| U16 | Light theme | Partial | Full light/dark token sets; Monaco theme follows | — |

## 3. Settings app: categories and settings

✚ = new setting · 🔧 = existing but broken (fixed)

| Category | Settings |
|----------|----------|
| **Appearance** | Color theme (Dark / Light / System) ✚ · Accent color ✚ · UI density (compact/comfortable) ✚ · UI font size ✚ · Code theme (QuinCode / Tokyo Night / Atom / Ghost / custom VS Code JSON) 🔧 · Sidebar position (left/right) ✚ · Show activity bar / status bar ✚ |
| **Editor** | Font family 🔧 · Font size 🔧 · Line height ✚ · Font ligatures ✚ · Tab size 🔧 · Insert spaces ✚ · Word wrap 🔧 · Line numbers (on/off/relative) 🔧 · Minimap 🔧 · Render whitespace 🔧 · Cursor style / blinking ✚ · Smooth scrolling ✚ · Bracket pair colorization ✚ · Indent guides ✚ · Sticky scroll ✚ · Format on save / paste ✚ · Trim trailing whitespace ✚ · Insert final newline ✚ · Auto-closing brackets ✚ · Smart Enter (auto-indent) 🔧 |
| **Files** | Auto-save (off / after delay / on focus change) 🔧 · Auto-save delay 🔧 · Excluded files/folders globs ✚ · Confirm delete ✚ · Default EOL ✚ · Large-file threshold ✚ · Restore open tabs on start ✚ |
| **Workbench** | Tab style (Chrome / compact) ✚ · Preview tabs ✚ · Tab close button position ✚ · Breadcrumbs ✚ · Open new tabs after the active tab ✚ · Restore layout ✚ |
| **Editor background** | Enable · image gallery · position · opacity · size · rotation · flip 🔧 (kept from your existing feature, now in its own section) |
| **Terminal** | Default shell (auto-detected list) ✚ · Font size ✚ · Cursor style ✚ · Scrollback ✚ · Copy on select ✚ |
| **Assets / Game dev** | 3D viewer: grid, axes, background, auto-rotate, wireframe default ✚ · Image viewer: checkerboard, pixel-art (nearest) scaling ✚ · Audio: auto-play, loop ✚ · Background remover quality / format 🔧 |
| **Status bar** | Show CPU 🔧 · RAM 🔧 · line count 🔧 · Discord 🔧 · cursor position ✚ |
| **Integrations** | Discord Rich Presence on/off ✚ (connects only when enabled), show file name, show workspace name ✚ |
| **Keyboard shortcuts** | Preset, searchable list, record binding, reset (see U11) |
| **Advanced** | Hardware acceleration ✚ · Developer tools ✚ · Open settings JSON · Reset all |

## 4. New features ("more powerful")

| # | Feature | Notes |
|---|---------|-------|
| F1 | **Command palette + quick open + go to line + go to symbol** | Powered by the Rust index |
| F2 | **Workspace find-in-files** (regex, case, word, globs) | Rust search, off the main thread |
| F3 | **Split editors** right/down with drag-to-split | |
| F4 | **Assets view** | Grid of every image / model / audio file in the project, with thumbnails, filter by type |
| F5 | **Sprite sheet / animation previewer** | Set frame size or rows×cols, then play / step / fps / loop; pixel-perfect zoom |
| F6 | **GLSL shader live preview** | `.frag/.glsl/.fs`: live WebGL preview with `iTime/iResolution/iMouse`, recompiles while you type, shows compile errors |
| F7 | 3D viewer upgrades | STL + Collada loaders, external glTF `.bin` and textures, OBJ+MTL, grid/axes, stats (verts/tris/materials), animation clip picker |
| F8 | Image viewer upgrades | Checkerboard, pixel grid at high zoom, color picker (hex/rgba), nearest-neighbour scaling, image info |
| F9 | Audio waveform | Waveform drawn with seek on click |
| F10 | Multiple terminals per OS | bash/zsh/fish/pwsh/cmd detection |
| F11 | Restore session | Reopens workspace, tabs, cursor positions, layout |
| F12 | Unsaved-changes guard | On tab close **and** on window close |
| F13 | Zen mode, toggle sidebar/panel, maximize panel | |
| F14 | Problems panel | Monaco diagnostics for TS/JS/JSON/CSS/HTML |

## 5. Performance

| # | Item |
|---|------|
| P1 | Search index built **once**, cached, updated from the file watcher; queries run as async napi tasks (today every keystroke re-walks the whole disk on the main thread) |
| P2 | Lazy directory loading (one level per expand) instead of an eager depth-5 tree |
| P3 | Binary IPC with `Uint8Array` instead of `number[]` (≈9× smaller) |
| P4 | Async file reads with a size check up front; no `readFileSync` in handlers |
| P5 | Monaco models reused per file; viewers created lazily and disposed (GPU and audio leaks fixed) |
| P6 | Pixi / Three render loops run only while visible |
| P7 | Code-split heavy viewers (Three, Pixi, pdf.js, image editor, bg-removal) so startup loads only the shell |
| P8 | Remove the startup benchmark (200 stat calls on each window) |

## 6. Bugs found (audit), all to be fixed

See [`BUGS_FOUND.md`](./BUGS_FOUND.md) for the full verified list with file:line references.
Summary by area:

| Area | 🔴 High | 🟠 Medium | 🟡 Low | Worst ones |
|------|------|--------|-----|-------|
| A. Main process + Rust | 7 | 21 | 8 | `openExternal` + no navigation guard → code execution; New File wipes existing file; search re-walks the disk per keystroke on the main thread; path traversal |
| B. Editor / tabs / splits / explorer | 7 | 16 | 7 | File names injected as HTML; **Ctrl+S on an image wipes it**; unsaved edits lost on tab switch; close prompt ignored; tree collapses on every auto-save |
| C. Asset viewers | 5 | 13 | 8 | Markdown XSS → shell; fake GIF/BMP/ICO export deletes original; audio/3D keep running after close; GPU leaks |
| D. Settings / shortcuts / search / terminal | 5 | 15 | 9 | Settings file corruption from slider write storms; Ctrl+C/V/Z swallowed; shortcuts dead while typing; Discord broadcasts even when "off" |
| **Total** | **24** | **65** | **32** | **121 verified bugs** |

## 7. Cleanup

| # | Item |
|---|------|
| C1 | Delete stale compiled `electron/main.js`, `preload.js`, `discord.js` |
| C2 | Move the 25 dev-note `.md` files into `docs/notes/` |
| C3 | Remove dead modules (`keybindings.ts`, unused integration shims) and dead IPC (`features:*`, `search:*:deprecated`) |
| C4 | Fix Rust warnings; `cargo clippy` clean |
| C5 | Tests for the stores, command registry, path guard and settings merge |
