"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
var electron_1 = require("electron");
// Expose protected methods to the renderer process
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    // File operations
    openFile: function () { return electron_1.ipcRenderer.invoke('dialog:openFile'); },
    openFolder: function () { return electron_1.ipcRenderer.invoke('dialog:openFolder'); },
    saveFile: function (defaultPath, content) {
        return electron_1.ipcRenderer.invoke('dialog:saveFile', { defaultPath: defaultPath, content: content });
    },
    readFile: function (path) { return electron_1.ipcRenderer.invoke('file:read', path); },
    readImage: function (path) { return electron_1.ipcRenderer.invoke('file:readImage', path); },
    readBinary: function (path) { return electron_1.ipcRenderer.invoke('file:readBinary', path); },
    writeFile: function (path, content) {
        return electron_1.ipcRenderer.invoke('file:write', { path: path, content: content });
    },
    fileExists: function (path) { return electron_1.ipcRenderer.invoke('file:exists', path); },
    readFolder: function (path) { return electron_1.ipcRenderer.invoke('folder:read', path); },
    // Settings
    loadSettings: function () { return electron_1.ipcRenderer.invoke('settings:load'); },
    saveSettings: function (settings) { return electron_1.ipcRenderer.invoke('settings:save', settings); },
    // Recent files
    loadRecentFiles: function () { return electron_1.ipcRenderer.invoke('recentFiles:load'); },
    clearRecentFiles: function () { return electron_1.ipcRenderer.invoke('recentFiles:clear'); },
    // Fast search (Rust-powered)
    searchFiles: function (directory, pattern, options) {
        return electron_1.ipcRenderer.invoke('file:search', { directory: directory, pattern: pattern, options: options });
    },
    countFiles: function (directory, maxDepth) {
        return electron_1.ipcRenderer.invoke('file:countFiles', { directory: directory, maxDepth: maxDepth });
    },
    // System monitoring
    getSystemStats: function () { return electron_1.ipcRenderer.invoke('system:getStats'); },
    getWorkspaceLineCount: function (workspacePath) { return electron_1.ipcRenderer.invoke('workspace:getLineCount', workspacePath); },
    // Menu events
    onNewFile: function (callback) {
        return electron_1.ipcRenderer.on('menu:new-file', callback);
    },
    onSave: function (callback) {
        return electron_1.ipcRenderer.on('menu:save', callback);
    },
    onSaveAs: function (callback) {
        return electron_1.ipcRenderer.on('menu:save-as', callback);
    },
    onFind: function (callback) {
        return electron_1.ipcRenderer.on('menu:find', callback);
    },
    onReplace: function (callback) {
        return electron_1.ipcRenderer.on('menu:replace', callback);
    },
    onFileOpened: function (callback) {
        return electron_1.ipcRenderer.on('file:opened', callback);
    },
    onFolderOpened: function (callback) {
        return electron_1.ipcRenderer.on('folder:opened', callback);
    },
    // Remove listeners
    removeAllListeners: function (channel) {
        return electron_1.ipcRenderer.removeAllListeners(channel);
    },
    // Discord RPC
    discord: {
        connect: function () { return electron_1.ipcRenderer.invoke('discord:connect'); },
        disconnect: function () { return electron_1.ipcRenderer.invoke('discord:disconnect'); },
        setActivity: function (details) { return electron_1.ipcRenderer.invoke('discord:setActivity', details); },
        getStatus: function () { return electron_1.ipcRenderer.invoke('discord:status'); }
    },
    // Terminal
    terminal: {
        create: function (options) {
            return electron_1.ipcRenderer.invoke('terminal:create', options);
        },
        write: function (id, data) {
            return electron_1.ipcRenderer.invoke('terminal:write', { id: id, data: data });
        },
        resize: function (id, cols, rows) {
            return electron_1.ipcRenderer.invoke('terminal:resize', { id: id, cols: cols, rows: rows });
        },
        kill: function (id) {
            return electron_1.ipcRenderer.invoke('terminal:kill', { id: id });
        },
        onData: function (callback) {
            return electron_1.ipcRenderer.on('terminal:data', callback);
        },
        onExit: function (callback) {
            return electron_1.ipcRenderer.on('terminal:exit', callback);
        }
    }
});
