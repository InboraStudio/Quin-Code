"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
var electron_1 = require("electron");
var path = require("path");
var fs = require("fs");
var os = require("os");
// Load native Rust module
var native = null;
try {
    // In development, load from native/target/release
    // In production, load from app.asar.unpacked or resources
    var nativeModulePath = electron_1.app.isPackaged
        ? path.join(process.resourcesPath, 'native', 'target', 'release', 'quincode_native.dll')
        : path.join(__dirname, '..', 'native', 'target', 'release', 'quincode_native.dll');
    native = require(nativeModulePath);
    console.log('✅ Rust native module loaded successfully');
}
catch (e) {
    console.warn('⚠️  Rust native module not available, using JavaScript fallback:', e.message);
    native = null;
}
// User data paths
var USER_DATA_PATH = path.join(electron_1.app.getPath('userData'), 'QuinCode');
var SETTINGS_PATH = path.join(USER_DATA_PATH, 'settings.json');
var RECENT_FILES_PATH = path.join(USER_DATA_PATH, 'recent-files.json');
// Ensure user data directory exists
function ensureUserDataDir() {
    if (!fs.existsSync(USER_DATA_PATH)) {
        fs.mkdirSync(USER_DATA_PATH, { recursive: true });
    }
}
// Default settings
var DEFAULT_SETTINGS = {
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
function loadSettings() {
    ensureUserDataDir();
    try {
        if (fs.existsSync(SETTINGS_PATH)) {
            var data = fs.readFileSync(SETTINGS_PATH, 'utf-8');
            return __assign(__assign({}, DEFAULT_SETTINGS), JSON.parse(data));
        }
    }
    catch (e) {
        console.error('Error loading settings:', e);
    }
    return DEFAULT_SETTINGS;
}
// Save settings
function saveSettings(settings) {
    ensureUserDataDir();
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
}
// Load recent files
function loadRecentFiles() {
    ensureUserDataDir();
    try {
        if (fs.existsSync(RECENT_FILES_PATH)) {
            var data = fs.readFileSync(RECENT_FILES_PATH, 'utf-8');
            var parsed = JSON.parse(data);
            // Migration: Handle old string[] format
            if (Array.isArray(parsed) && parsed.length > 0) {
                if (typeof parsed[0] === 'string') {
                    // Old format - convert to new format
                    return parsed.map(function (filePath) { return ({
                        filePath: filePath,
                        workspacePath: null
                    }); });
                }
            }
            return parsed;
        }
    }
    catch (e) {
        console.error('Error loading recent files:', e);
    }
    return [];
}
// Save recent files
function saveRecentFiles(files) {
    ensureUserDataDir();
    // Keep only last 10 files
    var recentFiles = files.slice(0, 10);
    fs.writeFileSync(RECENT_FILES_PATH, JSON.stringify(recentFiles, null, 2));
}
// Add to recent files with workspace context
function addToRecentFiles(filePath, workspacePath) {
    if (workspacePath === void 0) { workspacePath = null; }
    var recentFiles = loadRecentFiles().filter(function (f) { return f.filePath !== filePath; });
    recentFiles.unshift({ filePath: filePath, workspacePath: workspacePath });
    saveRecentFiles(recentFiles);
}
var mainWindow = null;
var settings = loadSettings();
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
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
    }
    else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    // Save window size on resize
    mainWindow.on('resize', function () {
        if (mainWindow && !mainWindow.isMaximized()) {
            var _a = mainWindow.getSize(), width = _a[0], height = _a[1];
            settings.window.width = width;
            settings.window.height = height;
            saveSettings(settings);
        }
    });
    mainWindow.on('maximize', function () {
        settings.window.maximized = true;
        saveSettings(settings);
    });
    mainWindow.on('unmaximize', function () {
        settings.window.maximized = false;
        saveSettings(settings);
    });
    if (settings.window.maximized) {
        mainWindow.maximize();
    }
    mainWindow.on('closed', function () {
        mainWindow = null;
    });
    // Create application menu
    createMenu();
}
function createMenu() {
    var template = [
        {
            label: 'File',
            submenu: [
                { label: 'New File', accelerator: 'CmdOrCtrl+N', click: function () { return mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('menu:new-file'); } },
                { label: 'Open File...', accelerator: 'CmdOrCtrl+O', click: function () { return handleOpenFile(); } },
                { label: 'Open Folder...', accelerator: 'CmdOrCtrl+K O', click: function () { return handleOpenFolder(); } },
                { type: 'separator' },
                { label: 'Save', accelerator: 'CmdOrCtrl+S', click: function () { return mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('menu:save'); } },
                { label: 'Save As...', accelerator: 'CmdOrCtrl+Shift+S', click: function () { return handleSaveAs(); } },
                { type: 'separator' },
                { label: 'Exit', accelerator: 'Alt+F4', click: function () { return electron_1.app.quit(); } }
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
                { label: 'Find', accelerator: 'CmdOrCtrl+F', click: function () { return mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('menu:find'); } },
                { label: 'Replace', accelerator: 'CmdOrCtrl+H', click: function () { return mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('menu:replace'); } }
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
                { label: 'About QuinCode', click: function () { return showAbout(); } }
            ]
        }
    ];
    var menu = electron_1.Menu.buildFromTemplate(template);
    // Hide the default menu bar - we'll use a custom one
    electron_1.Menu.setApplicationMenu(null);
}
function showAbout() {
    electron_1.dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'About QuinCode',
        message: 'QuinCode Editor',
        detail: 'Version 1.0.0\n\nA lightweight, scalable code editor.'
    });
}
// File handlers
function handleOpenFile() {
    return __awaiter(this, void 0, void 0, function () {
        var result, filePath, content;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, electron_1.dialog.showOpenDialog(mainWindow, {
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
                    })];
                case 1:
                    result = _a.sent();
                    if (!result.canceled && result.filePaths.length > 0) {
                        filePath = result.filePaths[0];
                        content = fs.readFileSync(filePath, 'utf-8');
                        // No workspace context when opening a single file
                        addToRecentFiles(filePath, null);
                        mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('file:opened', { path: filePath, content: content });
                    }
                    return [2 /*return*/];
            }
        });
    });
}
function handleOpenFolder() {
    return __awaiter(this, void 0, void 0, function () {
        var result, folderPath, tree;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, electron_1.dialog.showOpenDialog(mainWindow, {
                        properties: ['openDirectory']
                    })];
                case 1:
                    result = _a.sent();
                    if (!result.canceled && result.filePaths.length > 0) {
                        folderPath = result.filePaths[0];
                        tree = readDirectoryTree(folderPath);
                        mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('folder:opened', { path: folderPath, tree: tree });
                    }
                    return [2 /*return*/];
            }
        });
    });
}
function handleSaveAs() {
    return __awaiter(this, void 0, void 0, function () {
        return __generator(this, function (_a) {
            mainWindow === null || mainWindow === void 0 ? void 0 : mainWindow.webContents.send('menu:save-as');
            return [2 /*return*/];
        });
    });
}
// Read directory tree (Rust-powered with JavaScript fallback)
function readDirectoryTree(dirPath, depth) {
    if (depth === void 0) { depth = 0; }
    // Try to use Rust native module for blazing fast performance
    if (native && native.readDirectoryTree) {
        try {
            var maxDepth = 5;
            var result = native.readDirectoryTree(dirPath, maxDepth);
            console.log("\uD83D\uDE80 Loaded directory tree using Rust (".concat(result.length, " items)"));
            return result;
        }
        catch (e) {
            console.warn('Rust native module failed, falling back to JavaScript:', e);
        }
    }
    // JavaScript fallback
    if (depth > 5)
        return []; // Limit depth to avoid huge trees
    try {
        var entries = fs.readdirSync(dirPath, { withFileTypes: true });
        var items = [];
        // Sort: folders first, then files, alphabetically
        var sortedEntries = entries.sort(function (a, b) {
            if (a.isDirectory() && !b.isDirectory())
                return -1;
            if (!a.isDirectory() && b.isDirectory())
                return 1;
            return a.name.localeCompare(b.name);
        });
        for (var _i = 0, sortedEntries_1 = sortedEntries; _i < sortedEntries_1.length; _i++) {
            var entry = sortedEntries_1[_i];
            // Skip hidden files and node_modules
            if (entry.name.startsWith('.') || entry.name === 'node_modules')
                continue;
            var fullPath = path.join(dirPath, entry.name);
            var item = {
                name: entry.name,
                path: fullPath,
                isDirectory: entry.isDirectory()
            };
            if (entry.isDirectory()) {
                item.children = readDirectoryTree(fullPath, depth + 1);
                item.expanded = depth === 0; // Only expand root level
            }
            items.push(item);
        }
        return items;
    }
    catch (e) {
        console.error('Error reading directory:', e);
        return [];
    }
}
// System Monitoring
var lastCpuInfo = { idle: 0, total: 0 };
function getCpuUsage() {
    var cpus = os.cpus();
    var idle = 0;
    var total = 0;
    cpus.forEach(function (cpu) {
        for (var type in cpu.times) {
            total += cpu.times[type];
        }
        idle += cpu.times.idle;
    });
    var idleDelta = idle - lastCpuInfo.idle;
    var totalDelta = total - lastCpuInfo.total;
    lastCpuInfo = { idle: idle, total: total };
    var cpuUsage = totalDelta > 0 ? 100 - (100 * idleDelta / totalDelta) : 0;
    return Math.round(cpuUsage * 10) / 10; // Round to 1 decimal place
}
function getSystemStats() {
    var totalMem = os.totalmem();
    var freeMem = os.freemem();
    var usedMem = totalMem - freeMem;
    var memUsagePercent = (usedMem / totalMem) * 100;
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
var cachedWorkspacePath = null;
var cachedLineCount = 0;
var lastCountTime = 0;
var CACHE_DURATION = 30000; // Cache for 30 seconds
var MAX_FILES_TO_COUNT = 5000; // Limit to prevent crashes
var MAX_COUNT_TIME = 10000; // 10 second timeout
var filesProcessed = 0;
var countStartTime = 0;
function countLinesInFile(filePath) {
    try {
        var content = fs.readFileSync(filePath, 'utf-8');
        return content.split('\n').length;
    }
    catch (_a) {
        return 0;
    }
}
function countWorkspaceLines(dirPath, depth) {
    if (depth === void 0) { depth = 0; }
    // Safety check: prevent crashes on huge workspaces
    if (depth > 5) { // Reduced from 10 for safety
        console.warn("Max depth reached at: ".concat(dirPath));
        return 0;
    }
    // Check file count limit
    if (filesProcessed >= MAX_FILES_TO_COUNT) {
        console.warn("Max files limit reached (".concat(MAX_FILES_TO_COUNT, ")"));
        return 0;
    }
    // Check timeout
    if (Date.now() - countStartTime > MAX_COUNT_TIME) {
        console.warn('Workspace line counting timeout exceeded');
        return 0;
    }
    var totalLines = 0;
    var codeExtensions = new Set([
        'js', 'jsx', 'ts', 'tsx', 'vue', 'py', 'java', 'cpp', 'c', 'h', 'hpp',
        'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'scala', 'r', 'dart',
        'html', 'css', 'scss', 'sass', 'less', 'json', 'xml', 'yaml', 'yml',
        'md', 'sql', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'
    ]);
    try {
        var entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (var _i = 0, entries_1 = entries; _i < entries_1.length; _i++) {
            var entry = entries_1[_i];
            // Check limits before processing each entry
            if (filesProcessed >= MAX_FILES_TO_COUNT || Date.now() - countStartTime > MAX_COUNT_TIME) {
                break;
            }
            // Skip hidden files, node_modules, and common build directories
            if (entry.name.startsWith('.') ||
                entry.name === 'node_modules' ||
                entry.name === 'dist' ||
                entry.name === 'build' ||
                entry.name === 'out' ||
                entry.name === 'target' ||
                entry.name === '__pycache__' ||
                entry.name === 'vendor' ||
                entry.name === 'bin' ||
                entry.name === 'obj') {
                continue;
            }
            var fullPath = path.join(dirPath, entry.name);
            if (entry.isDirectory()) {
                totalLines += countWorkspaceLines(fullPath, depth + 1);
            }
            else if (entry.isFile()) {
                var ext = path.extname(entry.name).substring(1).toLowerCase();
                if (codeExtensions.has(ext)) {
                    filesProcessed++;
                    totalLines += countLinesInFile(fullPath);
                }
            }
        }
    }
    catch (e) {
        console.error('Error counting lines in directory:', dirPath, e);
    }
    return totalLines;
}
function getWorkspaceLineCount(workspacePath) {
    if (!workspacePath)
        return 0;
    var now = Date.now();
    // Return cached value if workspace hasn't changed and cache is still valid
    if (cachedWorkspacePath === workspacePath &&
        now - lastCountTime < CACHE_DURATION) {
        return cachedLineCount;
    }
    try {
        // Reset counters for new count
        filesProcessed = 0;
        countStartTime = now;
        // Recalculate with safeguards
        var lineCount = countWorkspaceLines(workspacePath);
        // Log if limits were hit
        if (filesProcessed >= MAX_FILES_TO_COUNT) {
            console.log("\u26A0\uFE0F Workspace too large, counted ".concat(filesProcessed, " files (limit: ").concat(MAX_FILES_TO_COUNT, "). Line count is approximate."));
        }
        if (now - countStartTime > MAX_COUNT_TIME - 1000) {
            console.log("\u26A0\uFE0F Workspace line counting took too long. Line count is approximate.");
        }
        cachedWorkspacePath = workspacePath;
        cachedLineCount = lineCount;
        lastCountTime = now;
        console.log("Workspace line count: ".concat(lineCount, " lines from ").concat(filesProcessed, " files"));
        return lineCount;
    }
    catch (error) {
        console.error('Critical error counting workspace lines:', error);
        // Return 0 instead of crashing
        return 0;
    }
}
// IPC Handlers
electron_1.ipcMain.handle('dialog:openFile', handleOpenFile);
electron_1.ipcMain.handle('dialog:openFolder', handleOpenFolder);
electron_1.ipcMain.handle('dialog:saveFile', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var result;
    var defaultPath = _b.defaultPath, content = _b.content;
    return __generator(this, function (_c) {
        switch (_c.label) {
            case 0: return [4 /*yield*/, electron_1.dialog.showSaveDialog(mainWindow, {
                    defaultPath: defaultPath,
                    filters: [
                        { name: 'All Files', extensions: ['*'] }
                    ]
                })];
            case 1:
                result = _c.sent();
                if (!result.canceled && result.filePath) {
                    fs.writeFileSync(result.filePath, content);
                    // No workspace context for save as dialog
                    addToRecentFiles(result.filePath, null);
                    return [2 /*return*/, result.filePath];
                }
                return [2 /*return*/, null];
        }
    });
}); });
electron_1.ipcMain.handle('file:read', function (_event, filePath, workspacePath) { return __awaiter(void 0, void 0, void 0, function () {
    var content;
    return __generator(this, function (_a) {
        try {
            content = fs.readFileSync(filePath, 'utf-8');
            addToRecentFiles(filePath, workspacePath || null);
            return [2 /*return*/, { success: true, content: content }];
        }
        catch (e) {
            return [2 /*return*/, { success: false, error: e.message }];
        }
        return [2 /*return*/];
    });
}); });
electron_1.ipcMain.handle('file:write', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var filePath = _b.path, content = _b.content;
    return __generator(this, function (_c) {
        try {
            fs.writeFileSync(filePath, content);
            return [2 /*return*/, { success: true }];
        }
        catch (e) {
            return [2 /*return*/, { success: false, error: e.message }];
        }
        return [2 /*return*/];
    });
}); });
electron_1.ipcMain.handle('file:exists', function (_event, filePath) { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, fs.existsSync(filePath)];
    });
}); });
electron_1.ipcMain.handle('folder:read', function (_event, folderPath) { return __awaiter(void 0, void 0, void 0, function () {
    var tree;
    return __generator(this, function (_a) {
        tree = readDirectoryTree(folderPath);
        return [2 /*return*/, tree];
    });
}); });
electron_1.ipcMain.handle('settings:load', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, loadSettings()];
    });
}); });
electron_1.ipcMain.handle('settings:save', function (_event, newSettings) { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        settings = __assign(__assign({}, settings), newSettings);
        saveSettings(settings);
        return [2 /*return*/, settings];
    });
}); });
electron_1.ipcMain.handle('recentFiles:load', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, loadRecentFiles()];
    });
}); });
electron_1.ipcMain.handle('recentFiles:clear', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        saveRecentFiles([]);
        return [2 /*return*/, []];
    });
}); });
// System stats
electron_1.ipcMain.handle('system:getStats', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, getSystemStats()];
    });
}); });
// Workspace line count
electron_1.ipcMain.handle('workspace:getLineCount', function (_event, workspacePath) { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, getWorkspaceLineCount(workspacePath)];
    });
}); });
// Fast file search (Rust-powered)
electron_1.ipcMain.handle('file:search', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var start, results, elapsed;
    var directory = _b.directory, pattern = _b.pattern, options = _b.options;
    return __generator(this, function (_c) {
        if (native && native.fastSearch) {
            try {
                start = Date.now();
                results = native.fastSearch(directory, pattern, options);
                elapsed = Date.now() - start;
                console.log("\uD83D\uDE80 Fast search completed in ".concat(elapsed, "ms (").concat(results.length, " results)"));
                return [2 /*return*/, { success: true, results: results, time: elapsed }];
            }
            catch (e) {
                console.error('Rust search failed:', e);
                return [2 /*return*/, { success: false, error: e.message }];
            }
        }
        else {
            return [2 /*return*/, { success: false, error: 'Native module not available' }];
        }
        return [2 /*return*/];
    });
}); });
// Count files in directory (Rust-powered)
electron_1.ipcMain.handle('file:countFiles', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var count;
    var directory = _b.directory, maxDepth = _b.maxDepth;
    return __generator(this, function (_c) {
        if (native && native.countFiles) {
            try {
                count = native.countFiles(directory, maxDepth);
                return [2 /*return*/, { success: true, count: count }];
            }
            catch (e) {
                return [2 /*return*/, { success: false, error: e.message }];
            }
        }
        else {
            return [2 /*return*/, { success: false, error: 'Native module not available' }];
        }
        return [2 /*return*/];
    });
}); });
// Read image file as base64
electron_1.ipcMain.handle('file:readImage', function (_event, filePath) { return __awaiter(void 0, void 0, void 0, function () {
    var data, ext, mimeTypes, mimeType, base64, dataUrl, stats;
    return __generator(this, function (_a) {
        try {
            data = fs.readFileSync(filePath);
            ext = path.extname(filePath).toLowerCase().substring(1);
            mimeTypes = {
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
            mimeType = mimeTypes[ext] || 'application/octet-stream';
            base64 = data.toString('base64');
            dataUrl = "data:".concat(mimeType, ";base64,").concat(base64);
            stats = fs.statSync(filePath);
            return [2 /*return*/, {
                    success: true,
                    dataUrl: dataUrl,
                    size: stats.size,
                    mimeType: mimeType
                }];
        }
        catch (e) {
            return [2 /*return*/, { success: false, error: e.message }];
        }
        return [2 /*return*/];
    });
}); });
// Read binary file (for PDFs and other binary formats)
electron_1.ipcMain.handle('file:readBinary', function (_event, filePath) { return __awaiter(void 0, void 0, void 0, function () {
    var data, stats, arrayBuffer;
    return __generator(this, function (_a) {
        try {
            data = fs.readFileSync(filePath);
            stats = fs.statSync(filePath);
            arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            return [2 /*return*/, {
                    success: true,
                    data: arrayBuffer,
                    size: stats.size
                }];
        }
        catch (e) {
            return [2 /*return*/, { success: false, error: e.message }];
        }
        return [2 /*return*/];
    });
}); });
// Terminal Management
var child_process_1 = require("child_process");
var terminals = new Map();
// Try to import node-pty, fallback to child_process if unavailable
var pty = null;
try {
    pty = require('node-pty');
    // Test if it actually works
    pty.spawn('cmd.exe', ['/c', 'echo test'], { name: 'xterm-256color', cols: 80, rows: 24 });
    console.log('✅ node-pty loaded - full terminal support available');
}
catch (e) {
    console.log('⚠️  node-pty not available - using fallback mode:', e.message);
    pty = null; // Ensure it's null if load/test fails
}
electron_1.ipcMain.handle('terminal:create', function (event_1, _a) { return __awaiter(void 0, [event_1, _a], void 0, function (event, _b) {
    var terminalCwd_1, terminalShell, ptyProcess, terminalProcess, terminalData, cleanOutput_1;
    var _c, _d, _e, _f;
    var id = _b.id, cwd = _b.cwd, shell = _b.shell;
    return __generator(this, function (_g) {
        try {
            terminalCwd_1 = cwd || process.env.USERPROFILE || process.cwd();
            terminalShell = shell || 'powershell.exe';
            if (pty) {
                ptyProcess = pty.spawn(terminalShell, ['-NoLogo'], {
                    name: 'xterm-256color',
                    cols: 80,
                    rows: 24,
                    cwd: terminalCwd_1,
                    env: process.env
                });
                terminals.set(id, ptyProcess);
                ptyProcess.onData(function (data) {
                    event.sender.send('terminal:data', { id: id, data: data });
                });
                ptyProcess.onExit(function () {
                    event.sender.send('terminal:exit', { id: id });
                    terminals.delete(id);
                });
                return [2 /*return*/, { success: true, mode: 'pty' }];
            }
            else {
                terminalProcess = (0, child_process_1.spawn)(terminalShell, ['-NoLogo', '-NoExit', '-Command', '-'], {
                    cwd: terminalCwd_1,
                    env: __assign(__assign({}, process.env), { TERM: 'dumb', POWERSHELL_TELEMETRY_OPTOUT: '1' // Reduce startup output
                     }),
                    shell: false,
                    stdio: ['pipe', 'pipe', 'pipe']
                });
                terminalData = {
                    process: terminalProcess,
                    inputBuffer: '',
                    sender: event.sender
                };
                terminals.set(id, terminalData);
                (_c = terminalProcess.stdout) === null || _c === void 0 ? void 0 : _c.setEncoding('utf8');
                (_d = terminalProcess.stderr) === null || _d === void 0 ? void 0 : _d.setEncoding('utf8');
                cleanOutput_1 = function (text) {
                    // Remove VT sequences that xterm can't parse in dumb mode
                    return text
                        .replace(/\x1b\][^\x07]*\x07/g, '') // Remove OSC sequences
                        .replace(/\x1b\[\?[0-9;]*[a-zA-Z]/g, '') // Remove private mode sequences
                        .replace(/\x1b\[[0-9;]*[ABCDJK]/g, '') // Remove cursor movement
                        .replace(/\x1b\[\d*;?\d*H/g, ''); // Remove cursor positioning
                };
                (_e = terminalProcess.stdout) === null || _e === void 0 ? void 0 : _e.on('data', function (data) {
                    var cleaned = cleanOutput_1(data.toString());
                    if (cleaned.trim() || cleaned.includes('\n')) {
                        event.sender.send('terminal:data', { id: id, data: cleaned });
                    }
                });
                (_f = terminalProcess.stderr) === null || _f === void 0 ? void 0 : _f.on('data', function (data) {
                    var cleaned = cleanOutput_1(data.toString());
                    event.sender.send('terminal:data', { id: id, data: cleaned });
                });
                terminalProcess.on('exit', function (code) {
                    event.sender.send('terminal:exit', { id: id, code: code });
                    terminals.delete(id);
                });
                terminalProcess.on('error', function (err) {
                    console.error('Terminal process error:', err);
                    event.sender.send('terminal:data', { id: id, data: "\r\n\u001B[31mTerminal error: ".concat(err.message, "\u001B[0m\r\n") });
                });
                // Send initial prompt indicator
                setTimeout(function () {
                    event.sender.send('terminal:data', { id: id, data: "PS ".concat(terminalCwd_1, "> ") });
                }, 500);
                return [2 /*return*/, { success: true, mode: 'child_process' }];
            }
        }
        catch (e) {
            return [2 /*return*/, { success: false, error: e.message }];
        }
        return [2 /*return*/];
    });
}); });
electron_1.ipcMain.handle('terminal:write', function (event_1, _a) { return __awaiter(void 0, [event_1, _a], void 0, function (event, _b) {
    var terminal, termData, command;
    var id = _b.id, data = _b.data;
    return __generator(this, function (_c) {
        terminal = terminals.get(id);
        if (!terminal)
            return [2 /*return*/];
        if (terminal.write) {
            // node-pty - full interactive mode
            terminal.write(data);
        }
        else if (terminal.process) {
            termData = terminal;
            // Handle special keys
            if (data === '\x7f' || data === '\x08') {
                // Backspace - remove last char from buffer and send backspace sequence
                if (termData.inputBuffer.length > 0) {
                    termData.inputBuffer = termData.inputBuffer.slice(0, -1);
                    // Echo backspace (move left, space, move left)
                    event.sender.send('terminal:data', { id: id, data: '\x08 \x08' });
                }
            }
            else if (data === '\r' || data === '\n') {
                // Enter key - execute command
                event.sender.send('terminal:data', { id: id, data: '\r\n' }); // Echo newline
                command = termData.inputBuffer.trim();
                termData.inputBuffer = '';
                if (command && termData.process.stdin) {
                    termData.process.stdin.write(command + '\n');
                }
                else if (!command) {
                    // Empty command - just show new prompt
                    event.sender.send('terminal:data', { id: id, data: 'PS> ' });
                }
            }
            else if (data.charCodeAt(0) >= 32 && data.charCodeAt(0) < 127) {
                // Printable character - add to buffer and echo
                termData.inputBuffer += data;
                event.sender.send('terminal:data', { id: id, data: data }); // Echo the character
            }
            else if (data === '\x03') {
                // Ctrl+C - clear buffer and show new prompt
                termData.inputBuffer = '';
                event.sender.send('terminal:data', { id: id, data: '^C\r\nPS> ' });
            }
        }
        return [2 /*return*/];
    });
}); });
electron_1.ipcMain.handle('terminal:resize', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var terminal;
    var id = _b.id, cols = _b.cols, rows = _b.rows;
    return __generator(this, function (_c) {
        terminal = terminals.get(id);
        if (!terminal)
            return [2 /*return*/];
        if (terminal.resize) {
            // node-pty supports resize
            terminal.resize(cols, rows);
        }
        // child_process doesn't support resize
        return [2 /*return*/, { success: true }];
    });
}); });
electron_1.ipcMain.handle('terminal:kill', function (_event_1, _a) { return __awaiter(void 0, [_event_1, _a], void 0, function (_event, _b) {
    var terminal;
    var id = _b.id;
    return __generator(this, function (_c) {
        terminal = terminals.get(id);
        if (terminal) {
            if (terminal.kill) {
                // node-pty
                terminal.kill();
            }
            else if (terminal.process) {
                // child_process
                terminal.process.kill();
            }
            terminals.delete(id);
        }
        return [2 /*return*/, { success: true }];
    });
}); });
// Discord RPC
var discord_1 = require("./discord");
var DISCORD_CLIENT_ID = '1450916089705009233'; // TODO: Replace with your actual Client ID
var discordManager = new discord_1.DiscordManager(DISCORD_CLIENT_ID);
electron_1.ipcMain.handle('discord:connect', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        switch (_a.label) {
            case 0: return [4 /*yield*/, discordManager.connect()];
            case 1: return [2 /*return*/, _a.sent()];
        }
    });
}); });
electron_1.ipcMain.handle('discord:disconnect', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        switch (_a.label) {
            case 0: return [4 /*yield*/, discordManager.disconnect()];
            case 1: return [2 /*return*/, _a.sent()];
        }
    });
}); });
electron_1.ipcMain.handle('discord:setActivity', function (_event, details) { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        switch (_a.label) {
            case 0: return [4 /*yield*/, discordManager.setActivity(details)];
            case 1: return [2 /*return*/, _a.sent()];
        }
    });
}); });
electron_1.ipcMain.handle('discord:status', function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        return [2 /*return*/, discordManager.getStatus()];
    });
}); });
// App lifecycle
electron_1.app.whenReady().then(function () { return __awaiter(void 0, void 0, void 0, function () {
    return __generator(this, function (_a) {
        createWindow();
        return [2 /*return*/];
    });
}); });
electron_1.app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.app.on('activate', function () {
    if (electron_1.BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
