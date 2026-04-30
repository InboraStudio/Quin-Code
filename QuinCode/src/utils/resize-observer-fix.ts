// ResizeObserver Error Suppression and Fix

// Comprehensive error suppression for ResizeObserver
const resizeObserverErrorHandler = (e: ErrorEvent) => {
    const message = e.message || '';
    const lowerMessage = message.toLowerCase();

    // Catch all variations of ResizeObserver errors
    if (
        lowerMessage.includes('resizeobserver') ||
        lowerMessage.includes('resize observer') ||
        message === 'ResizeObserver loop completed with undelivered notifications.' ||
        message === 'ResizeObserver loop limit exceeded' ||
        lowerMessage.includes('loop completed') ||
        lowerMessage.includes('loop limit')
    ) {
        e.stopImmediatePropagation();
        e.stopPropagation();
        e.preventDefault();
        return true;
    }
    return false;
};

// Add error handler immediately
if (typeof window !== 'undefined') {
    window.addEventListener('error', resizeObserverErrorHandler, true);

    // Also suppress unhandled rejection
    window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
        const reason = String(e.reason);
        if (reason.toLowerCase().includes('resizeobserver')) {
            e.stopImmediatePropagation();
            e.preventDefault();
        }
    }, true);
}

// Debounced resize observer for better performance
export class DebouncedResizeObserver {
    private observer: ResizeObserver | null = null;
    private timeout: NodeJS.Timeout | null = null;
    private readonly debounceMs: number;

    constructor(
        private callback: ResizeObserverCallback,
        debounceMs: number = 100
    ) {
        this.debounceMs = debounceMs;

        this.observer = new ResizeObserver((entries, observer) => {
            if (this.timeout) {
                clearTimeout(this.timeout);
            }

            this.timeout = setTimeout(() => {
                try {
                    this.callback(entries, observer);
                } catch (err) {
                    // Silently handle resize errors
                    console.debug('Resize observer callback error:', err);
                }
            }, this.debounceMs);
        });
    }

    observe(target: Element, options?: ResizeObserverOptions): void {
        this.observer?.observe(target, options);
    }

    unobserve(target: Element): void {
        this.observer?.unobserve(target);
    }

    disconnect(): void {
        if (this.timeout) {
            clearTimeout(this.timeout);
            this.timeout = null;
        }
        this.observer?.disconnect();
    }
}

// Export suppression function for manual use
export function suppressResizeObserverErrors(): void {
    // Override console.error to filter ResizeObserver messages
    const originalError = console.error;
    console.error = (...args: any[]) => {
        const message = args.join(' ').toLowerCase();
        if (
            message.includes('resizeobserver') ||
            message.includes('resize observer') ||
            message.includes('loop completed') ||
            message.includes('loop limit')
        ) {
            // Silently ignore ResizeObserver errors
            return;
        }
        originalError.apply(console, args);
    };

    console.log('✅ ResizeObserver errors suppressed');
}
