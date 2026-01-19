"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("electronAPI", {
  // File operations
  openFile: () => electron.ipcRenderer.invoke("dialog:openFile"),
  openFolder: () => electron.ipcRenderer.invoke("dialog:openFolder"),
  saveFile: (defaultPath, content) => electron.ipcRenderer.invoke("dialog:saveFile", { defaultPath, content }),
  readFile: (path) => electron.ipcRenderer.invoke("file:read", path),
  readImage: (path) => electron.ipcRenderer.invoke("file:readImage", path),
  writeImage: (path, dataUrl) => electron.ipcRenderer.invoke("file:writeImage", { path, dataUrl }),
  readBinary: (path) => electron.ipcRenderer.invoke("file:readBinary", path),
  writeBinary: (path, data) => electron.ipcRenderer.invoke("file:writeBinary", { path, data }),
  writeFile: (path, content) => electron.ipcRenderer.invoke("file:write", { path, content }),
  fileExists: (path) => electron.ipcRenderer.invoke("file:exists", path),
  readFolder: (path) => electron.ipcRenderer.invoke("folder:read", path),
  watchFolder: (path) => electron.ipcRenderer.invoke("folder:watch", path),
  unwatchFolder: (path) => electron.ipcRenderer.invoke("folder:unwatch", path),
  onFolderChanged: (callback) => electron.ipcRenderer.on("folder:changed", callback),
  // File operations
  renameFile: (oldPath, newPath) => electron.ipcRenderer.invoke("file:rename", { oldPath, newPath }),
  deleteFile: (path) => electron.ipcRenderer.invoke("file:delete", path),
  createFile: (dirPath, fileName) => electron.ipcRenderer.invoke("file:createFile", { dirPath, fileName }),
  createFolder: (dirPath, folderName) => electron.ipcRenderer.invoke("file:createFolder", { dirPath, folderName }),
  moveFile: (sourcePath, destPath) => electron.ipcRenderer.invoke("file:move", { sourcePath, destPath }),
  copyFile: (sourcePath, destPath) => electron.ipcRenderer.invoke("file:copy", { sourcePath, destPath }),
  showItemInFolder: (path) => electron.ipcRenderer.invoke("shell:showItemInFolder", path),
  checkIsDirectory: (path) => electron.ipcRenderer.invoke("file:checkIsDirectory", path),
  openFolderInNewWindow: (folderPath) => electron.ipcRenderer.invoke("folder:openInNewWindow", folderPath),
  // Settings
  loadSettings: () => electron.ipcRenderer.invoke("settings:load"),
  saveSettings: (settings) => electron.ipcRenderer.invoke("settings:save", settings),
  // Recent files
  loadRecentFiles: () => electron.ipcRenderer.invoke("recentFiles:load"),
  clearRecentFiles: () => electron.ipcRenderer.invoke("recentFiles:clear"),
  // Fast search (Rust-powered)
  searchFiles: (directory, pattern, options) => electron.ipcRenderer.invoke("file:search", { directory, pattern, options }),
  countFiles: (directory, maxDepth) => electron.ipcRenderer.invoke("file:countFiles", { directory, maxDepth }),
  // Global Search APIs
  search: {
    init: (workspacePath) => electron.ipcRenderer.invoke("search:init", workspacePath),
    query: (workspace, query, options) => electron.ipcRenderer.invoke("search:query", { workspace, query, options }),
    updateFile: (workspace, filePath) => electron.ipcRenderer.invoke("search:updateFile", { workspace, filePath })
  },
  // System monitoring
  getSystemStats: () => electron.ipcRenderer.invoke("system:getStats"),
  getWorkspaceLineCount: (workspacePath) => electron.ipcRenderer.invoke("workspace:getLineCount", workspacePath),
  // Menu events
  onNewFile: (callback) => electron.ipcRenderer.on("menu:new-file", callback),
  onSave: (callback) => electron.ipcRenderer.on("menu:save", callback),
  onSaveAs: (callback) => electron.ipcRenderer.on("menu:save-as", callback),
  onFind: (callback) => electron.ipcRenderer.on("menu:find", callback),
  onReplace: (callback) => electron.ipcRenderer.on("menu:replace", callback),
  onFileOpened: (callback) => electron.ipcRenderer.on("file:opened", callback),
  onFolderOpened: (callback) => electron.ipcRenderer.on("folder:opened", callback),
  // Remove listeners
  removeAllListeners: (channel) => electron.ipcRenderer.removeAllListeners(channel),
  // Open external URLs
  openExternal: (url) => electron.ipcRenderer.invoke("shell:openExternal", url),
  // Discord RPC
  discord: {
    connect: () => electron.ipcRenderer.invoke("discord:connect"),
    disconnect: () => electron.ipcRenderer.invoke("discord:disconnect"),
    setActivity: (details) => electron.ipcRenderer.invoke("discord:setActivity", details),
    getStatus: () => electron.ipcRenderer.invoke("discord:status")
  },
  // Terminal
  terminal: {
    create: (options) => electron.ipcRenderer.invoke("terminal:create", options),
    write: (id, data) => electron.ipcRenderer.invoke("terminal:write", { id, data }),
    resize: (id, cols, rows) => electron.ipcRenderer.invoke("terminal:resize", { id, cols, rows }),
    kill: (id) => electron.ipcRenderer.invoke("terminal:kill", { id }),
    onData: (callback) => electron.ipcRenderer.on("terminal:data", callback),
    onExit: (callback) => electron.ipcRenderer.on("terminal:exit", callback)
  }
});
