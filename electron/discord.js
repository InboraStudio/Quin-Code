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
exports.DiscordManager = void 0;
var discord_rpc_1 = require("discord-rpc");
var DiscordManager = /** @class */ (function () {
    function DiscordManager(clientId) {
        this.client = null;
        this.isConnected = false;
        this.isConnecting = false;
        this.readyHandler = null;
        this.disconnectHandler = null;
        this.maxRetries = 3;
        this.retryDelay = 2000; // 2 seconds
        this.clientId = clientId;
        this.startTimestamp = new Date();
    }
    DiscordManager.prototype.initializeClient = function () {
        var _this = this;
        if (this.client) {
            this.cleanup();
        }
        this.client = new discord_rpc_1.Client({ transport: 'ipc' });
        // Create event handlers
        this.readyHandler = function () {
            _this.isConnected = true;
            _this.isConnecting = false;
            console.log('Discord RPC Connected');
        };
        this.disconnectHandler = function () {
            console.log('Discord RPC Disconnected unexpectedly');
            _this.isConnected = false;
            _this.isConnecting = false;
            // Auto-reconnect on unexpected disconnect
            setTimeout(function () {
                if (!_this.isConnected && !_this.isConnecting) {
                    console.log('Attempting to reconnect to Discord RPC...');
                    _this.connect().catch(function (err) { return console.error('Auto-reconnect failed:', err); });
                }
            }, _this.retryDelay);
        };
        // Attach event listeners
        this.client.on('ready', this.readyHandler);
        this.client.on('disconnected', this.disconnectHandler);
    };
    DiscordManager.prototype.connect = function () {
        return __awaiter(this, void 0, void 0, function () {
            var lastError, _loop_1, this_1, attempt, state_1;
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (this.isConnected)
                            return [2 /*return*/, true];
                        if (this.isConnecting)
                            return [2 /*return*/, false];
                        this.isConnecting = true;
                        lastError = null;
                        _loop_1 = function (attempt) {
                            var error_1;
                            return __generator(this, function (_b) {
                                switch (_b.label) {
                                    case 0:
                                        _b.trys.push([0, 2, , 5]);
                                        if (!this_1.client) {
                                            this_1.initializeClient();
                                        }
                                        console.log("Discord RPC connection attempt ".concat(attempt, "/").concat(this_1.maxRetries));
                                        return [4 /*yield*/, this_1.client.login({ clientId: this_1.clientId })];
                                    case 1:
                                        _b.sent();
                                        return [2 /*return*/, { value: true }];
                                    case 2:
                                        error_1 = _b.sent();
                                        lastError = error_1;
                                        console.error("Discord RPC connection attempt ".concat(attempt, " failed:"), error_1);
                                        if (!(attempt < this_1.maxRetries)) return [3 /*break*/, 4];
                                        // Wait before retrying (exponential backoff)
                                        return [4 /*yield*/, new Promise(function (resolve) { return setTimeout(resolve, _this.retryDelay * attempt); })];
                                    case 3:
                                        // Wait before retrying (exponential backoff)
                                        _b.sent();
                                        _b.label = 4;
                                    case 4: return [3 /*break*/, 5];
                                    case 5: return [2 /*return*/];
                                }
                            });
                        };
                        this_1 = this;
                        attempt = 1;
                        _a.label = 1;
                    case 1:
                        if (!(attempt <= this.maxRetries)) return [3 /*break*/, 4];
                        return [5 /*yield**/, _loop_1(attempt)];
                    case 2:
                        state_1 = _a.sent();
                        if (typeof state_1 === "object")
                            return [2 /*return*/, state_1.value];
                        _a.label = 3;
                    case 3:
                        attempt++;
                        return [3 /*break*/, 1];
                    case 4:
                        console.error('Failed to connect to Discord RPC after all retries:', lastError);
                        this.isConnected = false;
                        this.isConnecting = false;
                        return [2 /*return*/, false];
                }
            });
        });
    };
    DiscordManager.prototype.disconnect = function () {
        return __awaiter(this, void 0, void 0, function () {
            var error_2;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!this.isConnected && !this.client)
                            return [2 /*return*/];
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 4, , 5]);
                        if (!this.client) return [3 /*break*/, 3];
                        return [4 /*yield*/, this.client.destroy()];
                    case 2:
                        _a.sent();
                        _a.label = 3;
                    case 3:
                        this.cleanup();
                        console.log('Discord RPC Disconnected');
                        return [3 /*break*/, 5];
                    case 4:
                        error_2 = _a.sent();
                        console.error('Failed to disconnect from Discord RPC:', error_2);
                        // Force cleanup even on error
                        this.cleanup();
                        return [3 /*break*/, 5];
                    case 5: return [2 /*return*/];
                }
            });
        });
    };
    DiscordManager.prototype.cleanup = function () {
        if (this.client) {
            // Remove event listeners to prevent memory leak
            if (this.readyHandler) {
                this.client.removeListener('ready', this.readyHandler);
                this.readyHandler = null;
            }
            if (this.disconnectHandler) {
                this.client.removeListener('disconnected', this.disconnectHandler);
                this.disconnectHandler = null;
            }
            this.client = null;
        }
        this.isConnected = false;
        this.isConnecting = false;
    };
    DiscordManager.prototype.setActivity = function (details) {
        return __awaiter(this, void 0, void 0, function () {
            var error_3;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!this.isConnected || !this.client) {
                            console.warn('Cannot set activity: Discord RPC not connected');
                            return [2 /*return*/];
                        }
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 3, , 4]);
                        console.log('Setting Discord Activity:', JSON.stringify(details));
                        return [4 /*yield*/, this.client.setActivity(__assign(__assign({}, details), { startTimestamp: this.startTimestamp, instance: false }))];
                    case 2:
                        _a.sent();
                        console.log('Discord Activity Set Successfully');
                        return [3 /*break*/, 4];
                    case 3:
                        error_3 = _a.sent();
                        console.error('Failed to set Discord activity:', error_3);
                        // If setting activity fails, connection might be lost
                        this.isConnected = false;
                        return [3 /*break*/, 4];
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    DiscordManager.prototype.getStatus = function () {
        return this.isConnected;
    };
    // Update start timestamp (call this when user starts a new editing session)
    DiscordManager.prototype.updateStartTimestamp = function () {
        this.startTimestamp = new Date();
    };
    return DiscordManager;
}());
exports.DiscordManager = DiscordManager;
