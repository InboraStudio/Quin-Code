export class DiscordRPC {
    private static instance: DiscordRPC;
    private isConnected: boolean = false;
    private isConnecting: boolean = false;
    private onStatusChangeCallbacks: ((status: string) => void)[] = [];

    private constructor() { }

    static getInstance(): DiscordRPC {
        if (!DiscordRPC.instance) {
            DiscordRPC.instance = new DiscordRPC();
        }
        return DiscordRPC.instance;
    }

    async connect(): Promise<boolean> {
        if (this.isConnected || this.isConnecting) return this.isConnected;

        this.isConnecting = true;
        this.notifyStatusChange('connecting');

        try {
            const success = await window.electronAPI.discord.connect();
            this.isConnected = success;
            this.notifyStatusChange(success ? 'connected' : 'disconnected');
        } catch (error) {
            console.error('Failed to connect to Discord:', error);
            this.isConnected = false;
            this.notifyStatusChange('disconnected');
        } finally {
            this.isConnecting = false;
        }

        return this.isConnected;
    }

    async disconnect(): Promise<void> {
        if (!this.isConnected) return;

        try {
            await window.electronAPI.discord.disconnect();
            this.isConnected = false;
            this.notifyStatusChange('disconnected');
        } catch (error) {
            console.error('Failed to disconnect from Discord:', error);
        }
    }

    async updateActivity(filename: string, details?: string, workspace?: string): Promise<void> {
        if (!this.isConnected) return;

        try {
            // Determine file extension for icon
            const ext = filename ? filename.split('.').pop()?.toLowerCase() || 'text' : 'text';

            // Map common extensions to likely asset keys (assuming user uploads them)
            // If strictly following user request "icons of files", we assume they have keys like 'js', 'ts', 'html', etc.
            // We'll use a simple mapping or fall back to the extension itself.
            let iconKey = ext;
            const commonMappings: Record<string, string> = {
                'ts': 'typescript',
                'js': 'javascript',
                'py': 'python',
                'rb': 'ruby',
                'rs': 'rust',
                'cs': 'csharp',
                'md': 'markdown',
                'txt': 'text',
                'json': 'json',
                'html': 'html',
                'css': 'css'
            };
            if (commonMappings[ext]) iconKey = commonMappings[ext];

            await window.electronAPI.discord.setActivity({
                details: filename ? `Editing ${filename}` : 'Idle',
                state: details || (workspace ? `Workspace: ${workspace}` : 'No Workspace'),
                largeImageKey: iconKey, // Dynamic file icon
                largeImageText: 'Quin Code', // Requested hover text
                smallImageKey: 'quin_logo_large', // Using the large logo as the small icon since user asked for "quin code icon"
                smallImageText: 'Quin Code'
            });
        } catch (error) {
            console.error('Failed to update activity:', error);
        }
    }

    onStatusChange(callback: (status: string) => void): void {
        this.onStatusChangeCallbacks.push(callback);
    }

    private notifyStatusChange(status: string): void {
        this.onStatusChangeCallbacks.forEach(cb => cb(status));
    }

    getStatus(): string {
        if (this.isConnecting) return 'connecting';
        if (this.isConnected) return 'connected';
        return 'disconnected';
    }
}
