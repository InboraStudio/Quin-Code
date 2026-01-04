// Logger - Centralized logging with levels and structured output
// Replaces scattered console.log/error calls throughout codebase

export enum LogLevel {
    DEBUG = 0,
    INFO = 1,
    WARN = 2,
    ERROR = 3,
    NONE = 4
}

interface LogEntry {
    timestamp: string;
    level: string;
    module: string;
    message: string;
    data?: any;
}

class Logger {
    private level: LogLevel = LogLevel.INFO;
    private logs: LogEntry[] = [];
    private maxLogs: number = 1000;

    /**
     * Set minimum log level
     */
    setLevel(level: LogLevel): void {
        this.level = level;
    }

    /**
     * Get current log level
     */
    getLevel(): LogLevel {
        return this.level;
    }

    /**
     * Debug level log
     */
    debug(module: string, message: string, data?: any): void {
        this.log(LogLevel.DEBUG, module, message, data);
    }

    /**
     * Info level log
     */
    info(module: string, message: string, data?: any): void {
        this.log(LogLevel.INFO, module, message, data);
    }

    /**
     * Warning level log
     */
    warn(module: string, message: string, data?: any): void {
        this.log(LogLevel.WARN, module, message, data);
    }

    /**
     * Error level log
     */
    error(module: string, message: string, data?: any): void {
        this.log(LogLevel.ERROR, module, message, data);
    }

    /**
     * Core logging method
     */
    private log(level: LogLevel, module: string, message: string, data?: any): void {
        if (level < this.level) return;

        const entry: LogEntry = {
            timestamp: new Date().toISOString(),
            level: LogLevel[level],
            module,
            message,
            data
        };

        this.logs.push(entry);
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }

        // Console output with color coding
        const prefix = `[${entry.timestamp.slice(11, 19)}] [${module}]`;

        switch (level) {
            case LogLevel.DEBUG:
                console.debug(`🔍 ${prefix}`, message, data || '');
                break;
            case LogLevel.INFO:
                console.info(`ℹ️ ${prefix}`, message, data || '');
                break;
            case LogLevel.WARN:
                console.warn(`⚠️ ${prefix}`, message, data || '');
                break;
            case LogLevel.ERROR:
                console.error(`❌ ${prefix}`, message, data || '');
                break;
        }
    }

    /**
     * Get recent logs
     */
    getLogs(count?: number): LogEntry[] {
        return count ? this.logs.slice(-count) : [...this.logs];
    }

    /**
     * Clear log history
     */
    clearLogs(): void {
        this.logs = [];
    }
}

// Export singleton instance
export const logger = new Logger();
