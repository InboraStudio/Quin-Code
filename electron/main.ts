import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import { exec } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';

// Load native Rust module
let native: any = null;
try {
    // In development, load from native/target/release
    // In production, load from app.asar.unpacked or resources
    const nativeModulePath = app.isPackaged
        ? path.join(process.resourcesPath, 'native', 'quincode_native.node')
        : path.join(__dirname, '..', 'native', 'target', 'release', 'quincode_native.node');

    native = require(nativeModulePath);
    console.log('✅ Rust native module loaded successfully');
} catch (e: any) {
    console.warn('⚠️  Rust native module not available, using JavaScript fallback:', e.message);
    native = null;
}


// Feature Flags
import { featureFlags } from './feature-flags';

// User data paths
const USER_DATA_PATH = path.join(app.getPath('userData'), 'QuinCode');
const SETTINGS_PATH = path.join(USER_DATA_PATH, 'settings.json');
const RECENT_FILES_PATH = path.join(USER_DATA_PATH, 'recent-files.json');

// Path validation utilities for production security
function isValidPath(filePath: string): boolean {
    if (!filePath || typeof filePath !== 'string') return false;
    // Check for path traversal patterns
    const normalized = path.normalize(filePath);
    // Block obvious traversal attempts
    if (normalized.includes('..') && !path.isAbsolute(filePath)) {
        return false;
    }
    // Must be an absolute path
    return path.isAbsolute(normalized);
}

function validateFilePath(filePath: string): { valid: boolean; error?: string } {
    if (!filePath) {
        return { valid: false, error: 'File path is required' };
    }
    if (typeof filePath !== 'string') {
        return { valid: false, error: 'File path must be a string' };
    }
    if (!isValidPath(filePath)) {
        return { valid: false, error: 'Invalid file path' };
    }
    return { valid: true };
}

// Ensure user data directory exists
function ensureUserDataDir() {
    if (!fs.existsSync(USER_DATA_PATH)) {
        fs.mkdirSync(USER_DATA_PATH, { recursive: true });
    }
}

// Default settings
const DEFAULT_SETTINGS = {
    editor: {
        fontSize: 14,
        fontFamily: 'JetBrains Mono, Consolas, Courier New, monospace',
        tabSize: 2,
        wordWrap: 'on',
        minimap: true,
        autoSave: true,
        autoSaveDelay: 1000,
        lineNumbers: 'on',
        renderWhitespace: 'selection'
    },
    theme: {
        current: 'dark'
    },
    window: {
        width: 1200,
        height: 800,
        maximized: false
    }
};

// Load settings
async function loadSettings(): Promise<typeof DEFAULT_SETTINGS> {
    ensureUserDataDir();
    try {
        if (fs.existsSync(SETTINGS_PATH)) {
            const data = await fs.promises.readFile(SETTINGS_PATH, 'utf-8');
            return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
        }
    } catch (e) {
        console.error('Error loading settings:', e);
    }
    return DEFAULT_SETTINGS;
}

// Save settings
async function saveSettings(settings: typeof DEFAULT_SETTINGS): Promise<void> {
    ensureUserDataDir();
    await fs.promises.writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8');
}

// Recent file entry interface
interface RecentFileEntry {
    filePath: string;
    workspacePath: string | null;
}

// Load recent files
function loadRecentFiles(): RecentFileEntry[] {
    ensureUserDataDir();
    try {
        if (fs.existsSync(RECENT_FILES_PATH)) {
            const data = fs.readFileSync(RECENT_FILES_PATH, 'utf-8');
            const parsed = JSON.parse(data);

            // Migration: Handle old string[] format
            if (Array.isArray(parsed) && parsed.length > 0) {
                if (typeof parsed[0] === 'string') {
                    // Old format - convert to new format
                    return parsed.map((filePath: string) => ({
                        filePath,
                        workspacePath: null
                    }));
                }
            }

            return parsed;
        }
    } catch (e) {
        console.error('Error loading recent files:', e);
    }
    return [];
}

// Save recent files
function saveRecentFiles(files: RecentFileEntry[]) {
    ensureUserDataDir();
    // Keep only last 10 files
    const recentFiles = files.slice(0, 10);
    fs.writeFileSync(RECENT_FILES_PATH, JSON.stringify(recentFiles, null, 2));
}

// Add to recent files with workspace context
function addToRecentFiles(filePath: string, workspacePath: string | null = null) {
    const recentFiles = loadRecentFiles().filter(f => f.filePath !== filePath);
    recentFiles.unshift({ filePath, workspacePath });
    saveRecentFiles(recentFiles);
}

let mainWindow: BrowserWindow | null = null;
let settings = DEFAULT_SETTINGS; // Start with defaults, load async on app ready

// CLI Argument Parsing
interface ParsedCliArgs {
    newWindow: boolean;
    folder?: string;
    file?: string;
    protocolUrl?: string;
}

function parseCommandLineArgs(argv: string[]): ParsedCliArgs {
    const result: ParsedCliArgs = {
        newWindow: false
    };

    if (featureFlags.isVerboseLogging()) {
        console.log('Parsing CLI args:', argv);
    }

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];

        // Check for flags
        if (arg === '--new-window' || arg === '-n') {
            result.newWindow = true;
        } else if (arg.startsWith('--folder=')) {
            result.folder = arg.substring('--folder='.length).replace(/"/g, '');
        } else if (arg.startsWith('--file=')) {
            result.file = arg.substring('--file='.length).replace(/"/g, '');
        } else if (arg.startsWith('--protocol-url=')) {
            result.protocolUrl = arg.substring('--protocol-url='.length).replace(/"/g, '');
        } else if (i > 0 && !arg.startsWith('-') && fs.existsSync(arg)) {
            // Positional argument that is a valid path
            const stat = fs.statSync(arg);
            if (stat.isDirectory()) {
                result.folder = arg;
            } else {
                result.file = arg;
            }
        }
    }

    return result;
}

function parseProtocolUrl(url: string): ParsedCliArgs {
    const result: ParsedCliArgs = {
        newWindow: false
    };

    try {
        // Remove protocol prefix (quincode://)
        const urlWithoutProtocol = url.replace(/^quincode:\/\//i, '');

        // Parse as URL
        const parsedUrl = new URL('http://dummy/' + urlWithoutProtocol);
        const action = parsedUrl.pathname.replace('/', '');
        const params = parsedUrl.searchParams;

        const targetPath = params.get('path');
        if (!targetPath) {
            console.warn('Protocol URL missing path parameter');
            return result;
        }

        // Determine action
        if (action === 'file' || action === 'open') {
            if (fs.existsSync(targetPath)) {
                const stat = fs.statSync(targetPath);
                if (stat.isDirectory()) {
                    result.folder = targetPath;
                } else {
                    result.file = targetPath;
                }
            } else {
                result.file = targetPath;
            }
        } else if (action === 'folder') {
            result.folder = targetPath;
        }

        // Check for line number (future enhancement)
        const line = params.get('line');
        if (line && result.file) {
            // Store line info for future use
            console.log(`Opening file at line ${line}`);
        }

    } catch (error) {
        console.error('Error parsing protocol URL:', error);
    }

    return result;
}

function handleCliArgs(args: ParsedCliArgs) {
    if (!featureFlags.isCliEnabled()) {
        console.warn('CLI support is disabled via feature flags');
        return;
    }

    // Handle protocol URL
    if (args.protocolUrl) {
        const protocolArgs = parseProtocolUrl(args.protocolUrl);
        args = { ...args, ...protocolArgs };
    }

    // Determine if we should create a new window or reuse existing
    const shouldCreateNewWindow = args.newWindow || !mainWindow || mainWindow.isDestroyed();

    if (!shouldCreateNewWindow && featureFlags.shouldReuseWindow()) {
        // Reuse existing window
        if (mainWindow) {
            mainWindow.focus();

            if (args.folder) {
                readDirectoryTreeAsync(args.folder).then(tree => {
                    mainWindow?.webContents.send('folder:opened', { path: args.folder, tree });
                    watchWorkspace(args.folder!);
                }).catch(error => {
                    console.error('Error loading directory tree:', error);
                });
            } else if (args.file) {
                fs.promises.readFile(args.file, 'utf-8').then(content => {
                    mainWindow?.webContents.send('file:opened', { path: args.file, content });
                    addToRecentFiles(args.file!, args.folder || null);
                }).catch(error => {
                    console.error('Error reading file:', error);
                });
            }
        }
    } else {
        // Create new window
        createWindow().then(() => {
            const sendPayload = async () => {
                if (args.folder) {
                    const tree = await readDirectoryTreeAsync(args.folder);
                    mainWindow?.webContents.send('folder:opened', { path: args.folder, tree });
                    watchWorkspace(args.folder);
                } else if (args.file) {
                    fs.promises.readFile(args.file, 'utf-8').then(content => {
                        mainWindow?.webContents.send('file:opened', { path: args.file, content });
                        addToRecentFiles(args.file!, args.folder || null);
                    }).catch(error => {
                        console.error('Error reading file:', error);
                    });
                }
            };

            // Enhanced reliability: Wait for window to fully load before sending data
            if (mainWindow && mainWindow.webContents.isLoading()) {
                mainWindow.webContents.once('did-finish-load', sendPayload);
            } else {
                sendPayload();
            }
        });
    }
}

function runBenchmarks() {
    console.log('--- STARTING SYSTEM STATS BENCHMARK ---');
    const iterations = 100;

    // JS Baseline
    const startJs = process.hrtime.bigint();
    for (let i = 0; i < iterations; i++) {
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const memUsagePercent = (usedMem / totalMem) * 100;
        getCpuUsage();
    }
    const endJs = process.hrtime.bigint();
    const durationJs = Number(endJs - startJs) / 1_000_000; // ms

    console.log(`[Benchmark] JS System Stats (${iterations} runs): ${durationJs.toFixed(3)} ms`);

    // Rust Native
    if (native && native.getSystemStats) {
        const startRust = process.hrtime.bigint();
        for (let i = 0; i < iterations; i++) {
            native.getSystemStats();
        }
        const endRust = process.hrtime.bigint();
        const durationRust = Number(endRust - startRust) / 1_000_000; // ms

        console.log(`[Benchmark] Rust System Stats (${iterations} runs): ${durationRust.toFixed(3)} ms`);
        console.log(`[Benchmark] Result: Rust is ${(durationJs / durationRust).toFixed(2)}x faster`);
    } else {
        console.log(`[Benchmark] Rust Native not loaded.`);
    }
    console.log('--- END BENCHMARK ---');
}

async function createWindow() {
    // Run benchmarks
    runBenchmarks();

    // Load settings...
    settings = await loadSettings();

    mainWindow = new BrowserWindow({
        width: settings.window.width,
        height: settings.window.height,
        minWidth: 800,
        minHeight: 600,
        frame: true,
        backgroundColor: settings.theme.current === 'dark' ? '#1e1e1e' : '#ffffff',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false
        },
        icon: path.join(__dirname, '../public/icon.png')
    });

    // Load the app
    if (process.env.VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
        mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }

    // Save window size on resize
    mainWindow.on('resize', () => {
        if (mainWindow && !mainWindow.isMaximized()) {
            const [width, height] = mainWindow.getSize();
            settings.window.width = width;
            settings.window.height = height;
            saveSettings(settings); // Fire and forget - no need to await in event handler
        }
    });

    mainWindow.on('maximize', () => {
        settings.window.maximized = true;
        saveSettings(settings);
    });

    mainWindow.on('unmaximize', () => {
        settings.window.maximized = false;
        saveSettings(settings);
    });

    if (settings.window.maximized) {
        mainWindow.maximize();
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    // Create application menu
    createMenu();
}

function createMenu() {
    const template: Electron.MenuItemConstructorOptions[] = [
        {
            label: 'File',
            submenu: [
                { label: 'New File', accelerator: 'CmdOrCtrl+N', click: () => mainWindow?.webContents.send('menu:new-file') },
                { label: 'Open File...', accelerator: 'CmdOrCtrl+O', click: () => handleOpenFile() },
                { label: 'Open Folder...', accelerator: 'CmdOrCtrl+K O', click: () => handleOpenFolder() },
                { type: 'separator' },
                { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => mainWindow?.webContents.send('menu:save') },
                { label: 'Save As...', accelerator: 'CmdOrCtrl+Shift+S', click: () => handleSaveAs() },
                { type: 'separator' },
                { label: 'Exit', accelerator: 'Alt+F4', click: () => app.quit() }
            ]
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                { type: 'separator' },
                { label: 'Find', accelerator: 'CmdOrCtrl+F', click: () => mainWindow?.webContents.send('menu:find') },
                { label: 'Replace', accelerator: 'CmdOrCtrl+H', click: () => mainWindow?.webContents.send('menu:replace') }
            ]
        },
        {
            label: 'View',
            submenu: [
                { role: 'reload' },
                { role: 'toggleDevTools' },
                { type: 'separator' },
                { role: 'resetZoom' },
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { type: 'separator' },
                { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Help',
            submenu: [
                { label: 'About QuinCode', click: () => showAbout() }
            ]
        }
    ];

    const menu = Menu.buildFromTemplate(template);
    // Hide the default menu bar - we'll use a custom one
    Menu.setApplicationMenu(null);
}

function showAbout() {
    dialog.showMessageBox(mainWindow!, {
        type: 'info',
        title: 'About QuinCode',
        message: 'QuinCode Editor',
        detail: `Version ${app.getVersion()}\n\nA lightweight, scalable code editor.`
    });
}

// File handlers
async function handleOpenFile() {
    const result = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openFile'],
        filters: [
            { name: 'All Files', extensions: ['*'] },
            { name: 'JavaScript', extensions: ['js', 'jsx', 'ts', 'tsx'] },
            { name: 'Python', extensions: ['py'] },
            { name: 'HTML', extensions: ['html', 'htm'] },
            { name: 'CSS', extensions: ['css', 'scss', 'sass', 'less'] },
            { name: 'JSON', extensions: ['json'] },
            { name: 'Markdown', extensions: ['md', 'markdown'] }
        ]
    });

    if (!result.canceled && result.filePaths.length > 0) {
        const filePath = result.filePaths[0];
        try {
            const content = await fs.promises.readFile(filePath, 'utf-8');
            // No workspace context when opening a single file
            addToRecentFiles(filePath, null);
            mainWindow?.webContents.send('file:opened', { path: filePath, content });
        } catch (error: any) {
            console.error('Failed to read file:', error);
            dialog.showErrorBox('Error Opening File', error.message);
        }
    }
}

async function handleOpenFolder() {
    const result = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openDirectory']
    });

    if (!result.canceled && result.filePaths.length > 0) {
        const folderPath = result.filePaths[0];
        const tree = await readDirectoryTreeAsync(folderPath);
        mainWindow?.webContents.send('folder:opened', { path: folderPath, tree });
    }
}

async function handleSaveAs() {
    mainWindow?.webContents.send('menu:save-as');
}

// Read directory tree (Rust-powered with JavaScript fallback)
async function readDirectoryTreeAsync(dirPath: string, depth = 0): Promise<any[]> {
    // Try to use Rust native module for blazing fast performance
    if (native && native.readDirectoryTree) {
        try {
            const maxDepth = 5;
            const result = native.readDirectoryTree(dirPath, maxDepth);
            console.log(`🚀 Loaded directory tree using Rust (${result.length} items)`);
            return result;
        } catch (e) {
            console.warn('Rust native module failed, falling back to JavaScript:', e);
        }
    }

    // JavaScript fallback
    if (depth > 5) return []; // Limit depth to avoid huge trees

    try {
        const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
        const items: any[] = [];

        // Sort: folders first, then files, alphabetically
        const sortedEntries = entries.sort((a, b) => {
            if (a.isDirectory() && !b.isDirectory()) return -1;
            if (!a.isDirectory() && b.isDirectory()) return 1;
            return a.name.localeCompare(b.name);
        });

        for (const entry of sortedEntries) {
            // Skip hidden files and node_modules
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;

            const fullPath = path.join(dirPath, entry.name);
            const item: any = {
                name: entry.name,
                path: fullPath,
                isDirectory: entry.isDirectory()
            };

            if (entry.isDirectory()) {
                item.children = await readDirectoryTreeAsync(fullPath, depth + 1);
                item.expanded = depth === 0; // Only expand root level
            }

            items.push(item);
        }

        return items;
    } catch (e) {
        console.error('Error reading directory:', e);
        return [];
    }
}

// System Monitoring
let lastCpuInfo = { idle: 0, total: 0 };

function getCpuUsage(): number {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;

    cpus.forEach((cpu) => {
        for (const type in cpu.times) {
            total += cpu.times[type as keyof typeof cpu.times];
        }
        idle += cpu.times.idle;
    });

    const idleDelta = idle - lastCpuInfo.idle;
    const totalDelta = total - lastCpuInfo.total;

    lastCpuInfo = { idle, total };

    const cpuUsage = totalDelta > 0 ? 100 - (100 * idleDelta / totalDelta) : 0;
    return Math.round(cpuUsage * 10) / 10; // Round to 1 decimal place
}

function getSystemStats() {
    // Try to use Rust native module
    if (native && native.getSystemStats) {
        try {
            const stats = native.getSystemStats();
            // NAPI i64 returns BigInt, convert to Number for math (safe for RAM sizes)
            const totalMem = Number(stats.totalMemory);
            const usedMem = Number(stats.usedMemory);
            const freeMem = Number(stats.freeMemory);

            return {
                ram: {
                    total: totalMem,
                    used: usedMem,
                    free: freeMem,
                    usagePercent: Math.round((usedMem / totalMem) * 100 * 10) / 10
                },
                cpu: {
                    usagePercent: Math.round(stats.cpuUsage * 10) / 10
                }
            };
        } catch (e) {
            console.warn('Rust system stats failed, falling back to JS:', e);
        }
    }

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsagePercent = (usedMem / totalMem) * 100;

    return {
        ram: {
            total: totalMem,
            used: usedMem,
            free: freeMem,
            usagePercent: Math.round(memUsagePercent * 10) / 10
        },
        cpu: {
            usagePercent: getCpuUsage()
        }
    };
}

// Initialize CPU tracking
getCpuUsage();

// Workspace Line Counter
let cachedWorkspacePath: string | null = null;
let cachedLineCount: number = 0;
let lastCountTime: number = 0;
const CACHE_DURATION = 5000; // Cache for 5 seconds (more responsive)
const MAX_FILES_TO_COUNT = 5000; // Limit to prevent crashes
const MAX_COUNT_TIME = 10000; // 10 second timeout
let filesProcessed = 0;
let countStartTime = 0;

async function countLinesInFileAsync(filePath: string): Promise<number> {
    try {
        const content = await fs.promises.readFile(filePath, 'utf-8');
        return content.split('\n').length;
    } catch {
        return 0;
    }
}

async function countWorkspaceLinesAsync(dirPath: string, depth = 0): Promise<number> {
    // Safety check: prevent crashes on huge workspaces
    if (depth > 5) { // Reduced from 10 for safety
        console.warn(`Max depth reached at: ${dirPath}`);
        return 0;
    }

    // Check file count limit
    if (filesProcessed >= MAX_FILES_TO_COUNT) {
        console.warn(`Max files limit reached (${MAX_FILES_TO_COUNT})`);
        return 0;
    }

    // Check timeout
    if (Date.now() - countStartTime > MAX_COUNT_TIME) {
        console.warn('Workspace line counting timeout exceeded');
        return 0;
    }

    let totalLines = 0;
    const codeExtensions = new Set([
        'js', 'jsx', 'ts', 'tsx', 'vue', 'py', 'java', 'cpp', 'c', 'h', 'hpp',
        'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'scala', 'r', 'dart',
        'html', 'css', 'scss', 'sass', 'less', 'json', 'xml', 'yaml', 'yml',
        'md', 'sql', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'
    ]);

    try {
        const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });

        for (const entry of entries) {
            // Check limits before processing each entry
            if (filesProcessed >= MAX_FILES_TO_COUNT || Date.now() - countStartTime > MAX_COUNT_TIME) {
                break;
            }

            // Skip hidden files, node_modules, and common build directories
            if (
                entry.name.startsWith('.') ||
                entry.name === 'node_modules' ||
                entry.name === 'dist' ||
                entry.name === 'build' ||
                entry.name === 'out' ||
                entry.name === 'target' ||
                entry.name === '__pycache__' ||
                entry.name === 'vendor' ||
                entry.name === 'bin' ||
                entry.name === 'obj'
            ) {
                continue;
            }

            const fullPath = path.join(dirPath, entry.name);

            if (entry.isDirectory()) {
                totalLines += await countWorkspaceLinesAsync(fullPath, depth + 1);
            } else if (entry.isFile()) {
                const ext = path.extname(entry.name).substring(1).toLowerCase();
                if (codeExtensions.has(ext)) {
                    filesProcessed++;
                    totalLines += await countLinesInFileAsync(fullPath);
                }
            }
        }
    } catch (e) {
        console.error('Error counting lines in directory:', dirPath, e);
    }

    return totalLines;
}

async function getWorkspaceLineCountAsync(workspacePath: string | null): Promise<number> {
    if (!workspacePath) return 0;

    const now = Date.now();

    // Return cached value if workspace hasn't changed and cache is still valid
    if (
        cachedWorkspacePath === workspacePath &&
        now - lastCountTime < CACHE_DURATION
    ) {
        return cachedLineCount;
    }

    try {
        // Reset counters for new count
        filesProcessed = 0;
        countStartTime = now;

        // Recalculate with safeguards
        const lineCount = await countWorkspaceLinesAsync(workspacePath);

        // Log if limits were hit
        if (filesProcessed >= MAX_FILES_TO_COUNT) {
            console.log(`⚠️ Workspace too large, counted ${filesProcessed} files (limit: ${MAX_FILES_TO_COUNT}). Line count is approximate.`);
        }

        if (now - countStartTime > MAX_COUNT_TIME - 1000) {
            console.log(`⚠️ Workspace line counting took too long. Line count is approximate.`);
        }

        cachedWorkspacePath = workspacePath;
        cachedLineCount = lineCount;
        lastCountTime = now;

        console.log(`Workspace line count: ${lineCount} lines from ${filesProcessed} files`);
        return lineCount;
    } catch (error) {
        console.error('Critical error counting workspace lines:', error);
        // Return 0 instead of crashing
        return 0;
    }
}

// File System Watcher for Real-time File Explorer Updates
const workspaceWatchers = new Map<string, fs.FSWatcher>();
const watcherDebounceTimers = new Map<string, NodeJS.Timeout>();
const watcherRetryCount = new Map<string, number>(); // Track restart attempts
const DEBOUNCE_DELAY = 300; // ms - prevents flooding on rapid changes
const MAX_WATCHER_RETRIES = 3; // Prevent infinite restart loop

function watchWorkspace(workspacePath: string): boolean {
    try {
        // Clean up existing watcher if any
        unwatchWorkspace(workspacePath);

        // Reset retry count on new watch attempt
        watcherRetryCount.set(workspacePath, 0);

        console.log(`📁 Starting file watcher for: ${workspacePath}`);

        // Use fs.watch with recursive option (works on Windows)
        const watcher = fs.watch(workspacePath, { recursive: true }, (eventType, filename) => {
            if (!filename) return;

            // Filter out temporary files and system files
            const filenameLower = filename.toLowerCase();
            if (
                filenameLower.includes('~') ||
                filenameLower.endsWith('.tmp') ||
                filenameLower.endsWith('.swp') ||
                filenameLower.startsWith('.') ||
                filenameLower.includes('\\.git\\') ||
                filenameLower.includes('\\node_modules\\')
            ) {
                return;
            }

            // Debounce: group rapid changes into single refresh
            const debounceKey = workspacePath;

            if (watcherDebounceTimers.has(debounceKey)) {
                clearTimeout(watcherDebounceTimers.get(debounceKey)!);
            }

            const timer = setTimeout(() => {
                watcherDebounceTimers.delete(debounceKey);

                // Invalidate line count cache when files change
                if (cachedWorkspacePath === workspacePath) {
                    lastCountTime = 0; // Force recount on next request
                }

                // Notify renderer process of changes
                if (mainWindow && !mainWindow.isDestroyed()) {
                    console.log(`🔄 File system changed: ${eventType} - ${filename}`);
                    mainWindow.webContents.send('folder:changed', {
                        workspacePath,
                        eventType,
                        filename
                    });
                }
            }, DEBOUNCE_DELAY);

            watcherDebounceTimers.set(debounceKey, timer);
        });

        watcher.on('error', (error) => {
            console.error('File watcher error:', error);
            // Try to recover by restarting the watcher with retry limit
            const retries = watcherRetryCount.get(workspacePath) || 0;
            if (retries < MAX_WATCHER_RETRIES && workspaceWatchers.has(workspacePath)) {
                watcherRetryCount.set(workspacePath, retries + 1);
                console.log(`🔁 Attempting to restart file watcher (attempt ${retries + 1}/${MAX_WATCHER_RETRIES})...`);
                setTimeout(() => {
                    if (workspaceWatchers.has(workspacePath)) {
                        watchWorkspace(workspacePath);
                    }
                }, 5000);
            } else {
                console.error(`❌ File watcher failed after ${MAX_WATCHER_RETRIES} retries, giving up.`);
                watcherRetryCount.delete(workspacePath);
            }
        });

        workspaceWatchers.set(workspacePath, watcher);
        return true;
    } catch (error) {
        console.error('Failed to start file watcher:', error);
        return false;
    }
}

function unwatchWorkspace(workspacePath: string): void {
    const watcher = workspaceWatchers.get(workspacePath);
    if (watcher) {
        console.log(`📁 Stopping file watcher for: ${workspacePath}`);
        watcher.close();
        workspaceWatchers.delete(workspacePath);
    }

    // Clear any pending debounce timers
    const timer = watcherDebounceTimers.get(workspacePath);
    if (timer) {
        clearTimeout(timer);
        watcherDebounceTimers.delete(workspacePath);
    }
}

// Clean up all watchers on app quit
app.on('before-quit', () => {
    console.log('🧹 Cleaning up file watchers...');
    workspaceWatchers.forEach((watcher, path) => {
        unwatchWorkspace(path);
    });
});


ipcMain.handle('dialog:openFile', handleOpenFile);
ipcMain.handle('dialog:openFolder', handleOpenFolder);

ipcMain.handle('dialog:saveFile', async (_event, { defaultPath, content }) => {
    const result = await dialog.showSaveDialog(mainWindow!, {
        defaultPath,
        filters: [
            { name: 'All Files', extensions: ['*'] }
        ]
    });

    if (!result.canceled && result.filePath) {
        await fs.promises.writeFile(result.filePath, content, 'utf-8');
        // No workspace context for save as dialog
        addToRecentFiles(result.filePath, null);
        return result.filePath;
    }
    return null;
});

ipcMain.handle('file:read', async (_event, filePath: string, workspacePath?: string | null) => {
    // Validate path for security
    const validation = validateFilePath(filePath);
    if (!validation.valid) {
        return { success: false, error: validation.error };
    }
    try {
        const content = await fs.promises.readFile(filePath, 'utf-8');
        addToRecentFiles(filePath, workspacePath || null);
        return { success: true, content };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:write', async (_event, { path: filePath, content }) => {
    // Validate path for security
    const validation = validateFilePath(filePath);
    if (!validation.valid) {
        return { success: false, error: validation.error };
    }
    try {
        await fs.promises.writeFile(filePath, content, 'utf-8');
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:exists', async (_event, filePath: string) => {
    try {
        await fs.promises.access(filePath);
        return true;
    } catch {
        return false;
    }
});

ipcMain.handle('folder:read', async (_event, folderPath: string) => {
    // Validate path for security
    const validation = validateFilePath(folderPath);
    if (!validation.valid) {
        return [];
    }
    const tree = await readDirectoryTreeAsync(folderPath);
    return tree;
});

// File watcher IPC handlers
ipcMain.handle('folder:watch', async (_event, folderPath: string) => {
    return watchWorkspace(folderPath);
});

ipcMain.handle('folder:unwatch', async (_event, folderPath: string) => {
    unwatchWorkspace(folderPath);
    return { success: true };
});

// File operation handlers
ipcMain.handle('file:rename', async (_event, { oldPath, newPath }: { oldPath: string; newPath: string }) => {
    // Validate both paths for security
    const oldValidation = validateFilePath(oldPath);
    const newValidation = validateFilePath(newPath);
    if (!oldValidation.valid) {
        return { success: false, error: oldValidation.error };
    }
    if (!newValidation.valid) {
        return { success: false, error: newValidation.error };
    }
    try {
        await fs.promises.rename(oldPath, newPath);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:delete', async (_event, filePath: string) => {
    // Validate path for security
    const validation = validateFilePath(filePath);
    if (!validation.valid) {
        return { success: false, error: validation.error };
    }
    try {
        // Use shell.trashItem for safe deletion (moves to recycle bin)
        const { shell } = require('electron');
        await shell.trashItem(filePath);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:createFile', async (_event, { dirPath, fileName }: { dirPath: string; fileName: string }) => {
    // Validate directory path for security
    const validation = validateFilePath(dirPath);
    if (!validation.valid) {
        return { success: false, error: validation.error };
    }
    // Sanitize filename - remove path traversal attempts
    const sanitizedFileName = fileName.replace(/[\/\\]/g, '_');
    try {
        // Default to .txt if no extension provided
        const finalFileName = sanitizedFileName.includes('.') ? sanitizedFileName : `${sanitizedFileName}.txt`;
        const fullPath = path.join(dirPath, finalFileName);

        // Create empty file
        await fs.promises.writeFile(fullPath, '', 'utf-8');
        return { success: true, path: fullPath, fileName: finalFileName };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:createFolder', async (_event, { dirPath, folderName }: { dirPath: string; folderName: string }) => {
    try {
        const fullPath = path.join(dirPath, folderName);
        await fs.promises.mkdir(fullPath, { recursive: true });
        return { success: true, path: fullPath };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:move', async (_event, { sourcePath, destPath }: { sourcePath: string; destPath: string }) => {
    try {
        // If destination is a directory, move file into it with same name
        try {
            const destStat = await fs.promises.stat(destPath);
            if (destStat.isDirectory()) {
                const fileName = path.basename(sourcePath);
                destPath = path.join(destPath, fileName);
            }
        } catch {
            // destPath doesn't exist, which is fine
        }

        await fs.promises.rename(sourcePath, destPath);
        return { success: true, newPath: destPath };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:copy', async (_event, { sourcePath, destPath }: { sourcePath: string; destPath: string }) => {
    try {
        // If destination is a directory, copy file into it with same name
        try {
            const destStat = await fs.promises.stat(destPath);
            if (destStat.isDirectory()) {
                const fileName = path.basename(sourcePath);
                destPath = path.join(destPath, fileName);
            }
        } catch {
            // destPath doesn't exist, which is fine
        }

        // Check if source is a directory
        const stats = await fs.promises.stat(sourcePath);
        if (stats.isDirectory()) {
            // Recursively copy directory
            await copyDirectoryAsync(sourcePath, destPath);
        } else {
            // Copy file
            await fs.promises.copyFile(sourcePath, destPath);
        }

        return { success: true, newPath: destPath };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Helper function to copy directory recursively (async)
async function copyDirectoryAsync(source: string, destination: string): Promise<void> {
    // Create destination directory
    await fs.promises.mkdir(destination, { recursive: true });

    // Read all entries in the source directory
    const entries = await fs.promises.readdir(source, { withFileTypes: true });

    for (const entry of entries) {
        const sourcePath = path.join(source, entry.name);
        const destPath = path.join(destination, entry.name);

        if (entry.isDirectory()) {
            await copyDirectoryAsync(sourcePath, destPath);
        } else {
            await fs.promises.copyFile(sourcePath, destPath);
        }
    }
}

ipcMain.handle('shell:showItemInFolder', async (_event, filePath: string) => {
    try {
        const { shell } = require('electron');
        shell.showItemInFolder(filePath);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Check if path is a directory (for drag and drop)
ipcMain.handle('file:checkIsDirectory', async (_event, filePath: string) => {
    try {
        const stats = await fs.promises.stat(filePath);
        return { isDirectory: stats.isDirectory() };
    } catch (e: any) {
        return { isDirectory: false, error: e.message };
    }
});

// Open folder in new window (for drag and drop)
ipcMain.handle('folder:openInNewWindow', async (_event, folderPath: string) => {
    try {
        // Spawn a new instance of the app with the folder path as argument
        const { spawn } = require('child_process');
        const exePath = app.getPath('exe');

        // Start new process with the folder path
        spawn(exePath, [folderPath], {
            detached: true,
            stdio: 'ignore'
        }).unref();

        return { success: true };
    } catch (e: any) {
        console.error('Failed to open folder in new window:', e);
        return { success: false, error: e.message };
    }
});


ipcMain.handle('settings:load', async () => {
    return await loadSettings();
});

ipcMain.handle('settings:save', async (_event, newSettings) => {
    settings = { ...settings, ...newSettings };
    await saveSettings(settings);
    return settings;
});

ipcMain.handle('recentFiles:load', async () => {
    return loadRecentFiles();
});

ipcMain.handle('recentFiles:clear', async () => {
    saveRecentFiles([]);
    return [];
});

// System stats
ipcMain.handle('system:getStats', async () => {
    return getSystemStats();
});

// Workspace line count
ipcMain.handle('workspace:getLineCount', async (_event, workspacePath: string | null) => {
    return await getWorkspaceLineCountAsync(workspacePath);
});

// Fast file search (Rust-powered)
ipcMain.handle('file:search', async (_event, { directory, pattern, options }) => {
    if (native && native.fastSearch) {
        try {
            const start = Date.now();
            const results = native.fastSearch(directory, pattern, options);
            const elapsed = Date.now() - start;
            console.log(`🚀 Fast search completed in ${elapsed}ms (${results.length} results)`);
            return { success: true, results, time: elapsed };
        } catch (e: any) {
            console.error('Rust search failed:', e);
            return { success: false, error: e.message };
        }
    } else {
        return { success: false, error: 'Native module not available' };
    }
});

// Count files in directory (Rust-powered)
ipcMain.handle('file:countFiles', async (_event, { directory, maxDepth }) => {
    if (native && native.countFiles) {
        try {
            const count = native.countFiles(directory, maxDepth);
            return { success: true, count };
        } catch (e: any) {
            return { success: false, error: e.message };
        }
    } else {
        return { success: false, error: 'Native module not available' };
    }
});

// Feature Flags IPC Handlers
ipcMain.handle('features:getAll', async () => {
    return featureFlags.getAllFlags();
});

ipcMain.handle('features:getFlag', async (_event, flagName: string) => {
    return featureFlags.getFlag(flagName as any);
});

ipcMain.handle('features:setFlag', async (_event, { flagName, value }: { flagName: string; value: boolean }) => {
    featureFlags.setFlag(flagName as any, value);
    return { success: true };
});

ipcMain.handle('features:resetToDefaults', async () => {
    featureFlags.resetToDefaults();
    return { success: true };
});

// Global Search IPC Handlers
ipcMain.handle('search:init:deprecated', async (_event, workspacePath: string) => {
    if (native && native.initSearchIndex) {
        try {
            const result = native.initSearchIndex(workspacePath);
            console.log('✅ Search index initialized:', result);
            return { success: true };
        } catch (e: any) {
            console.error('Failed to initialize search index:', e);
            return { success: false, error: e.message };
        }
    } else {
        // Fallback: return success but with warning
        console.warn('⚠️ Rust native module not available for search');
        return { success: true, warning: 'Search will use fallback mode' };
    }
});

ipcMain.handle('search:query:deprecated', async (_event, { workspace, query, options }) => {
    console.log(`[Search] Received query: "${query}" in workspace: ${workspace}`);
    console.log(`[Search] Native module available: ${!!native}`);
    console.log(`[Search] executeSearch function: ${native && native.executeSearch ? 'yes' : 'no'}`);

    if (native && native.executeSearch) {
        try {
            const start = Date.now();
            const results = native.executeSearch(workspace, query, options);
            const elapsed = Date.now() - start;
            console.log(`🔍 Search query "${query}" completed in ${elapsed}ms (${results.length} results)`);
            return { success: true, results, time: elapsed };
        } catch (e: any) {
            console.error('Search query failed:', e);
            return { success: false, error: e.message };
        }
    } else {
        // Fallback: basic file search using existing readDirectoryTree
        console.log('[Search] Using JavaScript fallback mode');
        try {
            console.log(`[Search] Reading directory tree for: ${workspace}`);
            const tree = await readDirectoryTreeAsync(workspace);
            console.log(`[Search] Tree loaded, searching for: ${query}`);
            const results: any[] = [];

            function searchTree(nodes: any[], query: string) {
                for (const node of nodes) {
                    if (!node.isDirectory && node.name.toLowerCase().includes(query.toLowerCase())) {
                        results.push({
                            resultType: 'file',
                            path: node.path,
                            name: node.name,
                            score: 100
                        });
                    }
                    if (node.children) {
                        searchTree(node.children, query);
                    }
                }
            }

            searchTree(tree, query);
            console.log(`[Search] Fallback found ${results.length} results`);
            return { success: true, results, time: 0 };
        } catch (e: any) {
            console.error('[Search] Fallback failed:', e);
            return { success: false, error: e.message };
        }
    }
});

ipcMain.handle('search:updateFile', async (_event, { workspace, filePath }) => {
    if (native && native.updateFileInIndex) {
        try {
            native.updateFileInIndex(workspace, filePath);
            return { success: true };
        } catch (e: any) {
            console.error('Failed to update file in index:', e);
            return { success: false, error: e.message };
        }
    } else {
        // No-op in fallback mode
        return { success: true };
    }
});


// Read image file as base64
ipcMain.handle('file:readImage', async (_event, filePath: string) => {
    try {
        const data = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase().substring(1);

        // Map file extensions to MIME types
        const mimeTypes: { [key: string]: string } = {
            'png': 'image/png',
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'gif': 'image/gif',
            'webp': 'image/webp',
            'svg': 'image/svg+xml',
            'ico': 'image/x-icon',
            'bmp': 'image/bmp',
            'tiff': 'image/tiff',
            'tif': 'image/tiff'
        };

        const mimeType = mimeTypes[ext] || 'application/octet-stream';
        const base64 = data.toString('base64');
        const dataUrl = `data:${mimeType};base64,${base64}`;

        // Get file size
        const stats = fs.statSync(filePath);

        return {
            success: true,
            dataUrl,
            size: stats.size,
            mimeType
        };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Write image file from base64 data URL (for image editor)
ipcMain.handle('file:writeImage', async (_event, { path: filePath, dataUrl }: { path: string; dataUrl: string }) => {
    try {
        // Extract base64 data from data URL
        const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
        const buffer = Buffer.from(base64Data, 'base64');

        fs.writeFileSync(filePath, buffer);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Read binary file (for PDFs and other binary formats)
ipcMain.handle('file:readBinary', async (_event, filePath: string) => {
    try {
        const data = fs.readFileSync(filePath);
        const stats = fs.statSync(filePath);

        // Convert Buffer to ArrayBuffer
        const arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);

        return {
            success: true,
            data: arrayBuffer,
            size: stats.size
        };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Write binary file (for format converter)
ipcMain.handle('file:writeBinary', async (_event, { path: filePath, data }: { path: string; data: number[] }) => {
    try {
        const buffer = Buffer.from(data);
        fs.writeFileSync(filePath, buffer);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

// Terminal Management
import { spawn } from 'child_process';

const terminals = new Map<string, any>();

// Try to import node-pty, fallback to child_process if unavailable
let pty: any = null;
try {
    pty = require('node-pty');
    // Test if it actually works
    pty.spawn('cmd.exe', ['/c', 'echo test'], { name: 'xterm-256color', cols: 80, rows: 24 });
    console.log('✅ node-pty loaded - full terminal support available');
} catch (e: any) {
    console.log('⚠️  node-pty not available - using fallback mode:', e.message);
    pty = null; // Ensure it's null if load/test fails
}

ipcMain.handle('terminal:create', async (event, { id, cwd, shell }) => {
    try {
        const terminalCwd = cwd || process.env.USERPROFILE || process.cwd();
        const terminalShell = shell || 'powershell.exe';

        if (pty) {
            // Use node-pty for full interactive terminal support
            const ptyProcess = pty.spawn(terminalShell, ['-NoLogo'], {
                name: 'xterm-256color',
                cols: 80,
                rows: 24,
                cwd: terminalCwd,
                env: process.env
            });

            terminals.set(id, ptyProcess);

            ptyProcess.onData((data: string) => {
                event.sender.send('terminal:data', { id, data });
            });

            ptyProcess.onExit(() => {
                event.sender.send('terminal:exit', { id });
                terminals.delete(id);
            });

            return { success: true, mode: 'pty' };
        } else {
            // Fallback: Use improved child_process with input buffering
            const terminalProcess = spawn(terminalShell, ['-NoLogo', '-NoExit', '-Command', '-'], {
                cwd: terminalCwd,
                env: {
                    ...process.env,
                    TERM: 'dumb', // Simpler terminal mode
                    POWERSHELL_TELEMETRY_OPTOUT: '1' // Reduce startup output
                },
                shell: false,
                stdio: ['pipe', 'pipe', 'pipe']
            });

            const terminalData = {
                process: terminalProcess,
                inputBuffer: '',
                sender: event.sender
            };
            terminals.set(id, terminalData);

            terminalProcess.stdout?.setEncoding('utf8');
            terminalProcess.stderr?.setEncoding('utf8');

            // Filter out problematic control sequences from PowerShell output
            const cleanOutput = (text: string): string => {
                // Remove VT sequences that xterm can't parse in dumb mode
                return text
                    .replace(/\x1b\][^\x07]*\x07/g, '') // Remove OSC sequences
                    .replace(/\x1b\[\?[0-9;]*[a-zA-Z]/g, '') // Remove private mode sequences
                    .replace(/\x1b\[[0-9;]*[ABCDJK]/g, '') // Remove cursor movement
                    .replace(/\x1b\[\d*;?\d*H/g, ''); // Remove cursor positioning
            };

            // Error handling for streams to prevent main process crashes (EPIPE)
            const handleStreamError = (err: any) => {
                console.warn('Terminal stream error (handled):', err.message);
                // Don't kill the whole app, just log it. The process exit handler will clean up.
            };

            terminalProcess.stdin?.on('error', handleStreamError);
            terminalProcess.stdout?.on('error', handleStreamError);
            terminalProcess.stderr?.on('error', handleStreamError);

            terminalProcess.stdout?.on('data', (data) => {
                try {
                    const cleaned = cleanOutput(data.toString());
                    if (cleaned.trim() || cleaned.includes('\n')) {
                        event.sender.send('terminal:data', { id, data: cleaned });
                    }
                } catch (e) {
                    console.error('Error processing terminal output:', e);
                }
            });

            terminalProcess.stderr?.on('data', (data) => {
                try {
                    const cleaned = cleanOutput(data.toString());
                    event.sender.send('terminal:data', { id, data: cleaned });
                } catch (e) {
                    // Ignore encoding errors on stderr
                }
            });

            terminalProcess.on('exit', (code) => {
                event.sender.send('terminal:exit', { id, code });
                terminals.delete(id);
            });

            terminalProcess.on('error', (err) => {
                console.error('Terminal process error:', err);
                if (!event.sender.isDestroyed()) {
                    event.sender.send('terminal:data', { id, data: `\r\n\x1b[31mTerminal error: ${err.message}\x1b[0m\r\n` });
                }
            });

            // Send initial prompt indicator
            setTimeout(() => {
                if (!event.sender.isDestroyed()) {
                    event.sender.send('terminal:data', { id, data: `PS ${terminalCwd}> ` });
                }
            }, 500);

            return { success: true, mode: 'child_process' };
        }
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('terminal:write', async (event, { id, data }) => {
    const terminal = terminals.get(id);
    if (!terminal) return;

    if (terminal.write) {
        // node-pty - full interactive mode
        terminal.write(data);
    } else if (terminal.process) {
        // child_process fallback with line buffering and local echo
        const termData = terminal;

        // Handle special keys
        if (data === '\x7f' || data === '\x08') {
            // Backspace - remove last char from buffer and send backspace sequence
            if (termData.inputBuffer.length > 0) {
                termData.inputBuffer = termData.inputBuffer.slice(0, -1);
                // Echo backspace (move left, space, move left)
                event.sender.send('terminal:data', { id, data: '\x08 \x08' });
            }
        } else if (data === '\r' || data === '\n') {
            // Enter key - execute command
            event.sender.send('terminal:data', { id, data: '\r\n' }); // Echo newline

            const command = termData.inputBuffer.trim();
            termData.inputBuffer = '';

            if (command && termData.process.stdin) {
                try {
                    // Check if stdin is still writable and OPEN
                    if (termData.process.stdin.writable && !termData.process.stdin.destroyed) {
                        termData.process.stdin.write(command + '\n', (err: any) => {
                            if (err) console.error('Write error:', err);
                        });
                    } else {
                        event.sender.send('terminal:data', { id, data: '\r\n\x1b[31mTerminal process has ended\x1b[0m\r\n' });
                    }
                } catch (e: any) {
                    console.error('Terminal stdin write error:', e.message);
                    event.sender.send('terminal:data', { id, data: '\r\n\x1b[31mTerminal error: ' + e.message + '\x1b[0m\r\n' });
                }
            } else if (!command) {
                // Empty command - just show new prompt
                event.sender.send('terminal:data', { id, data: 'PS> ' });
            }
        } else if (data.charCodeAt(0) >= 32 && data.charCodeAt(0) < 127) {
            // Printable character - add to buffer and echo
            termData.inputBuffer += data;
            event.sender.send('terminal:data', { id, data }); // Echo the character
        } else if (data === '\x03') {
            // Ctrl+C - clear buffer and show new prompt
            termData.inputBuffer = '';
            event.sender.send('terminal:data', { id, data: '^C\r\nPS> ' });
        }
    }
});

ipcMain.handle('terminal:resize', async (_event, { id, cols, rows }) => {
    const terminal = terminals.get(id);
    if (!terminal) return;

    if (terminal.resize) {
        // node-pty supports resize
        terminal.resize(cols, rows);
    }
    // child_process doesn't support resize
    return { success: true };
});

ipcMain.handle('terminal:kill', async (_event, { id }) => {
    const terminal = terminals.get(id);
    if (terminal) {
        if (terminal.kill) {
            // node-pty
            terminal.kill();
        } else if (terminal.process) {
            // child_process cleanup
            try {
                // Remove all listeners to prevent EPIPE during kill
                terminal.process.stdout?.removeAllListeners();
                terminal.process.stderr?.removeAllListeners();
                terminal.process.stdin?.removeAllListeners();

                // Destroy streams
                terminal.process.stdin?.destroy();
                terminal.process.stdout?.destroy();
                terminal.process.stderr?.destroy();

                terminal.process.kill();
            } catch (e) {
                console.error('Error killing terminal process:', e);
            }
        }
        terminals.delete(id);
    }
    return { success: true };
});

// Global error handler to prevent app crashes from pipe errors
process.on('uncaughtException', (error) => {
    // Check for EPIPE or stream-related errors
    if (error.message.includes('EPIPE') || error.message.includes('read EPIPE')) {
        console.warn('Supressed EPIPE error:', error.message);
        return; // Ignore
    }

    // Log other errors but try to keep running if possible
    console.error('Uncaught Exception:', error);
    // Only exit if critical? Electron usually keeps running unless we exit.
});

// Discord RPC
import { DiscordManager } from './discord.ts';

const DISCORD_CLIENT_ID = '1450916089705009233'; // TODO: Replace with your actual Client ID
const discordManager = new DiscordManager(DISCORD_CLIENT_ID);

ipcMain.handle('discord:connect', async () => {
    return await discordManager.connect();
});

ipcMain.handle('discord:disconnect', async () => {
    return await discordManager.disconnect();
});

ipcMain.handle('discord:setActivity', async (_event, details) => {
    return await discordManager.setActivity(details);
});

ipcMain.handle('discord:status', async () => {
    return discordManager.getStatus();
});

// Shell - Open External URLs
import { shell } from 'electron';

ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    try {
        await shell.openExternal(url);
    } catch (e: any) {
        console.error('Error opening external URL:', e);
    }
});

// Global Search Handlers
ipcMain.handle('search:init', async (_event, workspacePath) => {
    try {
        if (native && native.initSearchIndex) {
            console.log('Indexing workspace:', workspacePath);
            const result = native.initSearchIndex(workspacePath);
            return { success: true, message: result };
        }
        return { success: false, error: 'Native search module not loaded' };
    } catch (e: any) {
        console.error('Search init error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('search:query', async (_event, { workspace, query, options }) => {
    try {
        if (native && native.executeSearch) {
            const results = native.executeSearch(workspace, query, options);

            // Map Rust snake_case to TS camelCase
            const mappedResults = results.map((r: any) => ({
                resultType: r.result_type,
                path: r.path,
                name: r.name,
                score: r.score,
                line: r.line,
                column: r.column,
                preview: r.preview,
                kind: r.kind
            }));

            return { success: true, results: mappedResults };
        }
        return { success: false, error: 'Native search module not loaded' };
    } catch (e: any) {
        console.error('Search query error:', e);
        return { success: false, error: e.message };
    }
});

// Single Instance Lock - Prevent multiple instances
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    // Another instance is already running, quit this one
    console.log('Another instance of QuinCode is already running. Exiting...');
    app.quit();
} else {
    // Handle second instance attempts
    app.on('second-instance', (_event, commandLine, _workingDirectory) => {
        if (featureFlags.isVerboseLogging()) {
            console.log('Second instance detected with args:', commandLine);
        }

        // Parse arguments from second instance
        const args = parseCommandLineArgs(commandLine);

        // Handle the CLI args (will focus existing window or create new if --new-window)
        handleCliArgs(args);
    });
}

// Protocol Handler - Register quincode:// protocol
if (process.defaultApp) {
    if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('quincode', process.execPath, [path.resolve(process.argv[1])]);
    }
} else {
    app.setAsDefaultProtocolClient('quincode');
}

// Handle protocol URLs (Windows/Linux)
app.on('open-url', (event, url) => {
    event.preventDefault();

    if (featureFlags.isVerboseLogging()) {
        console.log('Protocol URL received:', url);
    }

    const args: ParsedCliArgs = {
        newWindow: false,
        protocolUrl: url
    };

    handleCliArgs(args);
});

// App lifecycle
app.whenReady().then(async () => {
    // Check if launched with CLI arguments
    const cliArgs = parseCommandLineArgs(process.argv);

    if (cliArgs.folder || cliArgs.file || cliArgs.protocolUrl) {
        // Launched with arguments, handle them
        if (featureFlags.isVerboseLogging()) {
            console.log('Launched with CLI args:', cliArgs);
        }
        handleCliArgs(cliArgs);
    } else {
        // Normal launch, create empty window
        await createWindow();
    }
    // Auto-connect to Discord on launch if desired, or wait for user action
    // await discordManager.connect(); 
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

