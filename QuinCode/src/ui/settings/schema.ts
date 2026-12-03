/**
 * Settings schema: the single source of truth for every setting's default, type,
 * UI control, validation and description (fixes the 3 conflicting default copies, bug D21).
 * Stored on disk as a flat map of *overrides only*: { "editor.fontSize": 16 }.
 */

export type SettingType = 'boolean' | 'number' | 'string' | 'enum' | 'color' | 'stringList' | 'object';

export interface SettingDef<T = unknown> {
    key: string;
    category: CategoryId;
    section?: string;
    label: string;
    description?: string;
    type: SettingType;
    default: T;
    options?: { value: string; label: string; description?: string }[];
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    /** Render as slider instead of number input. */
    slider?: boolean;
    placeholder?: string;
    /** Show only when this predicate on all values is true. */
    visibleIf?: (get: (key: string) => unknown) => boolean;
    tags?: string[];
    /** Hidden from the settings UI (internal state). */
    hidden?: boolean;
}

export type CategoryId =
    | 'appearance'
    | 'editor'
    | 'files'
    | 'workbench'
    | 'background'
    | 'terminal'
    | 'assets'
    | 'statusBar'
    | 'integrations'
    | 'keybindings'
    | 'advanced';

export const CATEGORIES: { id: CategoryId; label: string; description: string }[] = [
    { id: 'appearance', label: 'Appearance', description: 'Theme, colors, density and fonts of the interface' },
    { id: 'editor', label: 'Text Editor', description: 'Fonts, cursor, formatting and code intelligence' },
    { id: 'files', label: 'Files', description: 'Saving, encoding, line endings and exclusions' },
    { id: 'workbench', label: 'Workbench', description: 'Tabs, layout, breadcrumbs and startup behavior' },
    { id: 'background', label: 'Editor Background', description: 'Decorative image behind your code' },
    { id: 'terminal', label: 'Terminal', description: 'Integrated terminal shell and appearance' },
    { id: 'assets', label: 'Assets & Game Dev', description: '3D viewer, image viewer, audio and image tools' },
    { id: 'statusBar', label: 'Status Bar', description: 'Items shown in the bottom status bar' },
    { id: 'integrations', label: 'Integrations', description: 'Discord Rich Presence and external services' },
    { id: 'keybindings', label: 'Keyboard Shortcuts', description: 'Presets and custom keybindings' },
    { id: 'advanced', label: 'Advanced', description: 'Developer options, data and reset' },
];

const onOff = [
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' },
];

export const BACKGROUND_IMAGES = [
    { id: 'beauty-hunt', label: 'Beauty Hunt', path: './UwU Hehe/Beauty Hunt.png' },
    { id: 'cover-up', label: 'Cover Up', path: './UwU Hehe/Cover Up Ah.png' },
    { id: 'emuu-ney', label: 'Emuu Ney', path: './UwU Hehe/Emuu Ney.png' },
    { id: 'gensin', label: 'Gensin', path: './UwU Hehe/Gensin Imapct.png' },
    { id: 'good-pai', label: 'Good Pai', path: './UwU Hehe/Good Pai.png' },
    { id: 'mommy-eh', label: 'Mommy Eh', path: './UwU Hehe/Mommy Eh.png' },
    { id: 'rose-babe', label: 'Rose Babe', path: './UwU Hehe/Rose Babe.png' },
    { id: 'shy-bi', label: 'Shy Bi', path: './UwU Hehe/Shy Bi.png' },
    { id: 'soft-ceu', label: 'Soft Ceu', path: './UwU Hehe/Soft Ceu.png' },
    { id: 'tired-qun', label: 'Tired Qun', path: './UwU Hehe/Tired Qun.png' },
    { id: 'uwu', label: 'UwU', path: './UwU Hehe/UwU.png' },
    { id: 'whi-na', label: 'Whi Na', path: './UwU Hehe/Whi Na.png' },
] as const;

export const ACCENT_COLORS = [
    { value: 'violet', label: 'Violet', hex: '#a78bfa' },
    { value: 'blue', label: 'Blue', hex: '#60a5fa' },
    { value: 'cyan', label: 'Cyan', hex: '#22d3ee' },
    { value: 'emerald', label: 'Emerald', hex: '#34d399' },
    { value: 'amber', label: 'Amber', hex: '#fbbf24' },
    { value: 'rose', label: 'Rose', hex: '#fb7185' },
    { value: 'orange', label: 'Orange', hex: '#fb923c' },
] as const;

const S: SettingDef[] = [
    // ---------------- Appearance ----------------
    { key: 'workbench.colorTheme', category: 'appearance', label: 'Color theme', type: 'enum', default: 'dark', options: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Follow system' }] },
    { key: 'workbench.accentColor', category: 'appearance', label: 'Accent color', description: 'Used for focus rings, active indicators and primary buttons.', type: 'color', default: 'violet', options: ACCENT_COLORS.map((c) => ({ value: c.value, label: c.label })) },
    { key: 'editor.codeTheme', category: 'appearance', label: 'Syntax theme', description: 'Colors used for code highlighting.', type: 'enum', default: 'quincode', options: [{ value: 'quincode', label: 'QuinCode' }, { value: 'tokyo-night', label: 'Tokyo Night' }, { value: 'atom', label: 'Atom' }, { value: 'dracula', label: 'Dracula' }, { value: 'custom', label: 'Custom VS Code theme…' }] },
    { key: 'editor.customThemePath', category: 'appearance', label: 'Custom theme file', description: 'A VS Code color theme JSON file.', type: 'string', default: '', placeholder: '/path/to/theme.json', visibleIf: (get) => get('editor.codeTheme') === 'custom' },
    { key: 'workbench.density', category: 'appearance', label: 'Density', type: 'enum', default: 'comfortable', options: [{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }] },
    { key: 'workbench.zoomLevel', category: 'appearance', label: 'Interface zoom', type: 'number', default: 100, min: 70, max: 160, step: 10, unit: '%', slider: true },
    { key: 'workbench.sidebarPosition', category: 'appearance', label: 'Sidebar position', type: 'enum', default: 'left', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] },
    { key: 'workbench.activityBar', category: 'appearance', label: 'Show activity bar', type: 'boolean', default: true },
    { key: 'workbench.statusBar', category: 'appearance', label: 'Show status bar', type: 'boolean', default: true },
    { key: 'workbench.reduceMotion', category: 'appearance', label: 'Reduce motion', description: 'Disable non-essential animations.', type: 'boolean', default: false },

    // ---------------- Editor ----------------
    { key: 'editor.fontFamily', category: 'editor', section: 'Font', label: 'Font family', type: 'string', default: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace" },
    { key: 'editor.fontSize', category: 'editor', section: 'Font', label: 'Font size', type: 'number', default: 14, min: 8, max: 40, unit: 'px', slider: true },
    { key: 'editor.lineHeight', category: 'editor', section: 'Font', label: 'Line height', description: '0 = automatic', type: 'number', default: 0, min: 0, max: 3, step: 0.1, slider: true },
    { key: 'editor.fontLigatures', category: 'editor', section: 'Font', label: 'Font ligatures', type: 'boolean', default: true },
    { key: 'editor.fontWeight', category: 'editor', section: 'Font', label: 'Font weight', type: 'enum', default: 'normal', options: ['300', 'normal', '500', '600', 'bold'].map((v) => ({ value: v, label: v === 'normal' ? 'Regular' : v === 'bold' ? 'Bold' : v })) },
    { key: 'editor.tabSize', category: 'editor', section: 'Indentation', label: 'Tab size', type: 'number', default: 2, min: 1, max: 12, slider: true },
    { key: 'editor.insertSpaces', category: 'editor', section: 'Indentation', label: 'Insert spaces', description: 'Pressing Tab inserts spaces instead of a tab character.', type: 'boolean', default: true },
    { key: 'editor.detectIndentation', category: 'editor', section: 'Indentation', label: 'Detect indentation', description: 'Use the indentation found in each file.', type: 'boolean', default: true },
    { key: 'editor.autoIndent', category: 'editor', section: 'Indentation', label: 'Smart Enter (auto indent)', description: 'Keep indentation when pressing Enter.', type: 'boolean', default: true },
    { key: 'editor.wordWrap', category: 'editor', section: 'Display', label: 'Word wrap', type: 'enum', default: 'on', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'Viewport' }, { value: 'wordWrapColumn', label: 'At column' }, { value: 'bounded', label: 'Bounded' }] },
    { key: 'editor.wordWrapColumn', category: 'editor', section: 'Display', label: 'Wrap column', type: 'number', default: 100, min: 40, max: 240, visibleIf: (get) => get('editor.wordWrap') === 'wordWrapColumn' || get('editor.wordWrap') === 'bounded' },
    { key: 'editor.lineNumbers', category: 'editor', section: 'Display', label: 'Line numbers', type: 'enum', default: 'on', options: [{ value: 'on', label: 'On' }, { value: 'relative', label: 'Relative' }, { value: 'interval', label: 'Every 10 lines' }, { value: 'off', label: 'Off' }] },
    { key: 'editor.minimap', category: 'editor', section: 'Display', label: 'Minimap', type: 'boolean', default: true },
    { key: 'editor.rulers', category: 'editor', section: 'Display', label: 'Rulers', description: 'Vertical guide columns, comma separated (e.g. 80, 120).', type: 'stringList', default: [] },
    { key: 'editor.renderWhitespace', category: 'editor', section: 'Display', label: 'Render whitespace', type: 'enum', default: 'selection', options: [{ value: 'none', label: 'None' }, { value: 'boundary', label: 'Boundary' }, { value: 'selection', label: 'Selection' }, { value: 'trailing', label: 'Trailing' }, { value: 'all', label: 'All' }] },
    { key: 'editor.renderLineHighlight', category: 'editor', section: 'Display', label: 'Highlight current line', type: 'enum', default: 'line', options: [{ value: 'none', label: 'None' }, { value: 'gutter', label: 'Gutter' }, { value: 'line', label: 'Line' }, { value: 'all', label: 'All' }] },
    { key: 'editor.stickyScroll', category: 'editor', section: 'Display', label: 'Sticky scroll', description: 'Pin the current scope header (class / function) at the top.', type: 'boolean', default: true },
    { key: 'editor.bracketPairColorization', category: 'editor', section: 'Display', label: 'Bracket pair colors', type: 'boolean', default: true },
    { key: 'editor.guides', category: 'editor', section: 'Display', label: 'Indent guides', type: 'boolean', default: true },
    { key: 'editor.folding', category: 'editor', section: 'Display', label: 'Code folding', type: 'boolean', default: true },
    { key: 'editor.cursorStyle', category: 'editor', section: 'Cursor', label: 'Cursor style', type: 'enum', default: 'line', options: ['line', 'block', 'underline', 'line-thin', 'block-outline', 'underline-thin'].map((v) => ({ value: v, label: v.replace('-', ' ') })) },
    { key: 'editor.cursorBlinking', category: 'editor', section: 'Cursor', label: 'Cursor blinking', type: 'enum', default: 'smooth', options: ['blink', 'smooth', 'phase', 'expand', 'solid'].map((v) => ({ value: v, label: v })) },
    { key: 'editor.smoothCaret', category: 'editor', section: 'Cursor', label: 'Smooth caret animation', type: 'boolean', default: true },
    { key: 'editor.smoothScrolling', category: 'editor', section: 'Cursor', label: 'Smooth scrolling', type: 'boolean', default: true },
    { key: 'editor.mouseWheelZoom', category: 'editor', section: 'Cursor', label: 'Zoom with Ctrl + mouse wheel', type: 'boolean', default: true },
    { key: 'editor.autoClosingBrackets', category: 'editor', section: 'Editing', label: 'Auto-close brackets & quotes', type: 'boolean', default: true },
    { key: 'editor.formatOnPaste', category: 'editor', section: 'Editing', label: 'Format on paste', type: 'boolean', default: false },
    { key: 'editor.formatOnSave', category: 'editor', section: 'Editing', label: 'Format on save', description: 'Uses the built-in formatter for JS, TS, JSON, CSS and HTML.', type: 'boolean', default: false },
    { key: 'editor.quickSuggestions', category: 'editor', section: 'Editing', label: 'Suggestions while typing', type: 'boolean', default: true },
    { key: 'editor.parameterHints', category: 'editor', section: 'Editing', label: 'Parameter hints', type: 'boolean', default: true },
    { key: 'editor.linkedEditing', category: 'editor', section: 'Editing', label: 'Linked tag editing', description: 'Rename matching HTML/XML tags together.', type: 'boolean', default: true },

    // ---------------- Files ----------------
    { key: 'files.autoSave', category: 'files', label: 'Auto save', type: 'enum', default: 'afterDelay', options: [{ value: 'off', label: 'Off' }, { value: 'afterDelay', label: 'After a delay' }, { value: 'onFocusChange', label: 'When switching tabs / windows' }] },
    { key: 'files.autoSaveDelay', category: 'files', label: 'Auto save delay', type: 'number', default: 1000, min: 200, max: 30000, step: 100, unit: 'ms', visibleIf: (get) => get('files.autoSave') === 'afterDelay' },
    { key: 'files.trimTrailingWhitespace', category: 'files', label: 'Trim trailing whitespace on save', type: 'boolean', default: false },
    { key: 'files.insertFinalNewline', category: 'files', label: 'Insert final newline on save', type: 'boolean', default: false },
    { key: 'files.eol', category: 'files', label: 'Default line ending', description: 'For new files. Existing files keep their line endings.', type: 'enum', default: 'auto', options: [{ value: 'auto', label: 'Platform default' }, { value: 'LF', label: 'LF (\\n)' }, { value: 'CRLF', label: 'CRLF (\\r\\n)' }] },
    { key: 'files.exclude', category: 'files', label: 'Hidden in explorer', description: 'Glob patterns hidden from the file explorer.', type: 'stringList', default: ['**/.DS_Store', '**/Thumbs.db'] },
    { key: 'search.exclude', category: 'files', label: 'Excluded from search', description: 'Glob patterns ignored by Find in Files (in addition to .gitignore).', type: 'stringList', default: ['**/*.min.js', '**/*.map'] },
    { key: 'files.confirmDelete', category: 'files', label: 'Confirm before deleting', type: 'boolean', default: true },
    { key: 'files.largeFileThreshold', category: 'files', label: 'Large file warning', description: 'Ask before opening text files bigger than this.', type: 'number', default: 10, min: 1, max: 50, unit: 'MB' },

    // ---------------- Workbench ----------------
    { key: 'workbench.tabStyle', category: 'workbench', label: 'Tab style', type: 'enum', default: 'chrome', options: [{ value: 'chrome', label: 'Chrome (rounded)' }, { value: 'compact', label: 'Compact' }] },
    { key: 'workbench.previewTabs', category: 'workbench', label: 'Preview tabs', description: 'Single-click opens a temporary (italic) tab that is replaced by the next file.', type: 'boolean', default: true },
    { key: 'workbench.openTabsNextToActive', category: 'workbench', label: 'Open new tabs next to the active tab', type: 'boolean', default: true },
    { key: 'workbench.breadcrumbs', category: 'workbench', label: 'Breadcrumbs', type: 'boolean', default: true },
    { key: 'workbench.restoreSession', category: 'workbench', label: 'Restore previous session', description: 'Reopen the last folder, tabs and layout on startup.', type: 'boolean', default: true },
    { key: 'workbench.startupPage', category: 'workbench', label: 'Show start page when nothing is open', type: 'boolean', default: true },

    // ---------------- Background ----------------
    { key: 'background.enabled', category: 'background', label: 'Show background image', type: 'boolean', default: true },
    { key: 'background.imageId', category: 'background', label: 'Image', type: 'enum', default: 'beauty-hunt', options: [...BACKGROUND_IMAGES.map((b) => ({ value: b.id, label: b.label })), { value: 'custom', label: 'Custom file…' }], visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.customPath', category: 'background', label: 'Custom image file', type: 'string', default: '', visibleIf: (get) => !!get('background.enabled') && get('background.imageId') === 'custom' },
    { key: 'background.position', category: 'background', label: 'Position', type: 'enum', default: 'bottom-right', options: ['top-left', 'top-right', 'center', 'bottom-left', 'bottom-right', 'custom'].map((v) => ({ value: v, label: v.replace('-', ' ') })), visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.customX', category: 'background', label: 'Horizontal position', type: 'number', default: 80, min: 0, max: 100, unit: '%', slider: true, visibleIf: (get) => !!get('background.enabled') && get('background.position') === 'custom' },
    { key: 'background.customY', category: 'background', label: 'Vertical position', type: 'number', default: 80, min: 0, max: 100, unit: '%', slider: true, visibleIf: (get) => !!get('background.enabled') && get('background.position') === 'custom' },
    { key: 'background.opacity', category: 'background', label: 'Opacity', type: 'number', default: 30, min: 5, max: 100, unit: '%', slider: true, visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.size', category: 'background', label: 'Size', type: 'number', default: 40, min: 10, max: 100, unit: '%', slider: true, visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.rotation', category: 'background', label: 'Rotation', type: 'number', default: 0, min: -180, max: 180, unit: '°', slider: true, visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.flipHorizontal', category: 'background', label: 'Flip horizontally', type: 'boolean', default: false, visibleIf: (get) => !!get('background.enabled') },
    { key: 'background.blur', category: 'background', label: 'Blur', type: 'number', default: 0, min: 0, max: 20, unit: 'px', slider: true, visibleIf: (get) => !!get('background.enabled') },

    // ---------------- Terminal ----------------
    { key: 'terminal.defaultShell', category: 'terminal', label: 'Default shell', description: 'Detected shells on this machine. "Auto" picks the system default.', type: 'enum', default: 'auto', options: [{ value: 'auto', label: 'Auto' }] },
    { key: 'terminal.fontFamily', category: 'terminal', label: 'Font family', description: 'Empty = same as editor.', type: 'string', default: '' },
    { key: 'terminal.fontSize', category: 'terminal', label: 'Font size', type: 'number', default: 13, min: 8, max: 32, unit: 'px', slider: true },
    { key: 'terminal.cursorStyle', category: 'terminal', label: 'Cursor style', type: 'enum', default: 'bar', options: [{ value: 'bar', label: 'Bar' }, { value: 'block', label: 'Block' }, { value: 'underline', label: 'Underline' }] },
    { key: 'terminal.cursorBlink', category: 'terminal', label: 'Cursor blinking', type: 'boolean', default: true },
    { key: 'terminal.scrollback', category: 'terminal', label: 'Scrollback lines', type: 'number', default: 5000, min: 500, max: 100000, step: 500 },
    { key: 'terminal.copyOnSelect', category: 'terminal', label: 'Copy on selection', type: 'boolean', default: false },

    // ---------------- Assets ----------------
    { key: 'assets.model.grid', category: 'assets', section: '3D viewer', label: 'Show grid', type: 'boolean', default: true },
    { key: 'assets.model.axes', category: 'assets', section: '3D viewer', label: 'Show axes', type: 'boolean', default: false },
    { key: 'assets.model.autoRotate', category: 'assets', section: '3D viewer', label: 'Auto rotate', type: 'boolean', default: false },
    { key: 'assets.model.background', category: 'assets', section: '3D viewer', label: 'Background', type: 'enum', default: 'gradient', options: [{ value: 'gradient', label: 'Studio gradient' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'transparent', label: 'Checkerboard' }] },
    { key: 'assets.image.checkerboard', category: 'assets', section: 'Image viewer', label: 'Checkerboard behind transparency', type: 'boolean', default: true },
    { key: 'assets.image.pixelated', category: 'assets', section: 'Image viewer', label: 'Pixel-art scaling (nearest neighbour)', description: 'Keeps sprites crisp when zoomed.', type: 'boolean', default: true },
    { key: 'assets.image.pixelGrid', category: 'assets', section: 'Image viewer', label: 'Pixel grid at high zoom', type: 'boolean', default: true },
    { key: 'assets.audio.autoplay', category: 'assets', section: 'Audio', label: 'Auto-play when opened', type: 'boolean', default: false },
    { key: 'assets.audio.loop', category: 'assets', section: 'Audio', label: 'Loop playback', type: 'boolean', default: false },
    { key: 'assets.bgRemoval.quality', category: 'assets', section: 'Background remover', label: 'Quality', type: 'enum', default: 'medium', options: [{ value: 'low', label: 'Fast' }, { value: 'medium', label: 'Balanced' }, { value: 'high', label: 'Best' }] },
    { key: 'assets.bgRemoval.format', category: 'assets', section: 'Background remover', label: 'Output format', type: 'enum', default: 'png', options: [{ value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }] },

    // ---------------- Status bar ----------------
    { key: 'statusBar.cursor', category: 'statusBar', label: 'Cursor position', type: 'boolean', default: true },
    { key: 'statusBar.indentation', category: 'statusBar', label: 'Indentation', type: 'boolean', default: true },
    { key: 'statusBar.encoding', category: 'statusBar', label: 'Encoding & line endings', type: 'boolean', default: true },
    { key: 'statusBar.language', category: 'statusBar', label: 'Language', type: 'boolean', default: true },
    { key: 'statusBar.problems', category: 'statusBar', label: 'Problems', type: 'boolean', default: true },
    { key: 'statusBar.cpu', category: 'statusBar', label: 'CPU usage', type: 'boolean', default: true },
    { key: 'statusBar.memory', category: 'statusBar', label: 'Memory usage', type: 'boolean', default: true },
    { key: 'statusBar.lineCount', category: 'statusBar', label: 'Workspace line count', type: 'boolean', default: false },

    // ---------------- Integrations ----------------
    { key: 'integrations.discord.enabled', category: 'integrations', label: 'Discord Rich Presence', description: 'Show what you are working on in your Discord status. Off by default; nothing is sent unless enabled.', type: 'boolean', default: false },
    { key: 'integrations.discord.showFile', category: 'integrations', label: 'Show file name', type: 'boolean', default: true, visibleIf: (get) => !!get('integrations.discord.enabled') },
    { key: 'integrations.discord.showActivity', category: 'integrations', label: 'Show what you are doing', description: 'Viewer details such as the image tool in use or the function open in the binary viewer.', type: 'boolean', default: true, visibleIf: (get) => !!get('integrations.discord.enabled') },
    { key: 'integrations.discord.showWorkspace', category: 'integrations', label: 'Show project name', type: 'boolean', default: true, visibleIf: (get) => !!get('integrations.discord.enabled') },

    // ---------------- Keybindings (UI is custom) ----------------
    { key: 'keybindings.preset', category: 'keybindings', label: 'Preset', type: 'enum', default: 'default', options: [{ value: 'default', label: 'QuinCode' }, { value: 'vscode', label: 'VS Code' }] },
    { key: 'keybindings.custom', category: 'keybindings', label: 'Custom keybindings', type: 'object', default: {}, hidden: true },

    // ---------------- Advanced ----------------
    { key: 'advanced.devTools', category: 'advanced', label: 'Show developer menu items', type: 'boolean', default: false },
    { key: 'onboarding.completed', category: 'advanced', label: 'Onboarding completed', type: 'boolean', default: false, hidden: true },
];

export const SETTINGS: readonly SettingDef[] = S;
export const SETTINGS_BY_KEY: ReadonlyMap<string, SettingDef> = new Map(S.map((s) => [s.key, s]));

export function defaultOf(key: string): unknown {
    return SETTINGS_BY_KEY.get(key)?.default;
}

/** Coerce/clamp a value to its schema (bug D22). Returns undefined if invalid. */
export function sanitize(def: SettingDef, value: unknown): unknown {
    switch (def.type) {
        case 'boolean':
            return typeof value === 'boolean' ? value : undefined;
        case 'number': {
            const n = typeof value === 'number' ? value : Number(value);
            if (!Number.isFinite(n)) return undefined;
            let v = n;
            if (def.min !== undefined) v = Math.max(def.min, v);
            if (def.max !== undefined) v = Math.min(def.max, v);
            return v;
        }
        case 'enum':
        case 'color':
            // terminal.defaultShell options are filled at runtime; accept any string.
            if (typeof value !== 'string') return undefined;
            if (def.key === 'terminal.defaultShell') return value;
            return def.options?.some((o) => o.value === value) ? value : undefined;
        case 'string':
            return typeof value === 'string' ? value : undefined;
        case 'stringList':
            return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
        case 'object':
            return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
    }
}

/** Remove unknown/invalid keys and values equal to defaults. */
export function normalizeOverrides(raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
        const def = SETTINGS_BY_KEY.get(key);
        if (!def) continue;
        const clean = sanitize(def, value);
        if (clean === undefined) continue;
        if (JSON.stringify(clean) === JSON.stringify(def.default)) continue;
        out[key] = clean;
    }
    return out;
}

/**
 * Migrates the v1 nested settings format ({ editor: {...}, theme: {...}, features: {...} })
 * into v2 flat overrides.
 */
export function migrateV1(raw: Record<string, any>): Record<string, unknown> {
    if (!raw || typeof raw !== 'object') return {};
    const flatAlready = Object.keys(raw).some((k) => k.includes('.'));
    if (flatAlready) return raw;
    const out: Record<string, unknown> = {};
    const ed = raw.editor ?? {};
    for (const k of ['fontSize', 'fontFamily', 'tabSize', 'wordWrap', 'minimap', 'lineNumbers', 'renderWhitespace', 'autoIndent']) {
        if (ed[k] !== undefined) out[`editor.${k}`] = ed[k];
    }
    if (ed.autoSave !== undefined) out['files.autoSave'] = ed.autoSave ? 'afterDelay' : 'off';
    if (ed.autoSaveDelay !== undefined) out['files.autoSaveDelay'] = ed.autoSaveDelay;
    const bg = ed.backgroundImage;
    if (bg && typeof bg === 'object') {
        for (const k of ['enabled', 'imageId', 'position', 'opacity', 'size', 'rotation', 'flipHorizontal', 'customX', 'customY']) {
            if (bg[k] !== undefined) out[`background.${k}`] = bg[k];
        }
    }
    const th = raw.theme ?? {};
    if (th.current) out['workbench.colorTheme'] = th.current;
    if (th.codeHighlightTheme) out['editor.codeTheme'] = th.codeHighlightTheme;
    if (th.customThemePath) {
        out['editor.customThemePath'] = th.customThemePath;
        out['editor.codeTheme'] = 'custom';
    }
    const f = raw.features ?? {};
    if (f.showMemoryUsage !== undefined) out['statusBar.memory'] = f.showMemoryUsage;
    if (f.showCPUUsage !== undefined) out['statusBar.cpu'] = f.showCPUUsage;
    if (f.showWorkspaceLines !== undefined) out['statusBar.lineCount'] = f.showWorkspaceLines;
    const sc = raw.shortcuts ?? {};
    if (sc.preset === 'vscode' || sc.preset === 'default') out['keybindings.preset'] = sc.preset;
    if (sc.showWelcome === false) out['onboarding.completed'] = true;
    const bgr = raw.imageTools?.backgroundRemoval ?? {};
    if (bgr.quality) out['assets.bgRemoval.quality'] = bgr.quality;
    if (bgr.outputFormat) out['assets.bgRemoval.format'] = bgr.outputFormat;
    return out;
}
