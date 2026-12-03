# QuinCode: Verified Bug List

Four parallel audits checked each finding against the code (Dec 2026 baseline, commit `780c82c`).
Severity: 🔴 high · 🟠 medium · 🟡 low. Status: ⬜ open · ✅ fixed · ♻️ fixed by rewrite (component replaced or feature removed)

**Status (Dec 2026, branch `claude/laughing-cannon-v2fopb`): all 121 items are closed.** Each ✅ row was re-checked against the new code.

## A. Main process (Electron) and Rust native module

| ID | Sev | Where | Problem | Fix |
|----|-----|-------|---------|-----|
| A1 | 🔴 | main.ts:1663 | `shell:openExternal` opens **any** URL (`file://…exe`, `ms-msdt:`, UNC). Any renderer XSS becomes code execution | ✅ Allow-list http/https/mailto |
| A2 | 🔴 | main.ts:33-43 + 10 handlers | Path "validation" only checks the path is absolute; readImage/writeImage/readBinary/writeBinary/move/copy/createFolder/exists skip even that. `folderName: ../../x` escapes | ✅ One path guard limited to granted roots (workspace, opened files, userData) |
| A3 | 🔴 | main.ts:1021 | **New File with an existing name silently empties that file** (`writeFile` flag `w`) | ✅ flag `wx`, show an "already exists" error |
| A4 | 🔴 | main.ts:1135 | "Open in New Window" spawns a process that loses the single-instance lock, so the folder replaces the current workspace | ✅ Create the window in-process |
| A5 | 🔴 | engine.rs:296-365 | Search index init is a no-op; **every query re-walks the whole disk synchronously on the main thread** (UI freezes per keystroke); indexer/cache are dead code; `search:updateFile` does nothing | ✅ Persistent index + cache + async napi task + watcher updates |
| A6 | 🔴 | engine.rs:355 | Symbols never extracted, so `@symbol` search always returns 0 | ✅ Use the indexer that extracts symbols |
| A7 | 🟠 | engine.rs:340 | Exclusions are substring matches on the absolute path, so a workspace under `C:\builds\` returns nothing; `distance.ts` and `.github/` dropped | ✅ Match path components relative to the root |
| A8 | 🟠 | main.ts:1692 | Reads `r.result_type` but napi camel-cases it to `resultType`, so content results lose their line jump | ✅ Use camelCase |
| A9 | 🟠 | main.ts:292/344 | A single global `mainWindow`: with two windows, menus, CLI opens and watcher events go to the wrong window | ✅ Window registry, route by sender |
| A10 | 🟠 | main.ts:1713 | The instance that loses the lock keeps running (`app.quit()` is async): flashes a window, re-registers the protocol | ✅ `app.exit(0)` / early return |
| A11 | 🟠 | main.ts:1740 | `setAsDefaultProtocolClient` overwrites the installer's registry command; raw `quincode://` argv is never parsed | ✅ Parse argv entries that start with `quincode://` |
| A12 | 🟠 | main.ts:1744 | macOS `open-url` fires before `ready`, so `new BrowserWindow` throws and the URL is lost | ✅ Queue until ready |
| A13 | 🟠 | main.ts:189/1727 | Relative CLI paths are resolved against the wrong cwd; dev `electron .` opens folder `.` | ✅ `path.resolve(workingDirectory, arg)`; skip the app path |
| A14 | 🟠 | main.ts:254 | `cliSupport=false` + file association leaves a windowless background process | ✅ Fall back to `createWindow` |
| A15 | 🟠 | main.ts:793 | Watcher retry counter resets on every restart, giving an infinite restart loop | ✅ Count retries across restarts |
| A16 | 🟠 | main.ts:798 | `fs.watch({recursive})` throws on Linux (Electron 28); ignore filters use only `\\` | ✅ chokidar, separator-agnostic ignores |
| A17 | 🟠 | discord.ts:33 | An intentional disconnect auto-reconnects 2 s later | ✅ `userDisconnected` flag |
| A18 | 🟠 | discord.ts:58 | Retries reuse a client whose rejected promise is cached, so Discord can never connect if it wasn't running at launch | ✅ New client per attempt |
| A19 | 🟠 | file_system.rs:43 | Directory tree read synchronously and eagerly (depth 5, includes target/dist/venv); one EACCES fails the whole tree | ✅ Lazy per-level async reads, skip unreadable entries |
| A20 | 🟠 | main.ts:1062 | Copying a folder into itself recurses until ENAMETOOLONG | ✅ Reject when the destination is inside the source |
| A21 | 🟠 | main.ts:984/1051/1078 | Rename/move/copy **silently overwrite** existing files; move fails across drives (EXDEV) | ✅ Existence check; copy+unlink fallback |
| A22 | 🟠 | main.ts:94/157/1153 | Shallow settings merge drops nested defaults; defaults object mutated by reference; **concurrent non-atomic writes can corrupt settings.json, which is then reset to defaults** | ✅ Deep merge + serialised atomic write (tmp + rename) |
| A23 | 🟠 | main.ts:1153 | Renderer saves overwrite the window size/maximized state tracked by main | ✅ Main owns `window.*` |
| A24 | 🟠 | main.ts:1429 | PTYs not killed when the window closes; sends to a destroyed webContents throw; duplicate id orphans a process | ✅ Per-sender cleanup |
| A25 | 🟠 | preload.ts:10 | `workspacePath` not forwarded; **every** file read (previews, splits) is added to recents with sync I/O | ✅ Recents only for user opens; async |
| A26 | 🟠 | main.ts:1405/1415 | Terminal hard-coded to `cmd.exe`/`powershell.exe`/`USERPROFILE`, so it's broken on macOS/Linux | ✅ Per-OS shell detection |
| A27 | 🟡 | main.ts:648 | Line counter uses global state; the timeout check never fires | ✅ Per-call state, in-flight dedupe |
| A28 | 🟡 | main.ts:463 | App menu built then removed, so accelerators are dead; on macOS Cmd+C/V/Z broken in inputs; `CmdOrCtrl+K O` is invalid | ✅ Keep a minimal (hidden) role menu |
| A29 | 🟡 | main.ts:1626 | `uncaughtException` swallows everything | ✅ Swallow only EPIPE |
| A30 | 🟡 | main.ts:203 | Protocol: flag unchecked; any web page can make the app open a local folder; `open/` action parse | ✅ Honour the flag; normalise the action |
| A31 | 🟡 | main.ts:1355 | `writeImage` regex misses `image/svg+xml`, so the data URL is written as garbage | ✅ Strip up to the first comma |
| A32 | 🟡 | main.ts:336 | Startup benchmark (200 stat calls) on every window; debounced save lost on quit; fullscreen size saved | ✅ Remove; flush on close |
| A33 | 🟡 | main.ts:1210/1229 | Dead IPC: `features:*`, `search:*:deprecated` | ✅ Remove |
| A34 | 🟡 | query.rs/engine.rs | Empty query returns 500 random files; content search reports 1 hit per file; regexes recompiled per file; O(n²) line numbers; C regex captures `if` as a function | ✅ Fix in the new engine |
| A35 | 🔴 | main.ts:354 | No `will-navigate` / `setWindowOpenHandler`: a link click navigates the app window to a remote site **with the preload still attached** | ✅ Block navigation, open externally |
| A36 | 🟠 | main.ts:358 | `sandbox:false` renderer | ✅ `sandbox:true` |

## B. Editor, tabs, splits, explorer

| ID | Sev | Where | Problem | Fix |
|----|-----|-------|---------|-----|
| B1 | 🔴 | editor-group.ts:814, file-explorer.ts:888/917/966, file-icons.ts:238, status-bar.ts:117, main.ts:379, drag-drop-handler.ts:440, global-search.ts:367 | **File names go into `innerHTML`**: a file named `<img src=x onerror=…>` runs script, and with the exposed terminal API that is shell access | ♻️ React (no innerHTML) + strict CSP |
| B2 | 🔴 | editor-group.ts:727 | **Ctrl+S on an image/PDF/audio/3D/binary tab writes an empty string: the file is wiped** | ♻️ Only text tabs are saveable |
| B3 | 🔴 | editor.ts:688 | Dirty flag reset on tab switch, so unsaved edits are lost without a prompt | ♻️ Per-model dirty tracking via version ids |
| B4 | 🔴 | editor-group.ts:765 | Close prompt `confirm()` result ignored: closes anyway | ♻️ Save / Don't Save / Cancel dialog |
| B5 | 🔴 | split-view-manager.ts:590 | Closing a split or quitting discards unsaved work; no quit guard | ♻️ + window close guard |
| B6 | 🔴 | split-view-manager.ts:440 | Swapping panels wipes tab contents | ♻️ |
| B7 | 🔴 | split-view-manager.ts:412 | Moving a tab between groups: untitled becomes a file literally named `Untitled`, dirty flag lost, duplicate path drops content | ♻️ |
| B8 | 🟠 | editor-group.ts:291 | Same file open in two groups with diverging contents | ♻️ Shared model per path |
| B9 | 🟠 | main.ts:146 | Find/Replace always targets the first group | ♻️ Monaco's built-in find in each editor |
| B10 | 🟠 | editor.ts:900 | Replace never matches different-case text, so it loops forever | ♻️ |
| B11 | 🟠 | file-explorer.ts:371 | **Every file change (each auto-save) collapses the whole tree** | ♻️ Expanded state in the store |
| B12 | 🟠 | file-explorer.ts:353 | Folder-change listeners pile up; preload leaks `ipcRenderer` | ♻️ Unsubscribe functions |
| B13 | 🟠 | editor-group.ts:804 | Tab render deletes the close-split button and drag handle | ♻️ |
| B14 | 🟠 | split-view-manager.ts:262 | Resizers act on stale elements after nested splits | ♻️ react-resizable-panels |
| B15 | 🟠 | split-view-manager.ts:238 | First split destroys the welcome screen | ♻️ |
| B16 | 🟠 | editor-group.ts:197 | Markdown edits in code mode not tracked as dirty | ♻️ |
| B17 | 🟠 | editor-group.ts:729 | Manual save vs auto-save race; `markSaved` hits the wrong tab | ♻️ Per-file save queue |
| B18 | 🟠 | editor.ts:697 | Undo history, cursor and scroll lost on every tab switch | ♻️ Model + view state per tab |
| B19 | 🟠 | file-explorer.ts:524 | New-item rename box races the watcher refresh | ♻️ Inline create |
| B20 | 🟠 | file-explorer.ts:617 | Rename/delete/move not applied to open tabs, so saving recreates the old file | ♻️ Tabs re-pathed / closed |
| B21 | 🟠 | main.ts:303 | Sidebar "Open Folder" opens two dialogs | ♻️ |
| B22 | 🟠 | drag-drop-handler.ts:458 | Drop dialog keeps stale handlers and opens files from earlier drops | ♻️ |
| B23 | 🟠 | layout.ts:36 | Sidebar can't be reopened after auto-collapse | ♻️ |
| B24 | 🟡 | tabs.ts:141 | Next/prev tab and Ctrl+1..9 are empty functions that swallow the keys | ♻️ Implemented |
| B25 | 🟡 | global-search.ts:504 | Jump-to-line uses `window.monacoEditor`, which is never set | ♻️ |
| B26 | 🟡 | panel-drag/screen-edge/split-view-scroll | Dead code paths (edge drops, scroll manager on a missing element) | ♻️ Removed |
| B27 | 🟡 | editor-group.ts:656 | Markdown "Source" header stays over other files | ♻️ |
| B28 | 🟡 | multi-select-manager.ts | Ctrl/Shift tab multi-select has no effect | ♻️ |
| B29 | 🟡 | tab-drag-drop.ts:94 | Drag overlay gets stuck and blocks all clicks | ♻️ |
| B30 | 🟡 | file-explorer.ts | Unescaped `querySelector` paths; save errors swallowed; a rename to `../x` moves the file | ♻️ + name validation |

## C. Asset viewers

| ID | Sev | Where | Problem | Fix |
|----|-----|-------|---------|-----|
| C1 | 🔴 | markdown-preview.ts:129 | **Markdown rendered without sanitising: a README with `<img onerror>` can run shell commands** | ✅ DOMPurify + link interception |
| C2 | 🔴 | format-converter.ts:37 | GIF/BMP/ICO "conversion" writes PNG bytes; "replace original" then deletes the source | ✅ Real BMP/ICO encoders; GIF removed; verify MIME |
| C3 | 🔴 | export-hub.ts:44 | Same fake GIF/BMP/ICO export | ✅ Same |
| C4 | 🔴 | image-preview.ts:773 | Edited JPG/SVG/GIF saved as PNG bytes into the original file | ♻️ Feature removed in the rewrite |
| C5 | 🔴 | editor-group.ts:784 | Closing the last tab leaves **audio playing** and the 3D render loop running | ♻️ Viewers unmount → dispose |
| C6 | 🟠 | javascript-parser.ts:96 | Deep View `new AsyncFunction` with full API access; no instrumentation; unreachable | ♻️ Feature removed in the rewrite |
| C7 | 🟠 | algorithm-visualizer.ts:99 | Pixi ticker renders at 60 fps forever from startup | ♻️ Feature removed in the rewrite |
| C8 | 🟠 | model-viewer.ts:285 | Load race: the viewer re-shows itself over another tab; two models stacked | ✅ Load token |
| C9 | 🟠 | model-viewer.ts:302 | Each model switch adds another rAF loop | ✅ Single loop |
| C10 | 🟠 | model-viewer.ts:562 | Textures and renderer never disposed (GPU leak) | ✅ Full dispose on unmount |
| C11 | 🟠 | model-viewer.ts:321 | glTF with external .bin fails; FBX textures 404; OBJ never loads its MTL | ✅ LoadingManager resolving sibling files over IPC |
| C12 | 🟠 | model-viewer.ts:38 | DAE/STL listed as supported but throw | ✅ Collada + STL loaders |
| C13 | 🟠 | model-viewer.ts:416 | Off-centre when scaled; empty model gives scale Infinity | ✅ Pivot group + guard |
| C14 | 🟠 | image-preview.ts:391 | PDF documents never destroyed; re-show race | ✅ Destroy + token |
| C15 | 🟠 | editor-group.ts:603 | Viewers un-hide the editor behind audio; markdown header not hidden | ♻️ One viewer per tab |
| C16 | 🟠 | preload writeBinary | `number[]` over IPC, about 9× the bytes | ✅ `Uint8Array` |
| C17 | 🟠 | main.ts:1316 | No size caps; `readFileSync` of whole files in main; audio base64 built byte by byte | ✅ stat first, async, blob URLs |
| C18 | 🟠 | binary-viewer.ts:184 | Parse errors shown inside a hidden container, so nothing appears | ✅ Show before the error |
| C19 | 🟡 | image-preview.ts:195 | Global hotkeys fire while typing; Shift+E opens two tools | ✅ Scope to the focused viewer |
| C20 | 🟡 | background-remover.ts:302 | Wrong extension after a format change; object URL leak | ✅ Track the processed format; revoke |
| C21 | 🟡 | format-converter.ts:435 | AudioContext leak; MP3/OGG targets always throw | ♻️ Feature removed in the rewrite |
| C22 | 🟡 | format-converter.ts:271 | "Replace original" stays selected, so the next conversion deletes the source | ♻️ Feature removed in the rewrite |
| C23 | 🟡 | image-editor.ts:461 | Close timer destroys a quickly reopened editor; keydown leak | ♻️ Feature removed in the rewrite |
| C24 | 🟡 | visualizers | Pixi children never destroyed; circular structures overflow the stack | ♻️ Feature removed in the rewrite |
| C25 | 🟡 | audio-viewer.ts:184 | No audio error message; TIFF listed but can't decode | ✅ Error UI; drop TIFF |
| C26 | 🟡 | image-preview.ts:415 | Overlapping PDF renders; markdown relative images resolve against the app | ✅ Cancel the previous render; base URL |

## D. Settings, shortcuts, search, terminal, status bar

| ID | Sev | Where | Problem | Fix |
|----|-----|-------|---------|-----|
| D1 | 🔴 | settings-panel.ts:363 | Each slider tick writes settings.json; overlapping writes **corrupt the file and all settings reset** | ✅ Debounced + atomic (see A22) |
| D2 | 🔴 | status-bar.ts:176 | After an auto-save the breadcrumb becomes "folder home folder user…" garbage; "Auto-saved" can stick forever | ♻️ |
| D3 | 🔴 | shortcuts-manager.ts:356 | Ctrl+B, Ctrl+\`, Ctrl+Tab, Ctrl+1-9, Ctrl+, are dead while typing in the editor/terminal | ♻️ Command registry + Monaco keybindings |
| D4 | 🔴 | shortcuts-manager.ts:397 | Unhandled preset bindings still `preventDefault`, so **Ctrl+C/V/A/Z are swallowed** in previews and the explorer | ♻️ |
| D5 | 🔴 | menubar.ts:159 | File › Save As throws (synthetic event on `document`) | ♻️ |
| D6 | 🟠 | global-search.ts:352 | Clicking a result opens the wrong file (DOM index vs data index) | ♻️ |
| D7 | 🟠 | global-search.ts:239 | Stale search responses overwrite newer ones | ♻️ Request sequencing |
| D8 | 🟠 | global-search.ts:160 | Ctrl+Shift+F does a file search | ♻️ |
| D9 | 🟠 | global-search.ts:142 | Cmd+P / Cmd+Shift+F dead on Mac; preset action ids don't match handlers | ♻️ |
| D10 | 🟠 | main.ts:1688 | No search fallback without the native module | ✅ JS fallback |
| D11 | 🟠 | terminal.ts:57 | Terminal IPC listeners leak per terminal | ♻️ Unsubscribe |
| D12 | 🟠 | terminal.ts:174 | Terminal reads CSS variables that don't exist, so it ignores theme | ♻️ |
| D13 | 🟠 | theme.ts:41 | Light-theme rules target `body.light-theme`, which is never set | ♻️ Token system |
| D14 | 🟠 | DiscordRPC.ts / main.ts:87 | **Privacy**: "Discord" toggle only hides the icon; file/workspace names are always broadcast | ✅ Connect only when enabled |
| D15 | 🟠 | shortcuts-panel.ts:403 | Recording a shortcut also executes it (Ctrl+W closes the tab); chords can't be recorded | ♻️ Recorder suspends dispatch |
| D16 | 🟠 | shortcuts-manager.ts:262 | Custom shortcuts revert to the Default base after restart | ✅ Persist the base preset |
| D17 | 🟠 | shortcuts-panel.ts:465 | Imported shortcuts lost on restart | ♻️ |
| D18 | 🟠 | shortcuts-manager.ts:376 | Ctrl+K swallowed in every text field; Ctrl+K chords dead in Monaco | ♻️ |
| D19 | 🟠 | menubar.ts:106 | Edit › Undo/Redo/Cut/Copy/Paste do nothing (`execCommand` on blurred Monaco) | ♻️ Monaco actions |
| D20 | 🟠 | settings-panel.ts:487 | Background image rebuilt twice per change (flicker); custom theme reset on any change | ♻️ |
| D21 | 🟡 | settings.ts:199 | Reset uses shared defaults by reference, wipes window/shortcuts, re-shows welcome; `lineNumbers` default `off` vs `on` | ✅ One defaults module, `structuredClone` |
| D22 | 🟡 | settings-panel.ts:416 | Number fields unvalidated (font size 0, auto-save delay 0) | ✅ Clamp |
| D23 | 🟡 | background-remover.ts:41 | Image Tools settings never applied | ✅ Wired |
| D24 | 🟡 | system-monitor.ts | CPU/RAM/line toggles only hide; polling continues | ✅ Stop work when off |
| D25 | 🟡 | main.ts:507 | First-run preset choice overwrites newer settings | ✅ Patch only `shortcuts` |
| D26 | 🟡 | global-search.ts:186 | Closing search leaves a pending debounced query | ♻️ |
| D27 | 🟡 | core/keybindings.ts, default-settings.json, preload.js | Dead/duplicate code, a third copy of defaults | ✅ Removed |
| D28 | 🟡 | index.html:11 | `shadcn.css` linked but the file doesn't exist (404) | ♻️ |
| D29 | 🟡 | package-lock.json | Out of sync, so `npm ci` fails | ✅ |

## Settings panel: summary of what's wrong

- **Does nothing**: Discord toggle (only hides the icon), CPU/RAM/lines toggles (work continues), Image Tools quality/auto-preview, "Save" button (changes were already saved).
- **No UI**: render whitespace, custom theme path, bg-removal output format, show welcome again.
- **Duplicated/conflicting defaults** in 3 files; `lineNumbers` disagrees.
- **Corruption risk** from write storms; flicker from double apply.
- **Structure**: one long list, no search, no categories, no per-setting reset, hard-coded dark, X/Y sliders shown when not relevant, no terminal section, no settings.json access.
