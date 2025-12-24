// Global Error Handler for QuinCode IDE
// Centralizes error handling, logging, and user notifications

export enum ErrorSeverity {
    LOW = 'low',
    MEDIUM = 'medium',
    HIGH = 'high',
    CRITICAL = 'critical'
}

export enum ErrorCategory {
    FILE_OPERATION = 'file_operation',
    DISCORD_RPC = 'discord_rpc',
    TERMINAL = 'terminal',
    SETTINGS = 'settings',
    MONACO = 'monaco',
    SYSTEM = 'system',
    UNKNOWN = 'unknown'
}

interface ErrorInfo {
    message: string;
    category: ErrorCategory;
    severity: ErrorSeverity;
    error?: Error;
    context?: any;
    timestamp: Date;
}

export class ErrorHandler {
    private static instance: ErrorHandler;
    private errorLog: ErrorInfo[] = [];
    private maxLogSize = 1000;
    private notificationContainer: HTMLElement | null = null;

    private constructor() {
        this.setupGlobalHandlers();
        this.createNotificationContainer();
    }

    static getInstance(): ErrorHandler {
        if (!ErrorHandler.instance) {
            ErrorHandler.instance = new ErrorHandler();
        }
        return ErrorHandler.instance;
    }

    private setupGlobalHandlers(): void {
        // Handle unhandled promise rejections
        window.addEventListener('unhandledrejection', (event) => {
            console.error('Unhandled promise rejection:', event.reason);
            this.handle({
                message: `Unhandled promise rejection: ${event.reason?.message || event.reason}`,
                category: ErrorCategory.UNKNOWN,
                severity: ErrorSeverity.HIGH,
                error: event.reason instanceof Error ? event.reason : new Error(String(event.reason)),
                timestamp: new Date()
            });
            event.preventDefault();
        });

        // Handle uncaught errors
        window.addEventListener('error', (event) => {
            console.error('Uncaught error:', event.error);
            this.handle({
                message: event.message,
                category: ErrorCategory.UNKNOWN,
                severity: ErrorSeverity.HIGH,
                error: event.error,
                context: { filename: event.filename, lineno: event.lineno, colno: event.colno },
                timestamp: new Date()
            });
            event.preventDefault();
        });
    }

    private createNotificationContainer(): void {
        this.notificationContainer = document.createElement('div');
        this.notificationContainer.id = 'error-notifications';
        this.notificationContainer.className = 'error-notifications';
        document.body.appendChild(this.notificationContainer);
    }

    handle(errorInfo: ErrorInfo): void {
        // Add to log
        this.errorLog.push(errorInfo);
        if (this.errorLog.length > this.maxLogSize) {
            this.errorLog.shift();
        }

        // Log to console
        const logMethod = this.getConsoleLogMethod(errorInfo.severity);
        logMethod(
            `[${errorInfo.category}] ${errorInfo.message}`,
            errorInfo.error,
            errorInfo.context
        );

        // Show user notification for medium and above severity
        if (errorInfo.severity === ErrorSeverity.MEDIUM ||
            errorInfo.severity === ErrorSeverity.HIGH ||
            errorInfo.severity === ErrorSeverity.CRITICAL) {
            this.showNotification(errorInfo);
        }

        // For critical errors, could implement additional actions
        if (errorInfo.severity === ErrorSeverity.CRITICAL) {
            // Could save state, notify backend, etc.
            this.saveCriticalErrorReport(errorInfo);
        }
    }

    private getConsoleLogMethod(severity: ErrorSeverity): (...args: any[]) => void {
        switch (severity) {
            case ErrorSeverity.LOW:
                return console.info.bind(console);
            case ErrorSeverity.MEDIUM:
                return console.warn.bind(console);
            case ErrorSeverity.HIGH:
            case ErrorSeverity.CRITICAL:
                return console.error.bind(console);
            default:
                return console.log.bind(console);
        }
    }

    private showNotification(errorInfo: ErrorInfo): void {
        if (!this.notificationContainer) return;

        const notification = document.createElement('div');
        notification.className = `error-notification error-${errorInfo.severity}`;

        const icon = this.getSeverityIcon(errorInfo.severity);
        const title = this.getSeverityTitle(errorInfo.severity);

        notification.innerHTML = `
            <div class="error-notification-content">
                <div class="error-notification-header">
                    <span class="error-icon">${icon}</span>
                    <span class="error-title">${title}</span>
                    <button class="error-close" aria-label="Close notification">×</button>
                </div>
                <div class="error-notification-body">
                    <p class="error-message">${this.sanitizeMessage(errorInfo.message)}</p>
                    ${errorInfo.category !== ErrorCategory.UNKNOWN ? `<p class="error-category">Category: ${errorInfo.category}</p>` : ''}
                </div>
            </div>
        `;

        // Add close button handler
        const closeBtn = notification.querySelector('.error-close');
        closeBtn?.addEventListener('click', () => {
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 300);
        });

        this.notificationContainer.appendChild(notification);

        // Auto-dismiss after delay based on severity
        const dismissDelay = this.getAutoDismissDelay(errorInfo.severity);
        setTimeout(() => {
            if (notification.parentElement) {
                notification.classList.add('fade-out');
                setTimeout(() => notification.remove(), 300);
            }
        }, dismissDelay);
    }

    private getSeverityIcon(severity: ErrorSeverity): string {
        switch (severity) {
            case ErrorSeverity.LOW:
                return 'ℹ️';
            case ErrorSeverity.MEDIUM:
                return '⚠️';
            case ErrorSeverity.HIGH:
                return '❌';
            case ErrorSeverity.CRITICAL:
                return '🔴';
            default:
                return 'ℹ️';
        }
    }

    private getSeverityTitle(severity: ErrorSeverity): string {
        switch (severity) {
            case ErrorSeverity.LOW:
                return 'Information';
            case ErrorSeverity.MEDIUM:
                return 'Warning';
            case ErrorSeverity.HIGH:
                return 'Error';
            case ErrorSeverity.CRITICAL:
                return 'Critical Error';
            default:
                return 'Notice';
        }
    }

    private getAutoDismissDelay(severity: ErrorSeverity): number {
        switch (severity) {
            case ErrorSeverity.LOW:
                return 3000;
            case ErrorSeverity.MEDIUM:
                return 5000;
            case ErrorSeverity.HIGH:
                return 8000;
            case ErrorSeverity.CRITICAL:
                return 10000;
            default:
                return 5000;
        }
    }

    private sanitizeMessage(message: string): string {
        // Remove potentially sensitive information from error messages
        return message
            .replace(/\/Users\/[^\/]+/g, '/Users/***')
            .replace(/C:\\Users\\[^\\]+/g, 'C:\\Users\\***')
            .replace(/file:\/\/\/[A-Z]:\\/g, 'file:///***:\\');
    }

    private saveCriticalErrorReport(errorInfo: ErrorInfo): void {
        // Save critical errors to localStorage for later review
        try {
            const criticalErrors = JSON.parse(localStorage.getItem('quincode_critical_errors') || '[]');
            criticalErrors.push({
                ...errorInfo,
                timestamp: errorInfo.timestamp.toISOString(),
                error: errorInfo.error ? {
                    message: errorInfo.error.message,
                    stack: errorInfo.error.stack
                } : undefined
            });
            // Keep only last 10 critical errors
            if (criticalErrors.length > 10) {
                criticalErrors.shift();
            }
            localStorage.setItem('quincode_critical_errors', JSON.stringify(criticalErrors));
        } catch (e) {
            console.error('Failed to save critical error report:', e);
        }
    }

    getErrorLog(): ErrorInfo[] {
        return [...this.errorLog];
    }

    clearErrorLog(): void {
        this.errorLog = [];
    }

    // Helper method to wrap async functions with error handling
    async wrapAsync<T>(
        fn: () => Promise<T>,
        category: ErrorCategory,
        context?: any
    ): Promise<T | null> {
        try {
            return await fn();
        } catch (error) {
            this.handle({
                message: error instanceof Error ? error.message : String(error),
                category,
                severity: ErrorSeverity.HIGH,
                error: error instanceof Error ? error : new Error(String(error)),
                context,
                timestamp: new Date()
            });
            return null;
        }
    }

    // Helper method to wrap sync functions with error handling
    wrapSync<T>(
        fn: () => T,
        category: ErrorCategory,
        context?: any
    ): T | null {
        try {
            return fn();
        } catch (error) {
            this.handle({
                message: error instanceof Error ? error.message : String(error),
                category,
                severity: ErrorSeverity.HIGH,
                error: error instanceof Error ? error : new Error(String(error)),
                context,
                timestamp: new Date()
            });
            return null;
        }
    }
}

// Export singleton instance
export const errorHandler = ErrorHandler.getInstance();

// Convenience functions
export function handleError(
    message: string,
    category: ErrorCategory = ErrorCategory.UNKNOWN,
    severity: ErrorSeverity = ErrorSeverity.MEDIUM,
    error?: Error,
    context?: any
): void {
    errorHandler.handle({
        message,
        category,
        severity,
        error,
        context,
        timestamp: new Date()
    });
}

export function handleFileError(message: string, error?: Error, context?: any): void {
    handleError(message, ErrorCategory.FILE_OPERATION, ErrorSeverity.HIGH, error, context);
}

export function handleDiscordError(message: string, error?: Error, context?: any): void {
    handleError(message, ErrorCategory.DISCORD_RPC, ErrorSeverity.MEDIUM, error, context);
}

export function handleTerminalError(message: string, error?: Error, context?: any): void {
    handleError(message, ErrorCategory.TERMINAL, ErrorSeverity.HIGH, error, context);
}

export function handleSettingsError(message: string, error?: Error, context?: any): void {
    handleError(message, ErrorCategory.SETTINGS, ErrorSeverity.HIGH, error, context);
}
