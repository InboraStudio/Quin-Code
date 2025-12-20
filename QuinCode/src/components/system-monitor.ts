// System Monitor Component - Display RAM and CPU usage in status bar

interface SystemStats {
    ram: {
        total: number;
        used: number;
        free: number;
        usagePercent: number;
    };
    cpu: {
        usagePercent: number;
    };
}

export class SystemMonitor {
    private ramEl: HTMLElement | null = null;
    private cpuEl: HTMLElement | null = null;
    private ramBarEl: HTMLElement | null = null;
    private cpuBarEl: HTMLElement | null = null;
    private ramTextEl: HTMLElement | null = null;
    private cpuTextEl: HTMLElement | null = null;
    private updateInterval: number | null = null;
    private readonly POLL_INTERVAL = 2000; // 2 seconds
    private isRunning: boolean = false;

    constructor() {
        this.initElements();
    }

    private initElements(): void {
        this.ramEl = document.getElementById('status-ram');
        this.cpuEl = document.getElementById('status-cpu');
        this.ramBarEl = document.getElementById('ram-bar');
        this.cpuBarEl = document.getElementById('cpu-bar');
        this.ramTextEl = document.getElementById('ram-text');
        this.cpuTextEl = document.getElementById('cpu-text');
    }

    start(): void {
        if (this.isRunning) {
            console.warn('System monitor already running');
            return;
        }

        this.isRunning = true;

        // Initial update
        this.updateStats();

        // Start polling
        this.updateInterval = window.setInterval(() => {
            this.updateStats();
        }, this.POLL_INTERVAL);
    }

    stop(): void {
        if (!this.isRunning) return;

        this.isRunning = false;

        // Clear interval to prevent memory leak
        if (this.updateInterval !== null) {
            clearInterval(this.updateInterval);
            this.updateInterval = null;
        }
    }

    private async updateStats(): Promise<void> {
        if (!this.isRunning) return;

        try {
            const stats: SystemStats = await window.electronAPI.getSystemStats();
            this.updateRAM(stats.ram);
            this.updateCPU(stats.cpu);
        } catch (error) {
            console.error('Failed to get system stats:', error);
            // Retry after a delay if update fails
            if (this.isRunning && this.updateInterval === null) {
                console.log('Retrying system stats in 5 seconds...');
                setTimeout(() => {
                    if (this.isRunning) {
                        this.updateStats();
                    }
                }, 5000);
            }
        }
    }

    private updateRAM(ram: SystemStats['ram']): void {
        if (!this.ramBarEl || !this.ramTextEl) {
            console.warn('RAM UI elements not found');
            return;
        }

        const usedGB = (ram.used / (1024 ** 3)).toFixed(1);
        const totalGB = (ram.total / (1024 ** 3)).toFixed(1);
        const percent = ram.usagePercent;

        // Update text
        this.ramTextEl.textContent = `${usedGB}/${totalGB} GB`;

        // Update progress bar
        this.ramBarEl.style.width = `${percent}%`;

        // Update color based on usage
        const color = this.getUsageColor(percent);
        this.ramBarEl.style.background = color;

        // Update container class for hover effects
        if (this.ramEl) {
            this.ramEl.setAttribute('data-usage', percent > 80 ? 'high' : percent > 60 ? 'medium' : 'low');
        }
    }

    private updateCPU(cpu: SystemStats['cpu']): void {
        if (!this.cpuBarEl || !this.cpuTextEl) {
            console.warn('CPU UI elements not found');
            return;
        }

        const percent = cpu.usagePercent;

        // Update text
        this.cpuTextEl.textContent = `${percent.toFixed(1)}%`;

        // Update progress bar
        this.cpuBarEl.style.width = `${percent}%`;

        // Update color based on usage
        const color = this.getUsageColor(percent);
        this.cpuBarEl.style.background = color;

        // Update container class for hover effects
        if (this.cpuEl) {
            this.cpuEl.setAttribute('data-usage', percent > 80 ? 'high' : percent > 60 ? 'medium' : 'low');
        }
    }

    private getUsageColor(percent: number): string {
        if (percent > 80) {
            // Red gradient for high usage
            return 'linear-gradient(90deg, #f14c4c 0%, #ff6b6b 100%)';
        } else if (percent > 60) {
            // Yellow/orange gradient for medium usage
            return 'linear-gradient(90deg, #dcdcaa 0%, #f0e68c 100%)';
        } else {
            // Green/teal gradient for low usage
            return 'linear-gradient(90deg, #4ec9b0 0%, #5ed9c0 100%)';
        }
    }

    private formatBytes(bytes: number): string {
        const gb = bytes / (1024 ** 3);
        if (gb >= 1) {
            return `${gb.toFixed(1)} GB`;
        }
        const mb = bytes / (1024 ** 2);
        return `${mb.toFixed(0)} MB`;
    }

    // Complete cleanup
    dispose(): void {
        this.stop();
        // Clear references to prevent memory leaks
        this.ramEl = null;
        this.cpuEl = null;
        this.ramBarEl = null;
        this.cpuBarEl = null;
        this.ramTextEl = null;
        this.cpuTextEl = null;
    }
}
