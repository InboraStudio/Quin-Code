import { app, BrowserWindow, ipcMain, dialog, Menu } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

// User data paths
const USER_DATA_PATH = path.join(app.getPath('userData'), 'QuinCode');
const SETTINGS_PATH = path.join(USER_DATA_PATH, 'settings.json');
const RECENT_FILES_PATH = path.join(USER_DATA_PATH, 'recent-files.json');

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
function loadSettings(): typeof DEFAULT_SETTINGS {
    ensureUserDataDir();
    try {
        if (fs.existsSync(SETTINGS_PATH)) {
            const data = fs.readFileSync(SETTINGS_PATH, 'utf-8');
            return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
        }
    } catch (e) {
        console.error('Error loading settings:', e);
    }
    return DEFAULT_SETTINGS;
}

// Save settings
function saveSettings(settings: typeof DEFAULT_SETTINGS) {
    ensureUserDataDir();
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
}

// Load recent files
function loadRecentFiles(): string[] {
    ensureUserDataDir();
    try {
        if (fs.existsSync(RECENT_FILES_PATH)) {
            const data = fs.readFileSync(RECENT_FILES_PATH, 'utf-8');
            return JSON.parse(data);
        }
    } catch (e) {
        console.error('Error loading recent files:', e);
    }
    return [];
}

// Save recent files
function saveRecentFiles(files: string[]) {
    ensureUserDataDir();
    // Keep only last 10 files
    const recentFiles = files.slice(0, 10);
    fs.writeFileSync(RECENT_FILES_PATH, JSON.stringify(recentFiles, null, 2));
}

// Add to recent files
function addToRecentFiles(filePath: string) {
    const recentFiles = loadRecentFiles().filter(f => f !== filePath);
    recentFiles.unshift(filePath);
    saveRecentFiles(recentFiles);
}

let mainWindow: BrowserWindow | null = null;
let settings = loadSettings();

function createWindow() {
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
            saveSettings(settings);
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
        detail: 'Version 1.0.0\n\nA lightweight, scalable code editor.'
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
        const content = fs.readFileSync(filePath, 'utf-8');
        addToRecentFiles(filePath);
        mainWindow?.webContents.send('file:opened', { path: filePath, content });
    }
}

async function handleOpenFolder() {
    const result = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openDirectory']
    });

    if (!result.canceled && result.filePaths.length > 0) {
        const folderPath = result.filePaths[0];
        const tree = readDirectoryTree(folderPath);
        mainWindow?.webContents.send('folder:opened', { path: folderPath, tree });
    }
}

async function handleSaveAs() {
    mainWindow?.webContents.send('menu:save-as');
}

// Read directory tree
function readDirectoryTree(dirPath: string, depth = 0): any[] {
    if (depth > 5) return []; // Limit depth to avoid huge trees

    try {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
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
                item.children = readDirectoryTree(fullPath, depth + 1);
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

// IPC Handlers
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
        fs.writeFileSync(result.filePath, content);
        addToRecentFiles(result.filePath);
        return result.filePath;
    }
    return null;
});

ipcMain.handle('file:read', async (_event, filePath: string) => {
    try {
        const content = fs.readFileSync(filePath, 'utf-8');
        addToRecentFiles(filePath);
        return { success: true, content };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:write', async (_event, { path: filePath, content }) => {
    try {
        fs.writeFileSync(filePath, content);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('file:exists', async (_event, filePath: string) => {
    return fs.existsSync(filePath);
});

ipcMain.handle('folder:read', async (_event, folderPath: string) => {
    const tree = readDirectoryTree(folderPath);
    return tree;
});

ipcMain.handle('settings:load', async () => {
    return loadSettings();
});

ipcMain.handle('settings:save', async (_event, newSettings) => {
    settings = { ...settings, ...newSettings };
    saveSettings(settings);
    return settings;
});

ipcMain.handle('recentFiles:load', async () => {
    return loadRecentFiles();
});

ipcMain.handle('recentFiles:clear', async () => {
    saveRecentFiles([]);
    return [];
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

// Discord RPC
import { DiscordManager } from './discord';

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

// App lifecycle
app.whenReady().then(async () => {
    createWindow();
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

