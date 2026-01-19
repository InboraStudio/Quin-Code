"use strict";
var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
const electron = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const child_process = require("child_process");
const discordRpc = require("discord-rpc");
function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: "Module" } });
  if (e) {
    for (const k in e) {
      if (k !== "default") {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return Object.freeze(n);
}
const path__namespace = /* @__PURE__ */ _interopNamespaceDefault(path);
const fs__namespace = /* @__PURE__ */ _interopNamespaceDefault(fs);
const os__namespace = /* @__PURE__ */ _interopNamespaceDefault(os);
const DEFAULT_FLAGS = {
  cliSupport: true,
  cliReuseWindow: true,
  cliVerboseLogging: false,
  contextMenuEnabled: true,
  fileAssociationsEnabled: true,
  protocolHandlerEnabled: true
};
const _FeatureFlagManager = class _FeatureFlagManager {
  constructor() {
    __publicField(this, "flags");
    __publicField(this, "flagsPath");
    const userDataPath = electron.app.getPath("userData");
    const quinCodeDir = path__namespace.join(userDataPath, "QuinCode");
    if (!fs__namespace.existsSync(quinCodeDir)) {
      fs__namespace.mkdirSync(quinCodeDir, { recursive: true });
    }
    this.flagsPath = path__namespace.join(quinCodeDir, "features.json");
    this.flags = this.loadFlags();
  }
  static getInstance() {
    if (!_FeatureFlagManager.instance) {
      _FeatureFlagManager.instance = new _FeatureFlagManager();
    }
    return _FeatureFlagManager.instance;
  }
  loadFlags() {
    try {
      if (fs__namespace.existsSync(this.flagsPath)) {
        const data = fs__namespace.readFileSync(this.flagsPath, "utf-8");
        const loadedFlags = JSON.parse(data);
        return { ...DEFAULT_FLAGS, ...loadedFlags };
      }
    } catch (error) {
      console.error("Error loading feature flags:", error);
    }
    this.saveFlags(DEFAULT_FLAGS);
    return { ...DEFAULT_FLAGS };
  }
  saveFlags(flags) {
    try {
      fs__namespace.writeFileSync(this.flagsPath, JSON.stringify(flags, null, 2), "utf-8");
    } catch (error) {
      console.error("Error saving feature flags:", error);
    }
  }
  getFlag(flagName) {
    return this.flags[flagName] ?? false;
  }
  setFlag(flagName, value) {
    this.flags[flagName] = value;
    this.saveFlags(this.flags);
  }
  getAllFlags() {
    return { ...this.flags };
  }
  resetToDefaults() {
    this.flags = { ...DEFAULT_FLAGS };
    this.saveFlags(this.flags);
  }
  isCliEnabled() {
    return this.getFlag("cliSupport");
  }
  shouldReuseWindow() {
    return this.getFlag("cliReuseWindow");
  }
  isVerboseLogging() {
    return this.getFlag("cliVerboseLogging");
  }
};
__publicField(_FeatureFlagManager, "instance");
let FeatureFlagManager = _FeatureFlagManager;
const featureFlags = FeatureFlagManager.getInstance();
class DiscordManager {
  // 2 seconds
  constructor(clientId) {
    __publicField(this, "client", null);
    __publicField(this, "clientId");
    __publicField(this, "isConnected", false);
    __publicField(this, "isConnecting", false);
    __publicField(this, "startTimestamp");
    __publicField(this, "readyHandler", null);
    __publicField(this, "disconnectHandler", null);
    __publicField(this, "maxRetries", 3);
    __publicField(this, "retryDelay", 2e3);
    this.clientId = clientId;
    this.startTimestamp = /* @__PURE__ */ new Date();
  }
  initializeClient() {
    if (this.client) {
      this.cleanup();
    }
    this.client = new discordRpc.Client({ transport: "ipc" });
    this.readyHandler = () => {
      this.isConnected = true;
      this.isConnecting = false;
      console.log("Discord RPC Connected");
    };
    this.disconnectHandler = () => {
      console.log("Discord RPC Disconnected unexpectedly");
      this.isConnected = false;
      this.isConnecting = false;
      setTimeout(() => {
        if (!this.isConnected && !this.isConnecting) {
          console.log("Attempting to reconnect to Discord RPC...");
          this.connect().catch((err) => console.error("Auto-reconnect failed:", err));
        }
      }, this.retryDelay);
    };
    this.client.on("ready", this.readyHandler);
    this.client.on("disconnected", this.disconnectHandler);
  }
  async connect() {
    if (this.isConnected) return true;
    if (this.isConnecting) return false;
    this.isConnecting = true;
    let lastError = null;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        if (!this.client) {
          this.initializeClient();
        }
        console.log(`Discord RPC connection attempt ${attempt}/${this.maxRetries}`);
        await this.client.login({ clientId: this.clientId });
        return true;
      } catch (error) {
        lastError = error;
        console.error(`Discord RPC connection attempt ${attempt} failed:`, error);
        if (attempt < this.maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelay * attempt));
        }
      }
    }
    console.error("Failed to connect to Discord RPC after all retries:", lastError);
    this.isConnected = false;
    this.isConnecting = false;
    return false;
  }
  async disconnect() {
    if (!this.isConnected && !this.client) return;
    try {
      if (this.client) {
        await this.client.destroy();
      }
      this.cleanup();
      console.log("Discord RPC Disconnected");
    } catch (error) {
      console.error("Failed to disconnect from Discord RPC:", error);
      this.cleanup();
    }
  }
  cleanup() {
    if (this.client) {
      if (this.readyHandler) {
        this.client.removeListener("ready", this.readyHandler);
        this.readyHandler = null;
      }
      if (this.disconnectHandler) {
        this.client.removeListener("disconnected", this.disconnectHandler);
        this.disconnectHandler = null;
      }
      this.client = null;
    }
    this.isConnected = false;
    this.isConnecting = false;
  }
  async setActivity(details) {
    if (!this.isConnected || !this.client) {
      console.warn("Cannot set activity: Discord RPC not connected");
      return;
    }
    try {
      console.log("Setting Discord Activity:", JSON.stringify(details));
      await this.client.setActivity({
        ...details,
        startTimestamp: details.startTimestamp || this.startTimestamp,
        instance: false
      });
      console.log("Discord Activity Set Successfully");
    } catch (error) {
      console.error("Failed to set Discord activity:", error);
      this.isConnected = false;
    }
  }
  getStatus() {
    return this.isConnected;
  }
  // Update start timestamp (call this when user starts a new editing session)
  updateStartTimestamp() {
    this.startTimestamp = /* @__PURE__ */ new Date();
  }
}
let native = null;
try {
  const nativeModulePath = electron.app.isPackaged ? path__namespace.join(process.resourcesPath, "native", "quincode_native.node") : path__namespace.join(__dirname, "..", "native", "target", "release", "quincode_native.node");
  native = require(nativeModulePath);
  console.log("✅ Rust native module loaded successfully");
} catch (e) {
  console.warn("⚠️  Rust native module not available, using JavaScript fallback:", e.message);
  native = null;
}
const USER_DATA_PATH = path__namespace.join(electron.app.getPath("userData"), "QuinCode");
const SETTINGS_PATH = path__namespace.join(USER_DATA_PATH, "settings.json");
const RECENT_FILES_PATH = path__namespace.join(USER_DATA_PATH, "recent-files.json");
function isValidPath(filePath) {
  if (!filePath || typeof filePath !== "string") return false;
  const normalized = path__namespace.normalize(filePath);
  if (normalized.includes("..") && !path__namespace.isAbsolute(filePath)) {
    return false;
  }
  return path__namespace.isAbsolute(normalized);
}
function validateFilePath(filePath) {
  if (!filePath) {
    return { valid: false, error: "File path is required" };
  }
  if (typeof filePath !== "string") {
    return { valid: false, error: "File path must be a string" };
  }
  if (!isValidPath(filePath)) {
    return { valid: false, error: "Invalid file path" };
  }
  return { valid: true };
}
function ensureUserDataDir() {
  if (!fs__namespace.existsSync(USER_DATA_PATH)) {
    fs__namespace.mkdirSync(USER_DATA_PATH, { recursive: true });
  }
}
const DEFAULT_SETTINGS = {
  editor: {
    fontSize: 14,
    fontFamily: "JetBrains Mono, Consolas, Courier New, monospace",
    tabSize: 2,
    wordWrap: "on",
    minimap: true,
    autoSave: true,
    autoSaveDelay: 1e3,
    lineNumbers: "on",
    renderWhitespace: "selection"
  },
  theme: {
    current: "dark"
  },
  window: {
    width: 1200,
    height: 800,
    maximized: false
  }
};
async function loadSettings() {
  ensureUserDataDir();
  try {
    if (fs__namespace.existsSync(SETTINGS_PATH)) {
      const data = await fs__namespace.promises.readFile(SETTINGS_PATH, "utf-8");
      return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
    }
  } catch (e) {
    console.error("Error loading settings:", e);
  }
  return DEFAULT_SETTINGS;
}
async function saveSettings(settings2) {
  ensureUserDataDir();
  await fs__namespace.promises.writeFile(SETTINGS_PATH, JSON.stringify(settings2, null, 2), "utf-8");
}
function loadRecentFiles() {
  ensureUserDataDir();
  try {
    if (fs__namespace.existsSync(RECENT_FILES_PATH)) {
      const data = fs__namespace.readFileSync(RECENT_FILES_PATH, "utf-8");
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (typeof parsed[0] === "string") {
          return parsed.map((filePath) => ({
            filePath,
            workspacePath: null
          }));
        }
      }
      return parsed;
    }
  } catch (e) {
    console.error("Error loading recent files:", e);
  }
  return [];
}
function saveRecentFiles(files) {
  ensureUserDataDir();
  const recentFiles = files.slice(0, 10);
  fs__namespace.writeFileSync(RECENT_FILES_PATH, JSON.stringify(recentFiles, null, 2));
}
function addToRecentFiles(filePath, workspacePath = null) {
  const recentFiles = loadRecentFiles().filter((f) => f.filePath !== filePath);
  recentFiles.unshift({ filePath, workspacePath });
  saveRecentFiles(recentFiles);
}
let mainWindow = null;
let settings = DEFAULT_SETTINGS;
function parseCommandLineArgs(argv) {
  const result = {
    newWindow: false
  };
  if (featureFlags.isVerboseLogging()) {
    console.log("Parsing CLI args:", argv);
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--new-window" || arg === "-n") {
      result.newWindow = true;
    } else if (arg.startsWith("--folder=")) {
      result.folder = arg.substring("--folder=".length).replace(/"/g, "");
    } else if (arg.startsWith("--file=")) {
      result.file = arg.substring("--file=".length).replace(/"/g, "");
    } else if (arg.startsWith("--protocol-url=")) {
      result.protocolUrl = arg.substring("--protocol-url=".length).replace(/"/g, "");
    } else if (i > 0 && !arg.startsWith("-") && fs__namespace.existsSync(arg)) {
      const stat = fs__namespace.statSync(arg);
      if (stat.isDirectory()) {
        result.folder = arg;
      } else {
        result.file = arg;
      }
    }
  }
  return result;
}
function parseProtocolUrl(url) {
  const result = {
    newWindow: false
  };
  try {
    const urlWithoutProtocol = url.replace(/^quincode:\/\//i, "");
    const parsedUrl = new URL("http://dummy/" + urlWithoutProtocol);
    const action = parsedUrl.pathname.replace("/", "");
    const params = parsedUrl.searchParams;
    const targetPath = params.get("path");
    if (!targetPath) {
      console.warn("Protocol URL missing path parameter");
      return result;
    }
    if (action === "file" || action === "open") {
      if (fs__namespace.existsSync(targetPath)) {
        const stat = fs__namespace.statSync(targetPath);
        if (stat.isDirectory()) {
          result.folder = targetPath;
        } else {
          result.file = targetPath;
        }
      } else {
        result.file = targetPath;
      }
    } else if (action === "folder") {
      result.folder = targetPath;
    }
    const line = params.get("line");
    if (line && result.file) {
      console.log(`Opening file at line ${line}`);
    }
  } catch (error) {
    console.error("Error parsing protocol URL:", error);
  }
  return result;
}
function handleCliArgs(args) {
  if (!featureFlags.isCliEnabled()) {
    console.warn("CLI support is disabled via feature flags");
    return;
  }
  if (args.protocolUrl) {
    const protocolArgs = parseProtocolUrl(args.protocolUrl);
    args = { ...args, ...protocolArgs };
  }
  const shouldCreateNewWindow = args.newWindow || !mainWindow || mainWindow.isDestroyed();
  if (!shouldCreateNewWindow && featureFlags.shouldReuseWindow()) {
    if (mainWindow) {
      mainWindow.focus();
      if (args.folder) {
        readDirectoryTreeAsync(args.folder).then((tree) => {
          mainWindow == null ? void 0 : mainWindow.webContents.send("folder:opened", { path: args.folder, tree });
          watchWorkspace(args.folder);
        }).catch((error) => {
          console.error("Error loading directory tree:", error);
        });
      } else if (args.file) {
        fs__namespace.promises.readFile(args.file, "utf-8").then((content) => {
          mainWindow == null ? void 0 : mainWindow.webContents.send("file:opened", { path: args.file, content });
          addToRecentFiles(args.file, args.folder || null);
        }).catch((error) => {
          console.error("Error reading file:", error);
        });
      }
    }
  } else {
    createWindow().then(() => {
      const sendPayload = async () => {
        if (args.folder) {
          const tree = await readDirectoryTreeAsync(args.folder);
          mainWindow == null ? void 0 : mainWindow.webContents.send("folder:opened", { path: args.folder, tree });
          watchWorkspace(args.folder);
        } else if (args.file) {
          fs__namespace.promises.readFile(args.file, "utf-8").then((content) => {
            mainWindow == null ? void 0 : mainWindow.webContents.send("file:opened", { path: args.file, content });
            addToRecentFiles(args.file, args.folder || null);
          }).catch((error) => {
            console.error("Error reading file:", error);
          });
        }
      };
      if (mainWindow && mainWindow.webContents.isLoading()) {
        mainWindow.webContents.once("did-finish-load", sendPayload);
      } else {
        sendPayload();
      }
    });
  }
}
function runBenchmarks() {
  console.log("--- STARTING SYSTEM STATS BENCHMARK ---");
  const iterations = 100;
  const startJs = process.hrtime.bigint();
  for (let i = 0; i < iterations; i++) {
    os__namespace.totalmem();
    os__namespace.freemem();
    getCpuUsage();
  }
  const endJs = process.hrtime.bigint();
  const durationJs = Number(endJs - startJs) / 1e6;
  console.log(`[Benchmark] JS System Stats (${iterations} runs): ${durationJs.toFixed(3)} ms`);
  if (native && native.getSystemStats) {
    const startRust = process.hrtime.bigint();
    for (let i = 0; i < iterations; i++) {
      native.getSystemStats();
    }
    const endRust = process.hrtime.bigint();
    const durationRust = Number(endRust - startRust) / 1e6;
    console.log(`[Benchmark] Rust System Stats (${iterations} runs): ${durationRust.toFixed(3)} ms`);
    console.log(`[Benchmark] Result: Rust is ${(durationJs / durationRust).toFixed(2)}x faster`);
  } else {
    console.log(`[Benchmark] Rust Native not loaded.`);
  }
  console.log("--- END BENCHMARK ---");
}
async function createWindow() {
  runBenchmarks();
  settings = await loadSettings();
  mainWindow = new electron.BrowserWindow({
    width: settings.window.width,
    height: settings.window.height,
    minWidth: 800,
    minHeight: 600,
    frame: true,
    backgroundColor: settings.theme.current === "dark" ? "#1e1e1e" : "#ffffff",
    webPreferences: {
      preload: path__namespace.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    },
    icon: path__namespace.join(__dirname, "../public/icon.png")
  });
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path__namespace.join(__dirname, "../dist/index.html"));
  }
  mainWindow.on("resize", () => {
    if (mainWindow && !mainWindow.isMaximized()) {
      const [width, height] = mainWindow.getSize();
      settings.window.width = width;
      settings.window.height = height;
      saveSettings(settings);
    }
  });
  mainWindow.on("maximize", () => {
    settings.window.maximized = true;
    saveSettings(settings);
  });
  mainWindow.on("unmaximize", () => {
    settings.window.maximized = false;
    saveSettings(settings);
  });
  if (settings.window.maximized) {
    mainWindow.maximize();
  }
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  createMenu();
}
function createMenu() {
  const template = [
    {
      label: "File",
      submenu: [
        { label: "New File", accelerator: "CmdOrCtrl+N", click: () => mainWindow == null ? void 0 : mainWindow.webContents.send("menu:new-file") },
        { label: "Open File...", accelerator: "CmdOrCtrl+O", click: () => handleOpenFile() },
        { label: "Open Folder...", accelerator: "CmdOrCtrl+K O", click: () => handleOpenFolder() },
        { type: "separator" },
        { label: "Save", accelerator: "CmdOrCtrl+S", click: () => mainWindow == null ? void 0 : mainWindow.webContents.send("menu:save") },
        { label: "Save As...", accelerator: "CmdOrCtrl+Shift+S", click: () => handleSaveAs() },
        { type: "separator" },
        { label: "Exit", accelerator: "Alt+F4", click: () => electron.app.quit() }
      ]
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { type: "separator" },
        { label: "Find", accelerator: "CmdOrCtrl+F", click: () => mainWindow == null ? void 0 : mainWindow.webContents.send("menu:find") },
        { label: "Replace", accelerator: "CmdOrCtrl+H", click: () => mainWindow == null ? void 0 : mainWindow.webContents.send("menu:replace") }
      ]
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" }
      ]
    },
    {
      label: "Help",
      submenu: [
        { label: "About QuinCode", click: () => showAbout() }
      ]
    }
  ];
  electron.Menu.buildFromTemplate(template);
  electron.Menu.setApplicationMenu(null);
}
function showAbout() {
  electron.dialog.showMessageBox(mainWindow, {
    type: "info",
    title: "About QuinCode",
    message: "QuinCode Editor",
    detail: `Version ${electron.app.getVersion()}

A lightweight, scalable code editor.`
  });
}
async function handleOpenFile() {
  const result = await electron.dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      { name: "All Files", extensions: ["*"] },
      { name: "JavaScript", extensions: ["js", "jsx", "ts", "tsx"] },
      { name: "Python", extensions: ["py"] },
      { name: "HTML", extensions: ["html", "htm"] },
      { name: "CSS", extensions: ["css", "scss", "sass", "less"] },
      { name: "JSON", extensions: ["json"] },
      { name: "Markdown", extensions: ["md", "markdown"] }
    ]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    const filePath = result.filePaths[0];
    try {
      const content = await fs__namespace.promises.readFile(filePath, "utf-8");
      addToRecentFiles(filePath, null);
      mainWindow == null ? void 0 : mainWindow.webContents.send("file:opened", { path: filePath, content });
    } catch (error) {
      console.error("Failed to read file:", error);
      electron.dialog.showErrorBox("Error Opening File", error.message);
    }
  }
}
async function handleOpenFolder() {
  const result = await electron.dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    const folderPath = result.filePaths[0];
    const tree = await readDirectoryTreeAsync(folderPath);
    mainWindow == null ? void 0 : mainWindow.webContents.send("folder:opened", { path: folderPath, tree });
  }
}
async function handleSaveAs() {
  mainWindow == null ? void 0 : mainWindow.webContents.send("menu:save-as");
}
async function readDirectoryTreeAsync(dirPath, depth = 0) {
  if (native && native.readDirectoryTree) {
    try {
      const maxDepth = 5;
      const result = native.readDirectoryTree(dirPath, maxDepth);
      console.log(`🚀 Loaded directory tree using Rust (${result.length} items)`);
      return result;
    } catch (e) {
      console.warn("Rust native module failed, falling back to JavaScript:", e);
    }
  }
  if (depth > 5) return [];
  try {
    const entries = await fs__namespace.promises.readdir(dirPath, { withFileTypes: true });
    const items = [];
    const sortedEntries = entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of sortedEntries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const fullPath = path__namespace.join(dirPath, entry.name);
      const item = {
        name: entry.name,
        path: fullPath,
        isDirectory: entry.isDirectory()
      };
      if (entry.isDirectory()) {
        item.children = await readDirectoryTreeAsync(fullPath, depth + 1);
        item.expanded = depth === 0;
      }
      items.push(item);
    }
    return items;
  } catch (e) {
    console.error("Error reading directory:", e);
    return [];
  }
}
let lastCpuInfo = { idle: 0, total: 0 };
function getCpuUsage() {
  const cpus = os__namespace.cpus();
  let idle = 0;
  let total = 0;
  cpus.forEach((cpu) => {
    for (const type in cpu.times) {
      total += cpu.times[type];
    }
    idle += cpu.times.idle;
  });
  const idleDelta = idle - lastCpuInfo.idle;
  const totalDelta = total - lastCpuInfo.total;
  lastCpuInfo = { idle, total };
  const cpuUsage = totalDelta > 0 ? 100 - 100 * idleDelta / totalDelta : 0;
  return Math.round(cpuUsage * 10) / 10;
}
function getSystemStats() {
  if (native && native.getSystemStats) {
    try {
      const stats = native.getSystemStats();
      const totalMem2 = Number(stats.totalMemory);
      const usedMem2 = Number(stats.usedMemory);
      const freeMem2 = Number(stats.freeMemory);
      return {
        ram: {
          total: totalMem2,
          used: usedMem2,
          free: freeMem2,
          usagePercent: Math.round(usedMem2 / totalMem2 * 100 * 10) / 10
        },
        cpu: {
          usagePercent: Math.round(stats.cpuUsage * 10) / 10
        }
      };
    } catch (e) {
      console.warn("Rust system stats failed, falling back to JS:", e);
    }
  }
  const totalMem = os__namespace.totalmem();
  const freeMem = os__namespace.freemem();
  const usedMem = totalMem - freeMem;
  const memUsagePercent = usedMem / totalMem * 100;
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
getCpuUsage();
let cachedWorkspacePath = null;
let cachedLineCount = 0;
let lastCountTime = 0;
const CACHE_DURATION = 5e3;
const MAX_FILES_TO_COUNT = 5e3;
const MAX_COUNT_TIME = 1e4;
let filesProcessed = 0;
let countStartTime = 0;
async function countLinesInFileAsync(filePath) {
  try {
    const content = await fs__namespace.promises.readFile(filePath, "utf-8");
    return content.split("\n").length;
  } catch {
    return 0;
  }
}
async function countWorkspaceLinesAsync(dirPath, depth = 0) {
  if (depth > 5) {
    console.warn(`Max depth reached at: ${dirPath}`);
    return 0;
  }
  if (filesProcessed >= MAX_FILES_TO_COUNT) {
    console.warn(`Max files limit reached (${MAX_FILES_TO_COUNT})`);
    return 0;
  }
  if (Date.now() - countStartTime > MAX_COUNT_TIME) {
    console.warn("Workspace line counting timeout exceeded");
    return 0;
  }
  let totalLines = 0;
  const codeExtensions = /* @__PURE__ */ new Set([
    "js",
    "jsx",
    "ts",
    "tsx",
    "vue",
    "py",
    "java",
    "cpp",
    "c",
    "h",
    "hpp",
    "cs",
    "go",
    "rs",
    "rb",
    "php",
    "swift",
    "kt",
    "scala",
    "r",
    "dart",
    "html",
    "css",
    "scss",
    "sass",
    "less",
    "json",
    "xml",
    "yaml",
    "yml",
    "md",
    "sql",
    "sh",
    "bash",
    "zsh",
    "ps1",
    "bat",
    "cmd"
  ]);
  try {
    const entries = await fs__namespace.promises.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (filesProcessed >= MAX_FILES_TO_COUNT || Date.now() - countStartTime > MAX_COUNT_TIME) {
        break;
      }
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist" || entry.name === "build" || entry.name === "out" || entry.name === "target" || entry.name === "__pycache__" || entry.name === "vendor" || entry.name === "bin" || entry.name === "obj") {
        continue;
      }
      const fullPath = path__namespace.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        totalLines += await countWorkspaceLinesAsync(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path__namespace.extname(entry.name).substring(1).toLowerCase();
        if (codeExtensions.has(ext)) {
          filesProcessed++;
          totalLines += await countLinesInFileAsync(fullPath);
        }
      }
    }
  } catch (e) {
    console.error("Error counting lines in directory:", dirPath, e);
  }
  return totalLines;
}
async function getWorkspaceLineCountAsync(workspacePath) {
  if (!workspacePath) return 0;
  const now = Date.now();
  if (cachedWorkspacePath === workspacePath && now - lastCountTime < CACHE_DURATION) {
    return cachedLineCount;
  }
  try {
    filesProcessed = 0;
    countStartTime = now;
    const lineCount = await countWorkspaceLinesAsync(workspacePath);
    if (filesProcessed >= MAX_FILES_TO_COUNT) {
      console.log(`⚠️ Workspace too large, counted ${filesProcessed} files (limit: ${MAX_FILES_TO_COUNT}). Line count is approximate.`);
    }
    if (now - countStartTime > MAX_COUNT_TIME - 1e3) {
      console.log(`⚠️ Workspace line counting took too long. Line count is approximate.`);
    }
    cachedWorkspacePath = workspacePath;
    cachedLineCount = lineCount;
    lastCountTime = now;
    console.log(`Workspace line count: ${lineCount} lines from ${filesProcessed} files`);
    return lineCount;
  } catch (error) {
    console.error("Critical error counting workspace lines:", error);
    return 0;
  }
}
const workspaceWatchers = /* @__PURE__ */ new Map();
const watcherDebounceTimers = /* @__PURE__ */ new Map();
const watcherRetryCount = /* @__PURE__ */ new Map();
const DEBOUNCE_DELAY = 300;
const MAX_WATCHER_RETRIES = 3;
function watchWorkspace(workspacePath) {
  try {
    unwatchWorkspace(workspacePath);
    watcherRetryCount.set(workspacePath, 0);
    console.log(`📁 Starting file watcher for: ${workspacePath}`);
    const watcher = fs__namespace.watch(workspacePath, { recursive: true }, (eventType, filename) => {
      if (!filename) return;
      const filenameLower = filename.toLowerCase();
      if (filenameLower.includes("~") || filenameLower.endsWith(".tmp") || filenameLower.endsWith(".swp") || filenameLower.startsWith(".") || filenameLower.includes("\\.git\\") || filenameLower.includes("\\node_modules\\")) {
        return;
      }
      const debounceKey = workspacePath;
      if (watcherDebounceTimers.has(debounceKey)) {
        clearTimeout(watcherDebounceTimers.get(debounceKey));
      }
      const timer = setTimeout(() => {
        watcherDebounceTimers.delete(debounceKey);
        if (cachedWorkspacePath === workspacePath) {
          lastCountTime = 0;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          console.log(`🔄 File system changed: ${eventType} - ${filename}`);
          mainWindow.webContents.send("folder:changed", {
            workspacePath,
            eventType,
            filename
          });
        }
      }, DEBOUNCE_DELAY);
      watcherDebounceTimers.set(debounceKey, timer);
    });
    watcher.on("error", (error) => {
      console.error("File watcher error:", error);
      const retries = watcherRetryCount.get(workspacePath) || 0;
      if (retries < MAX_WATCHER_RETRIES && workspaceWatchers.has(workspacePath)) {
        watcherRetryCount.set(workspacePath, retries + 1);
        console.log(`🔁 Attempting to restart file watcher (attempt ${retries + 1}/${MAX_WATCHER_RETRIES})...`);
        setTimeout(() => {
          if (workspaceWatchers.has(workspacePath)) {
            watchWorkspace(workspacePath);
          }
        }, 5e3);
      } else {
        console.error(`❌ File watcher failed after ${MAX_WATCHER_RETRIES} retries, giving up.`);
        watcherRetryCount.delete(workspacePath);
      }
    });
    workspaceWatchers.set(workspacePath, watcher);
    return true;
  } catch (error) {
    console.error("Failed to start file watcher:", error);
    return false;
  }
}
function unwatchWorkspace(workspacePath) {
  const watcher = workspaceWatchers.get(workspacePath);
  if (watcher) {
    console.log(`📁 Stopping file watcher for: ${workspacePath}`);
    watcher.close();
    workspaceWatchers.delete(workspacePath);
  }
  const timer = watcherDebounceTimers.get(workspacePath);
  if (timer) {
    clearTimeout(timer);
    watcherDebounceTimers.delete(workspacePath);
  }
}
electron.app.on("before-quit", () => {
  console.log("🧹 Cleaning up file watchers...");
  workspaceWatchers.forEach((watcher, path2) => {
    unwatchWorkspace(path2);
  });
});
electron.ipcMain.handle("dialog:openFile", handleOpenFile);
electron.ipcMain.handle("dialog:openFolder", handleOpenFolder);
electron.ipcMain.handle("dialog:saveFile", async (_event, { defaultPath, content }) => {
  const result = await electron.dialog.showSaveDialog(mainWindow, {
    defaultPath,
    filters: [
      { name: "All Files", extensions: ["*"] }
    ]
  });
  if (!result.canceled && result.filePath) {
    await fs__namespace.promises.writeFile(result.filePath, content, "utf-8");
    addToRecentFiles(result.filePath, null);
    return result.filePath;
  }
  return null;
});
electron.ipcMain.handle("file:read", async (_event, filePath, workspacePath) => {
  const validation = validateFilePath(filePath);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }
  try {
    const content = await fs__namespace.promises.readFile(filePath, "utf-8");
    addToRecentFiles(filePath, workspacePath || null);
    return { success: true, content };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:write", async (_event, { path: filePath, content }) => {
  const validation = validateFilePath(filePath);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }
  try {
    await fs__namespace.promises.writeFile(filePath, content, "utf-8");
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:exists", async (_event, filePath) => {
  try {
    await fs__namespace.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
});
electron.ipcMain.handle("folder:read", async (_event, folderPath) => {
  const validation = validateFilePath(folderPath);
  if (!validation.valid) {
    return [];
  }
  const tree = await readDirectoryTreeAsync(folderPath);
  return tree;
});
electron.ipcMain.handle("folder:watch", async (_event, folderPath) => {
  return watchWorkspace(folderPath);
});
electron.ipcMain.handle("folder:unwatch", async (_event, folderPath) => {
  unwatchWorkspace(folderPath);
  return { success: true };
});
electron.ipcMain.handle("file:rename", async (_event, { oldPath, newPath }) => {
  const oldValidation = validateFilePath(oldPath);
  const newValidation = validateFilePath(newPath);
  if (!oldValidation.valid) {
    return { success: false, error: oldValidation.error };
  }
  if (!newValidation.valid) {
    return { success: false, error: newValidation.error };
  }
  try {
    await fs__namespace.promises.rename(oldPath, newPath);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:delete", async (_event, filePath) => {
  const validation = validateFilePath(filePath);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }
  try {
    const { shell: shell2 } = require("electron");
    await shell2.trashItem(filePath);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:createFile", async (_event, { dirPath, fileName }) => {
  const validation = validateFilePath(dirPath);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }
  const sanitizedFileName = fileName.replace(/[\/\\]/g, "_");
  try {
    const finalFileName = sanitizedFileName.includes(".") ? sanitizedFileName : `${sanitizedFileName}.txt`;
    const fullPath = path__namespace.join(dirPath, finalFileName);
    await fs__namespace.promises.writeFile(fullPath, "", "utf-8");
    return { success: true, path: fullPath, fileName: finalFileName };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:createFolder", async (_event, { dirPath, folderName }) => {
  try {
    const fullPath = path__namespace.join(dirPath, folderName);
    await fs__namespace.promises.mkdir(fullPath, { recursive: true });
    return { success: true, path: fullPath };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:move", async (_event, { sourcePath, destPath }) => {
  try {
    try {
      const destStat = await fs__namespace.promises.stat(destPath);
      if (destStat.isDirectory()) {
        const fileName = path__namespace.basename(sourcePath);
        destPath = path__namespace.join(destPath, fileName);
      }
    } catch {
    }
    await fs__namespace.promises.rename(sourcePath, destPath);
    return { success: true, newPath: destPath };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:copy", async (_event, { sourcePath, destPath }) => {
  try {
    try {
      const destStat = await fs__namespace.promises.stat(destPath);
      if (destStat.isDirectory()) {
        const fileName = path__namespace.basename(sourcePath);
        destPath = path__namespace.join(destPath, fileName);
      }
    } catch {
    }
    const stats = await fs__namespace.promises.stat(sourcePath);
    if (stats.isDirectory()) {
      await copyDirectoryAsync(sourcePath, destPath);
    } else {
      await fs__namespace.promises.copyFile(sourcePath, destPath);
    }
    return { success: true, newPath: destPath };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
async function copyDirectoryAsync(source, destination) {
  await fs__namespace.promises.mkdir(destination, { recursive: true });
  const entries = await fs__namespace.promises.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path__namespace.join(source, entry.name);
    const destPath = path__namespace.join(destination, entry.name);
    if (entry.isDirectory()) {
      await copyDirectoryAsync(sourcePath, destPath);
    } else {
      await fs__namespace.promises.copyFile(sourcePath, destPath);
    }
  }
}
electron.ipcMain.handle("shell:showItemInFolder", async (_event, filePath) => {
  try {
    const { shell: shell2 } = require("electron");
    shell2.showItemInFolder(filePath);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:checkIsDirectory", async (_event, filePath) => {
  try {
    const stats = await fs__namespace.promises.stat(filePath);
    return { isDirectory: stats.isDirectory() };
  } catch (e) {
    return { isDirectory: false, error: e.message };
  }
});
electron.ipcMain.handle("folder:openInNewWindow", async (_event, folderPath) => {
  try {
    const { spawn: spawn2 } = require("child_process");
    const exePath = electron.app.getPath("exe");
    spawn2(exePath, [folderPath], {
      detached: true,
      stdio: "ignore"
    }).unref();
    return { success: true };
  } catch (e) {
    console.error("Failed to open folder in new window:", e);
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("settings:load", async () => {
  return await loadSettings();
});
electron.ipcMain.handle("settings:save", async (_event, newSettings) => {
  settings = { ...settings, ...newSettings };
  await saveSettings(settings);
  return settings;
});
electron.ipcMain.handle("recentFiles:load", async () => {
  return loadRecentFiles();
});
electron.ipcMain.handle("recentFiles:clear", async () => {
  saveRecentFiles([]);
  return [];
});
electron.ipcMain.handle("system:getStats", async () => {
  return getSystemStats();
});
electron.ipcMain.handle("workspace:getLineCount", async (_event, workspacePath) => {
  return await getWorkspaceLineCountAsync(workspacePath);
});
electron.ipcMain.handle("file:search", async (_event, { directory, pattern, options }) => {
  if (native && native.fastSearch) {
    try {
      const start = Date.now();
      const results = native.fastSearch(directory, pattern, options);
      const elapsed = Date.now() - start;
      console.log(`🚀 Fast search completed in ${elapsed}ms (${results.length} results)`);
      return { success: true, results, time: elapsed };
    } catch (e) {
      console.error("Rust search failed:", e);
      return { success: false, error: e.message };
    }
  } else {
    return { success: false, error: "Native module not available" };
  }
});
electron.ipcMain.handle("file:countFiles", async (_event, { directory, maxDepth }) => {
  if (native && native.countFiles) {
    try {
      const count = native.countFiles(directory, maxDepth);
      return { success: true, count };
    } catch (e) {
      return { success: false, error: e.message };
    }
  } else {
    return { success: false, error: "Native module not available" };
  }
});
electron.ipcMain.handle("features:getAll", async () => {
  return featureFlags.getAllFlags();
});
electron.ipcMain.handle("features:getFlag", async (_event, flagName) => {
  return featureFlags.getFlag(flagName);
});
electron.ipcMain.handle("features:setFlag", async (_event, { flagName, value }) => {
  featureFlags.setFlag(flagName, value);
  return { success: true };
});
electron.ipcMain.handle("features:resetToDefaults", async () => {
  featureFlags.resetToDefaults();
  return { success: true };
});
electron.ipcMain.handle("search:init:deprecated", async (_event, workspacePath) => {
  if (native && native.initSearchIndex) {
    try {
      const result = native.initSearchIndex(workspacePath);
      console.log("✅ Search index initialized:", result);
      return { success: true };
    } catch (e) {
      console.error("Failed to initialize search index:", e);
      return { success: false, error: e.message };
    }
  } else {
    console.warn("⚠️ Rust native module not available for search");
    return { success: true, warning: "Search will use fallback mode" };
  }
});
electron.ipcMain.handle("search:query:deprecated", async (_event, { workspace, query, options }) => {
  console.log(`[Search] Received query: "${query}" in workspace: ${workspace}`);
  console.log(`[Search] Native module available: ${!!native}`);
  console.log(`[Search] executeSearch function: ${native && native.executeSearch ? "yes" : "no"}`);
  if (native && native.executeSearch) {
    try {
      const start = Date.now();
      const results = native.executeSearch(workspace, query, options);
      const elapsed = Date.now() - start;
      console.log(`🔍 Search query "${query}" completed in ${elapsed}ms (${results.length} results)`);
      return { success: true, results, time: elapsed };
    } catch (e) {
      console.error("Search query failed:", e);
      return { success: false, error: e.message };
    }
  } else {
    console.log("[Search] Using JavaScript fallback mode");
    try {
      let searchTree = function(nodes, query2) {
        for (const node of nodes) {
          if (!node.isDirectory && node.name.toLowerCase().includes(query2.toLowerCase())) {
            results.push({
              resultType: "file",
              path: node.path,
              name: node.name,
              score: 100
            });
          }
          if (node.children) {
            searchTree(node.children, query2);
          }
        }
      };
      console.log(`[Search] Reading directory tree for: ${workspace}`);
      const tree = await readDirectoryTreeAsync(workspace);
      console.log(`[Search] Tree loaded, searching for: ${query}`);
      const results = [];
      searchTree(tree, query);
      console.log(`[Search] Fallback found ${results.length} results`);
      return { success: true, results, time: 0 };
    } catch (e) {
      console.error("[Search] Fallback failed:", e);
      return { success: false, error: e.message };
    }
  }
});
electron.ipcMain.handle("search:updateFile", async (_event, { workspace, filePath }) => {
  if (native && native.updateFileInIndex) {
    try {
      native.updateFileInIndex(workspace, filePath);
      return { success: true };
    } catch (e) {
      console.error("Failed to update file in index:", e);
      return { success: false, error: e.message };
    }
  } else {
    return { success: true };
  }
});
electron.ipcMain.handle("file:readImage", async (_event, filePath) => {
  try {
    const data = fs__namespace.readFileSync(filePath);
    const ext = path__namespace.extname(filePath).toLowerCase().substring(1);
    const mimeTypes = {
      "png": "image/png",
      "jpg": "image/jpeg",
      "jpeg": "image/jpeg",
      "gif": "image/gif",
      "webp": "image/webp",
      "svg": "image/svg+xml",
      "ico": "image/x-icon",
      "bmp": "image/bmp",
      "tiff": "image/tiff",
      "tif": "image/tiff"
    };
    const mimeType = mimeTypes[ext] || "application/octet-stream";
    const base64 = data.toString("base64");
    const dataUrl = `data:${mimeType};base64,${base64}`;
    const stats = fs__namespace.statSync(filePath);
    return {
      success: true,
      dataUrl,
      size: stats.size,
      mimeType
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:writeImage", async (_event, { path: filePath, dataUrl }) => {
  try {
    const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");
    fs__namespace.writeFileSync(filePath, buffer);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:readBinary", async (_event, filePath) => {
  try {
    const data = fs__namespace.readFileSync(filePath);
    const stats = fs__namespace.statSync(filePath);
    const arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    return {
      success: true,
      data: arrayBuffer,
      size: stats.size
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("file:writeBinary", async (_event, { path: filePath, data }) => {
  try {
    const buffer = Buffer.from(data);
    fs__namespace.writeFileSync(filePath, buffer);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
const terminals = /* @__PURE__ */ new Map();
let pty = null;
try {
  pty = require("node-pty");
  pty.spawn("cmd.exe", ["/c", "echo test"], { name: "xterm-256color", cols: 80, rows: 24 });
  console.log("✅ node-pty loaded - full terminal support available");
} catch (e) {
  console.log("⚠️  node-pty not available - using fallback mode:", e.message);
  pty = null;
}
electron.ipcMain.handle("terminal:create", async (event, { id, cwd, shell: shell2 }) => {
  var _a, _b, _c, _d, _e, _f, _g;
  try {
    const terminalCwd = cwd || process.env.USERPROFILE || process.cwd();
    const terminalShell = shell2 || "powershell.exe";
    if (pty) {
      const ptyProcess = pty.spawn(terminalShell, ["-NoLogo"], {
        name: "xterm-256color",
        cols: 80,
        rows: 24,
        cwd: terminalCwd,
        env: process.env
      });
      terminals.set(id, ptyProcess);
      ptyProcess.onData((data) => {
        event.sender.send("terminal:data", { id, data });
      });
      ptyProcess.onExit(() => {
        event.sender.send("terminal:exit", { id });
        terminals.delete(id);
      });
      return { success: true, mode: "pty" };
    } else {
      const terminalProcess = child_process.spawn(terminalShell, ["-NoLogo", "-NoExit", "-Command", "-"], {
        cwd: terminalCwd,
        env: {
          ...process.env,
          TERM: "dumb",
          // Simpler terminal mode
          POWERSHELL_TELEMETRY_OPTOUT: "1"
          // Reduce startup output
        },
        shell: false,
        stdio: ["pipe", "pipe", "pipe"]
      });
      const terminalData = {
        process: terminalProcess,
        inputBuffer: "",
        sender: event.sender
      };
      terminals.set(id, terminalData);
      (_a = terminalProcess.stdout) == null ? void 0 : _a.setEncoding("utf8");
      (_b = terminalProcess.stderr) == null ? void 0 : _b.setEncoding("utf8");
      const cleanOutput = (text) => {
        return text.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[\?[0-9;]*[a-zA-Z]/g, "").replace(/\x1b\[[0-9;]*[ABCDJK]/g, "").replace(/\x1b\[\d*;?\d*H/g, "");
      };
      const handleStreamError = (err) => {
        console.warn("Terminal stream error (handled):", err.message);
      };
      (_c = terminalProcess.stdin) == null ? void 0 : _c.on("error", handleStreamError);
      (_d = terminalProcess.stdout) == null ? void 0 : _d.on("error", handleStreamError);
      (_e = terminalProcess.stderr) == null ? void 0 : _e.on("error", handleStreamError);
      (_f = terminalProcess.stdout) == null ? void 0 : _f.on("data", (data) => {
        try {
          const cleaned = cleanOutput(data.toString());
          if (cleaned.trim() || cleaned.includes("\n")) {
            event.sender.send("terminal:data", { id, data: cleaned });
          }
        } catch (e) {
          console.error("Error processing terminal output:", e);
        }
      });
      (_g = terminalProcess.stderr) == null ? void 0 : _g.on("data", (data) => {
        try {
          const cleaned = cleanOutput(data.toString());
          event.sender.send("terminal:data", { id, data: cleaned });
        } catch (e) {
        }
      });
      terminalProcess.on("exit", (code) => {
        event.sender.send("terminal:exit", { id, code });
        terminals.delete(id);
      });
      terminalProcess.on("error", (err) => {
        console.error("Terminal process error:", err);
        if (!event.sender.isDestroyed()) {
          event.sender.send("terminal:data", { id, data: `\r
\x1B[31mTerminal error: ${err.message}\x1B[0m\r
` });
        }
      });
      setTimeout(() => {
        if (!event.sender.isDestroyed()) {
          event.sender.send("terminal:data", { id, data: `PS ${terminalCwd}> ` });
        }
      }, 500);
      return { success: true, mode: "child_process" };
    }
  } catch (e) {
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("terminal:write", async (event, { id, data }) => {
  const terminal = terminals.get(id);
  if (!terminal) return;
  if (terminal.write) {
    terminal.write(data);
  } else if (terminal.process) {
    const termData = terminal;
    if (data === "" || data === "\b") {
      if (termData.inputBuffer.length > 0) {
        termData.inputBuffer = termData.inputBuffer.slice(0, -1);
        event.sender.send("terminal:data", { id, data: "\b \b" });
      }
    } else if (data === "\r" || data === "\n") {
      event.sender.send("terminal:data", { id, data: "\r\n" });
      const command = termData.inputBuffer.trim();
      termData.inputBuffer = "";
      if (command && termData.process.stdin) {
        try {
          if (termData.process.stdin.writable && !termData.process.stdin.destroyed) {
            termData.process.stdin.write(command + "\n", (err) => {
              if (err) console.error("Write error:", err);
            });
          } else {
            event.sender.send("terminal:data", { id, data: "\r\n\x1B[31mTerminal process has ended\x1B[0m\r\n" });
          }
        } catch (e) {
          console.error("Terminal stdin write error:", e.message);
          event.sender.send("terminal:data", { id, data: "\r\n\x1B[31mTerminal error: " + e.message + "\x1B[0m\r\n" });
        }
      } else if (!command) {
        event.sender.send("terminal:data", { id, data: "PS> " });
      }
    } else if (data.charCodeAt(0) >= 32 && data.charCodeAt(0) < 127) {
      termData.inputBuffer += data;
      event.sender.send("terminal:data", { id, data });
    } else if (data === "") {
      termData.inputBuffer = "";
      event.sender.send("terminal:data", { id, data: "^C\r\nPS> " });
    }
  }
});
electron.ipcMain.handle("terminal:resize", async (_event, { id, cols, rows }) => {
  const terminal = terminals.get(id);
  if (!terminal) return;
  if (terminal.resize) {
    terminal.resize(cols, rows);
  }
  return { success: true };
});
electron.ipcMain.handle("terminal:kill", async (_event, { id }) => {
  var _a, _b, _c, _d, _e, _f;
  const terminal = terminals.get(id);
  if (terminal) {
    if (terminal.kill) {
      terminal.kill();
    } else if (terminal.process) {
      try {
        (_a = terminal.process.stdout) == null ? void 0 : _a.removeAllListeners();
        (_b = terminal.process.stderr) == null ? void 0 : _b.removeAllListeners();
        (_c = terminal.process.stdin) == null ? void 0 : _c.removeAllListeners();
        (_d = terminal.process.stdin) == null ? void 0 : _d.destroy();
        (_e = terminal.process.stdout) == null ? void 0 : _e.destroy();
        (_f = terminal.process.stderr) == null ? void 0 : _f.destroy();
        terminal.process.kill();
      } catch (e) {
        console.error("Error killing terminal process:", e);
      }
    }
    terminals.delete(id);
  }
  return { success: true };
});
process.on("uncaughtException", (error) => {
  if (error.message.includes("EPIPE") || error.message.includes("read EPIPE")) {
    console.warn("Supressed EPIPE error:", error.message);
    return;
  }
  console.error("Uncaught Exception:", error);
});
const DISCORD_CLIENT_ID = "1450916089705009233";
const discordManager = new DiscordManager(DISCORD_CLIENT_ID);
electron.ipcMain.handle("discord:connect", async () => {
  return await discordManager.connect();
});
electron.ipcMain.handle("discord:disconnect", async () => {
  return await discordManager.disconnect();
});
electron.ipcMain.handle("discord:setActivity", async (_event, details) => {
  return await discordManager.setActivity(details);
});
electron.ipcMain.handle("discord:status", async () => {
  return discordManager.getStatus();
});
electron.ipcMain.handle("shell:openExternal", async (_event, url) => {
  try {
    await electron.shell.openExternal(url);
  } catch (e) {
    console.error("Error opening external URL:", e);
  }
});
electron.ipcMain.handle("search:init", async (_event, workspacePath) => {
  try {
    if (native && native.initSearchIndex) {
      console.log("Indexing workspace:", workspacePath);
      const result = native.initSearchIndex(workspacePath);
      return { success: true, message: result };
    }
    return { success: false, error: "Native search module not loaded" };
  } catch (e) {
    console.error("Search init error:", e);
    return { success: false, error: e.message };
  }
});
electron.ipcMain.handle("search:query", async (_event, { workspace, query, options }) => {
  try {
    if (native && native.executeSearch) {
      const results = native.executeSearch(workspace, query, options);
      const mappedResults = results.map((r) => ({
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
    return { success: false, error: "Native search module not loaded" };
  } catch (e) {
    console.error("Search query error:", e);
    return { success: false, error: e.message };
  }
});
const gotTheLock = electron.app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.log("Another instance of QuinCode is already running. Exiting...");
  electron.app.quit();
} else {
  electron.app.on("second-instance", (_event, commandLine, _workingDirectory) => {
    if (featureFlags.isVerboseLogging()) {
      console.log("Second instance detected with args:", commandLine);
    }
    const args = parseCommandLineArgs(commandLine);
    handleCliArgs(args);
  });
}
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    electron.app.setAsDefaultProtocolClient("quincode", process.execPath, [path__namespace.resolve(process.argv[1])]);
  }
} else {
  electron.app.setAsDefaultProtocolClient("quincode");
}
electron.app.on("open-url", (event, url) => {
  event.preventDefault();
  if (featureFlags.isVerboseLogging()) {
    console.log("Protocol URL received:", url);
  }
  const args = {
    newWindow: false,
    protocolUrl: url
  };
  handleCliArgs(args);
});
electron.app.whenReady().then(async () => {
  const cliArgs = parseCommandLineArgs(process.argv);
  if (cliArgs.folder || cliArgs.file || cliArgs.protocolUrl) {
    if (featureFlags.isVerboseLogging()) {
      console.log("Launched with CLI args:", cliArgs);
    }
    handleCliArgs(cliArgs);
  } else {
    await createWindow();
  }
});
electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    electron.app.quit();
  }
});
electron.app.on("activate", () => {
  if (electron.BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
